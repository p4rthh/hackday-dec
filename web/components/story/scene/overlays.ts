// What the audit puts on the map: satellite tiles, the measured road, the lake and the drain.
import type { CanvasSource, GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";

import lake from "@/data/water/bellandur.json";
import segments from "@/data/ganga/segments.json";
import centreline from "@/data/ganga/centreline.json";
import { dossier, result, toolCalls } from "@/lib/case";
import { PALETTE } from "@/lib/basemap";
import { featherMask, loadImage } from "@/lib/feather";

import { auditRows, range, smooth, wipePosition } from "../progress";
import { DRAIN, SITE } from "./camera";
import { approach } from "./motion";

const rows = toolCalls(dossier.events).map((call) => call.tool);
type Corners = [[number, number], [number, number], [number, number], [number, number]];

/** A soft-edged satellite image lying on the map, whose pixels we can repaint (wipes and fades). */
function addTile(map: MapLibreMap, id: string, image: HTMLImageElement, corners: Corners) {
  const scale = Math.max(1, 1100 / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const context = canvas.getContext("2d")!;
  const mask = featherMask(canvas.width, canvas.height);
  map.addSource(id, { type: "canvas", canvas, coordinates: corners, animate: false });
  map.addLayer({ id, type: "raster", source: id, paint: { "raster-opacity": 0, "raster-fade-duration": 0 } });

  return {
    context,
    canvas,
    /** repaint, soften the edges, then push the new pixels to the map */
    paint(draw: () => void) {
      context.globalCompositeOperation = "source-over";
      draw();
      context.globalCompositeOperation = "destination-in";
      context.drawImage(mask, 0, 0);
      const source = map.getSource<CanvasSource>(id)!;
      source.play();
      source.pause();
    },
    show(amount: number, set: Setter) {
      set(id, "raster-opacity", amount);
    },
  };
}

type Setter = (layer: string, property: string, value: number) => void;

const line = (coordinates: number[][]): GeoJSON.Feature => ({
  type: "Feature",
  properties: {},
  geometry: { type: "LineString", coordinates },
});

/** The first `t` of a path, by length. */
function partOf(path: number[][], t: number): number[][] {
  const steps = path.slice(1).map((p, i) => Math.hypot(p[0] - path[i][0], p[1] - path[i][1]));
  let left = steps.reduce((a, b) => a + b, 0) * t;
  const out = [path[0]];
  for (let i = 0; i < steps.length && left > 0; i++) {
    const k = Math.min(1, left / steps[i]);
    out.push([path[i][0] + (path[i + 1][0] - path[i][0]) * k, path[i][1] + (path[i + 1][1] - path[i][1]) * k]);
    left -= steps[i];
  }
  return out.length > 1 ? out : [path[0], path[0]];
}

export async function addOverlays(map: MapLibreMap) {
  const [before, after, lakeBefore, lakeAfter, lakeClasses] = await Promise.all(
    [
      "/data/ganga/before.jpg",
      "/data/ganga/after.jpg",
      "/data/bellandur/before.png",
      "/data/bellandur/after.png",
      "/data/bellandur/overlay.png",
    ].map(loadImage),
  );
  const road = addTile(map, "road", before, result.detail.image_corners as Corners);
  const water = addTile(map, "water-tile", lakeBefore, lake.detail.image_corners as Corners);

  map.addSource("lake", { type: "geojson", data: { type: "Feature", properties: {}, geometry: lake.aoi.geometry as GeoJSON.Geometry } });
  map.addLayer({ id: "lake-casing", type: "line", source: "lake", paint: { "line-color": "#ffffff", "line-width": 5, "line-opacity": 0 } });
  map.addLayer({ id: "lake-line", type: "line", source: "lake", paint: { "line-color": PALETTE.accent, "line-width": 2.2, "line-opacity": 0 } });

  const path = centreline.coordinates;
  map.addSource("centre", { type: "geojson", data: line([path[0], path[0]]) });
  map.addLayer({ id: "centre-casing", type: "line", source: "centre", layout: { "line-cap": "round" }, paint: { "line-color": "#ffffff", "line-width": 8, "line-opacity": 0 } });
  map.addLayer({ id: "centre-line", type: "line", source: "centre", layout: { "line-cap": "round" }, paint: { "line-color": PALETTE.accent, "line-width": 4, "line-opacity": 0 } });

  const patches = segments.features.map((feature, i) => ({
    ...feature,
    properties: { i, changed: feature.properties.status === "changed" },
  }));
  map.addSource("segments", { type: "geojson", data: { type: "FeatureCollection", features: patches } as GeoJSON.FeatureCollection });
  const tone = ["case", ["get", "changed"], PALETTE.accent, PALETTE.signal] as ["case", ["get", string], string, string];
  map.addLayer({ id: "patch", type: "fill", source: "segments", filter: ["<", ["get", "i"], 0], paint: { "fill-color": tone, "fill-opacity": 0.85 } });
  map.addLayer({ id: "patch-edge", type: "line", source: "segments", filter: ["<", ["get", "i"], 0], paint: { "line-color": tone, "line-width": 3 } });

  map.addSource("drain", { type: "geojson", data: line([DRAIN[0], DRAIN[0]]) });
  map.addLayer({ id: "drain-casing", type: "line", source: "drain", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#ffffff", "line-width": 14, "line-opacity": 0 } });
  map.addLayer({ id: "drain-line", type: "line", source: "drain", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": PALETTE.accent, "line-width": 7, "line-opacity": 0, "line-dasharray": [1.4, 1.6] } });

  map.addSource("pin", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: SITE } } });
  map.addLayer({ id: "pin", type: "circle", source: "pin", paint: { "circle-radius": 9, "circle-color": PALETTE.signal, "circle-stroke-color": "#ffffff", "circle-stroke-width": 4 } });

  const cache = new Map<string, number>();
  const set: Setter = (layer, property, value) => {
    const rounded = Math.round(value * 100) / 100;
    if (cache.get(layer + property) === rounded) return;
    cache.set(layer + property, rounded);
    map.setPaintProperty(layer, property as "line-opacity", rounded);
  };

  let drawn = { road: -1, water: "", centre: -1, patches: -1, drain: -1 };
  let lit = 0;
  let traced = 0;

  return function update(index: number, q: number, h: number, delta: number) {
    const [claim, compare, audit, verdict, dossierBeat, waterBeat, drainBeat] = [1, 2, 3, 4, 5, 6, 7];
    set("pin", "circle-opacity", index === 0 ? 1 - smooth(range(h, 0.3, 0.55)) : 0);
    set("pin", "circle-stroke-opacity", index === 0 ? 1 - smooth(range(h, 0.3, 0.55)) : 0);

    // road tile: the old ground until the audit fetches both dates
    // it leaves before the documents arrive
    const roadShow =
      index === 0 ? smooth(range(h, 0.55, 0.9)) : index < verdict ? 1 : index === verdict ? 1 - smooth(range(h, 0, 0.5)) : 0;
    road.show(roadShow, set);
    const done = auditRows(rows.length);
    const has = (tool: string) => index > audit || (index === audit && done > rows.indexOf(tool));
    const wipe =
      index < compare ? 0 : index === compare ? wipePosition() : index === audit ? (has("fetch_imagery") ? 1 : 0) : 1;
    const split = Math.round(wipe * road.canvas.width);
    if (split !== drawn.road) {
      drawn = { ...drawn, road: split };
      road.paint(() => {
        const { context, canvas } = road;
        context.drawImage(before, 0, 0, canvas.width, canvas.height);
        if (split > 0) {
          context.save();
          context.beginPath();
          context.rect(0, 0, split, canvas.height);
          context.clip();
          context.drawImage(after, 0, 0, canvas.width, canvas.height);
          context.restore();
        }
        if (split > 0 && split < canvas.width) {
          context.fillStyle = "#ffffff";
          context.fillRect(split - 3, 0, 6, canvas.height);
        }
      });
    }

    // the measured road: traced first, then resolved into its 100 m segments
    const tracing = index === audit && has("get_geometry") && !has("road_corridor");
    traced = approach(traced, has("get_geometry") ? 1 : 0, delta, 3.5);
    set("patch", "fill-opacity", roadShow * 0.85);
    set("patch-edge", "line-opacity", roadShow);
    set("centre-line", "line-opacity", tracing ? 1 : 0);
    set("centre-casing", "line-opacity", tracing ? 0.9 : 0);
    if (Math.abs(traced - drawn.centre) > 0.004) {
      drawn.centre = traced;
      map.getSource<GeoJSONSource>("centre")!.setData(line(partOf(path, traced)));
    }
    lit = approach(lit, has("road_corridor") ? 1 : 0, delta, 2.2);
    const count = Math.round(lit * patches.length);
    if (count !== drawn.patches) {
      drawn.patches = count;
      map.setFilter("patch", ["<", ["get", "i"], count]);
      map.setFilter("patch-edge", ["<", ["get", "i"], count]);
    }

    // the lake: the old image, wiped to the later one, then what was classified
    const lakeShow =
      index === dossierBeat ? smooth(range(h, 0.6, 1)) : index === waterBeat ? 1 - smooth(range(h, 0, 0.4)) : 0;
    water.show(lakeShow, set);
    const lakeWipe = index === waterBeat ? smooth(range(q, 0.18, 0.55)) : index > waterBeat ? 1 : 0;
    const classes = index === waterBeat ? smooth(range(q, 0.66, 0.86)) : index > waterBeat ? 1 : 0;
    const state = `${lakeWipe.toFixed(3)} ${classes.toFixed(2)}`;
    if (lakeShow > 0 && state !== drawn.water) {
      drawn.water = state;
      water.paint(() => {
        const { context, canvas } = water;
        const x = Math.round(lakeWipe * canvas.width);
        context.globalAlpha = 1;
        context.drawImage(lakeBefore, 0, 0, canvas.width, canvas.height);
        context.save();
        context.beginPath();
        context.rect(0, 0, x, canvas.height);
        context.clip();
        context.drawImage(lakeAfter, 0, 0, canvas.width, canvas.height);
        context.restore();
        if (x > 0 && x < canvas.width) {
          context.fillStyle = "#ffffff";
          context.fillRect(x - 3, 0, 6, canvas.height);
        }
        context.globalAlpha = classes * 0.82;
        context.drawImage(lakeClasses, 0, 0, canvas.width, canvas.height);
        context.globalAlpha = 1;
      });
    }
    set("lake-line", "line-opacity", lakeShow);
    set("lake-casing", "line-opacity", lakeShow * 0.9);

    const drainShow = index === waterBeat ? smooth(range(h, 0.5, 0.9)) : index === drainBeat ? 1 : 0;
    set("drain-line", "line-opacity", drainShow);
    set("drain-casing", "line-opacity", drainShow);
    const run = index === drainBeat ? smooth(range(q, 0, 0.5)) : index === waterBeat ? 0.25 * drainShow : 0;
    if (Math.abs(run - drawn.drain) > 0.004) {
      drawn.drain = run;
      map.getSource<GeoJSONSource>("drain")!.setData(line(partOf(DRAIN, run)));
    }
    // these keep easing after the scroll stops
    return Math.abs(traced - (has("get_geometry") ? 1 : 0)) + Math.abs(lit - (has("road_corridor") ? 1 : 0)) > 0.005;
  };
}
