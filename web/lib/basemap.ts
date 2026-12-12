// One light map for the story and the desk: OpenFreeMap's Positron, repainted in a
// cool palette with grey roads and raised buildings, and without boundary lines.
import { setWorkerUrl, type LayerSpecification, type StyleSpecification } from "maplibre-gl";

setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");

/** Everything the story's map loads, bundled by scripts/bundle-map.mjs and cached for good. */
export const BUNDLE = "/map/v1";

export const PALETTE = {
  land: "#f3f4f2",
  water: "#a6d4f5",
  waterDeep: "#2f8fd8",
  accent: "#0a6cdf",
  signal: "#e8603c",
  text: "#16202e",
};

const STYLE = "https://tiles.openfreemap.org/styles/positron";

function repaint(layer: LayerSpecification): LayerSpecification {
  const { id } = layer;
  const paint = { ...((layer as { paint?: Record<string, unknown> }).paint ?? {}) };
  const set = (values: Record<string, unknown>) => ({ ...layer, paint: { ...paint, ...values } }) as LayerSpecification;
  // land is a shade deeper from space, so the globe holds its shape on a white page
  if (layer.type === "background")
    return set({ "background-color": ["interpolate", ["linear"], ["zoom"], 3, "#e9ece8", 8, PALETTE.land] });
  // names only once close enough to read without clutter
  if (layer.type === "symbol")
    return {
      ...set({ "text-color": "#4a5667", "text-halo-color": "#ffffff", "text-halo-width": 1.4 }),
      minzoom: Math.max(layer.minzoom ?? 0, 4),
    } as LayerSpecification;
  if (id === "water") return set({ "fill-color": PALETTE.water });
  if (id === "waterway") return set({ "line-color": PALETTE.water });
  if (id === "park" || id === "landcover_wood") return set({ "fill-color": "#e0ebe8" });
  if (id === "landuse_residential") return set({ "fill-color": "#eaecef" });
  if (id === "building") return set({ "fill-color": "#e2e5ea", "fill-outline-color": "#d3d7de" });
  if (layer.type === "line" && /highway|tunnel|road|railway|aeroway/.test(id)) {
    const colour = /casing/.test(id)
      ? "#b3bac6"
      : /motorway|major/.test(id)
        ? "#c6ccd6"
        : /railway/.test(id)
          ? "#c9cdd5"
          : "#d6dae0";
    return set({ "line-color": colour });
  }
  return layer;
}

/** Latin names only: other scripts are drawn on the main thread, mid-flight. */
function latinOnly(layer: LayerSpecification): LayerSpecification {
  if (layer.type !== "symbol" || !JSON.stringify(layer.layout?.["text-field"] ?? "").includes("name")) return layer;
  return { ...layer, layout: { ...layer.layout, "text-field": ["coalesce", ["get", "name:latin"], ["get", "name_en"]] } };
}

const BUILDINGS: LayerSpecification = {
  id: "buildings-3d",
  type: "fill-extrusion",
  source: "openmaptiles",
  "source-layer": "building",
  minzoom: 13,
  paint: {
    "fill-extrusion-color": "#eef0f3",
    "fill-extrusion-height": ["coalesce", ["get", "render_height"], 7],
    "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
    "fill-extrusion-opacity": 0.94,
  },
};

const BLANK: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: "background", type: "background", paint: { "background-color": PALETTE.land } }],
};

/** `quiet` drops street names, whose placement is the costliest thing to redo while the camera moves. */
export async function basemap({ globe = false, quiet = false, local = false } = {}): Promise<StyleSpecification> {
  let style = BLANK;
  try {
    const response = await fetch(local ? `${BUNDLE}/style.json` : STYLE, { signal: AbortSignal.timeout(8000) });
    const loaded = (await response.json()) as StyleSpecification;
    const layers = loaded.layers
      .filter((layer) => !/boundary|admin|shield|airport/.test(layer.id))
      .filter((layer) => !(quiet && /highway-name/.test(layer.id)))
      .map(repaint);
    const labels = layers.findIndex((layer) => layer.type === "symbol");
    layers.splice(labels < 0 ? layers.length : labels, 0, BUILDINGS);
    style = { ...loaded, layers };
    if (local) {
      // the map's worker needs absolute addresses
      const at = `${location.origin}${BUNDLE}`;
      const openmaptiles = { type: "vector" as const, tiles: [`${at}/tiles/{z}/{x}/{y}.pbf`], maxzoom: 14 };
      style = {
        ...style,
        sources: { openmaptiles },
        layers: style.layers.filter((layer) => !("source" in layer) || layer.source === "openmaptiles").map(latinOnly),
        glyphs: `${at}/fonts/{fontstack}/{range}.pbf`,
        sprite: `${at}/sprite/ofm`,
      };
    }
  } catch {
    // offline: the audit layers still draw on plain land
  }
  return {
    ...style,
    ...(globe && { projection: { type: "globe" } }),
    light: { anchor: "viewport", color: "#ffffff", intensity: 0.3 },
    sky: {
      "sky-color": "#bfe0fb",
      "horizon-color": "#ffffff",
      "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 0.9, 5, 0.6, 8, 0],
    },
  };
}
