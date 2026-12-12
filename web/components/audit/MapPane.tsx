"use client";

import { Map as MapLibreMap, setWorkerUrl, type StyleSpecification } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";

import { formatDate } from "@/lib/case";

import type { Site } from "./imagery";

setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");

const BASE = "https://tiles.openfreemap.org/styles/dark";
const BLANK: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: "background", type: "background", paint: { "background-color": "#14171c" } }],
};

/** The free dark basemap, repainted to the site's tokens and without political boundary lines. */
async function basemap(): Promise<StyleSpecification> {
  try {
    const response = await fetch(BASE, { signal: AbortSignal.timeout(6000) });
    const style = (await response.json()) as StyleSpecification;
    style.layers = style.layers.filter((layer) => !/boundary|admin/.test(layer.id));
    for (const layer of style.layers) {
      if (layer.type === "background") layer.paint = { "background-color": "#14171c" };
      if (layer.type === "fill" && layer.id === "water") layer.paint = { "fill-color": "#222e39" };
    }
    return style;
  } catch {
    return BLANK;
  }
}

function draw(map: MapLibreMap, site: Site, side: "before" | "after", measured: boolean) {
  for (const id of ["area", "patch", "patch-edge", "outline", "contour", "drainage", "imagery"])
    if (map.getLayer(id)) map.removeLayer(id);
  for (const id of ["site", "imagery"]) if (map.getSource(id)) map.removeSource(id);

  if (site.imagery) {
    map.addSource("imagery", { type: "image", url: site.imagery[side], coordinates: site.imagery.corners });
    map.addLayer({
      id: "imagery",
      type: "raster",
      source: "imagery",
      paint: { "raster-saturation": -0.5, "raster-fade-duration": 0 },
    });
  }
  map.addSource("site", { type: "geojson", data: { type: "FeatureCollection", features: site.features } });
  if (side === "before" && site.imagery) return;

  const kind = (name: string) => ["==", ["get", "kind"], name] as ["==", ["get", string], string];
  map.addLayer({ id: "area", type: "line", source: "site", filter: kind("area"), paint: { "line-color": "#ede8df", "line-width": 2.5 } });
  if (measured) {
    const patches = ["in", ["get", "kind"], ["literal", ["changed", "unchanged"]]] as ["in", ["get", string], ["literal", string[]]];
    map.addLayer({
      id: "patch",
      type: "fill",
      source: "site",
      filter: patches,
      paint: { "fill-color": ["match", ["get", "kind"], "changed", "#ede8df", "#d9573b"], "fill-opacity": 0.55 },
    });
    map.addLayer({
      id: "patch-edge",
      type: "line",
      source: "site",
      filter: patches,
      paint: { "line-color": ["match", ["get", "kind"], "changed", "#ede8df", "#d9573b"], "line-width": 1.5 },
    });
  }
  map.addLayer({ id: "drainage", type: "line", source: "site", filter: kind("drainage"), paint: { "line-color": "#6f8fa6", "line-width": 1 } });
  map.addLayer({ id: "contour", type: "line", source: "site", filter: kind("contour"), paint: { "line-color": "#d9573b", "line-width": 1.6 } });
  map.addLayer({ id: "outline", type: "line", source: "site", filter: kind("outline"), paint: { "line-color": "#ede8df", "line-width": 1.5 } });
}

/** Map-first view of a site. With imagery, the after image sits on a second map behind a swipe handle. */
export default function MapPane({ site, measured }: { site: Site; measured: boolean }) {
  const frame = useRef<HTMLDivElement>(null);
  const under = useRef<HTMLDivElement>(null);
  const over = useRef<HTMLDivElement>(null);
  const maps = useRef<MapLibreMap[]>([]);
  const [ready, setReady] = useState(false);
  const [split, setSplit] = useState(38);

  useEffect(() => {
    let gone = false;
    basemap().then((style) => {
      if (gone) return;
      const options = { style, center: [79, 23] as [number, number], zoom: 4, attributionControl: { compact: true } };
      const main = new MapLibreMap({ ...options, container: under.current! });
      const second = new MapLibreMap({ ...options, container: over.current!, interactive: false, attributionControl: false });
      maps.current = [main, second];
      main.on("move", () =>
        second.jumpTo({ center: main.getCenter(), zoom: main.getZoom(), bearing: main.getBearing(), pitch: main.getPitch() }),
      );
      main.on("resize", () => second.resize());
      Promise.all(maps.current.map((map) => new Promise((done) => map.once("load", done)))).then(() => !gone && setReady(true));
    });
    return () => {
      gone = true;
      maps.current.forEach((map) => map.remove());
      maps.current = [];
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    draw(maps.current[0], site, "before", measured);
    draw(maps.current[1], site, "after", measured);
  }, [ready, site, measured]);

  useEffect(() => {
    if (!ready) return;
    // the whole image when there is one, so the audited line is never cut off
    const lon = site.imagery?.corners.map((c) => c[0]);
    const lat = site.imagery?.corners.map((c) => c[1]);
    const [west, south, east, north] =
      lon && lat ? [Math.min(...lon), Math.min(...lat), Math.max(...lon), Math.max(...lat)] : site.bounds;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const narrow = frame.current!.clientWidth < 600;
    maps.current[0].fitBounds([west, south, east, north], { padding: narrow ? 12 : 32, duration: reduce ? 0 : 900 });
  }, [ready, site.key]);

  const drag = (clientX: number) => {
    const box = frame.current!.getBoundingClientRect();
    setSplit(Math.min(100, Math.max(0, ((clientX - box.left) / box.width) * 100)));
  };

  const swipe = site.imagery !== null;
  return (
    <div className="map-pane">
      <div className="map-frame" ref={frame}>
        <div className="map-layer">
          <div ref={under} />
        </div>
        <div className="map-layer map-over" style={{ clipPath: `inset(0 0 0 ${split}%)`, visibility: swipe ? "visible" : "hidden" }}>
          <div ref={over} />
        </div>
        {swipe && (
          <div
            className="handle"
            style={{ left: `${split}%` }}
            role="slider"
            tabIndex={0}
            aria-label="Swipe between the before and after image"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(split)}
            onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
            onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && drag(e.clientX)}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft") setSplit((v) => Math.max(0, v - 5));
              if (e.key === "ArrowRight") setSplit((v) => Math.min(100, v + 5));
            }}
          >
            <span />
          </div>
        )}
      </div>
      <div className="map-bar">
        {site.imagery ? (
          <>
            <p>
              Left <span className="num">{formatDate(site.imagery.beforeDate)}</span>
            </p>
            <p className="legend">
              <span className="key key-paper">New surface</span>
              <span className="key key-signal">No new surface</span>
            </p>
            <p>
              Right <span className="num">{formatDate(site.imagery.afterDate)}</span>
            </p>
          </>
        ) : site.features.some((f) => f.properties.kind === "contour") ? (
          <p className="legend">
            <span className="key key-paper">Mapped lake</span>
            <span className="key key-signal">Terrain contour</span>
            <span className="key key-steel">Drainage from the DEM</span>
          </p>
        ) : (
          <p>No imagery for this site. The line marks the audited area.</p>
        )}
      </div>
    </div>
  );
}
