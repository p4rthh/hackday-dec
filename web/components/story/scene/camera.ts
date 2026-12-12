// Where the map camera sits for a given moment of the story. Each shot is composed
// into the beat's free slot by setting the camera's padding around it.
import lake from "@/data/water/bellandur.json";
import drain from "@/data/water/c103-line.json";
import { result } from "@/lib/case";

import { BEATS, range, smooth, story, type Beat, type Slot } from "../progress";

export const SITE: [number, number] = [result.aoi.bbox[0], result.aoi.bbox[1]];
export const DRAIN = drain.geometry.coordinates as [number, number][];

type Bounds = [number, number, number, number];

const around = (points: number[][]): Bounds => [
  Math.min(...points.map((p) => p[0])),
  Math.min(...points.map((p) => p[1])),
  Math.max(...points.map((p) => p[0])),
  Math.max(...points.map((p) => p[1])),
];

const ROAD = around(result.detail.image_corners);
const LAKE = around(lake.detail.image_corners);
const LAKE_CLOSE = lake.aoi.bbox as Bounds;
const PIPE = around(DRAIN);

interface Shot {
  /** null frames the whole globe */
  bounds: Bounds | null;
  pitch: number;
  bearing: number;
  /** how much of the slot the subject takes */
  fill: number;
}

const shot = (bounds: Bounds | null, pitch: number, bearing: number, fill: number): Shot => ({
  bounds,
  pitch,
  bearing,
  fill,
});

/** One move per beat: [start of the pinned part, end of it]. */
const SHOTS: Record<Beat, [Shot, Shot]> = {
  hero: [shot(null, 0, 0, 1), shot(null, 0, 0, 1.14)],
  claim: [shot(ROAD, 48, -28, 0.98), shot(ROAD, 40, -12, 1.04)],
  compare: [shot(ROAD, 0, 0, 0.98), shot(ROAD, 0, 0, 1.04)],
  audit: [shot(ROAD, 48, 22, 1.02), shot(ROAD, 56, 38, 1.08)],
  verdict: [shot(ROAD, 38, -14, 0.98), shot(ROAD, 30, 0, 1.04)],
  dossier: [shot(ROAD, 0, 0, 0.8), shot(ROAD, 0, 0, 0.8)],
  water: [shot(LAKE, 30, -12, 1.04), shot(LAKE_CLOSE, 50, 10, 0.98)],
  drain: [shot(PIPE, 56, 24, 0.82), shot(PIPE, 56, 52, 0.86)],
};

export interface Camera {
  lng: number;
  lat: number;
  zoom: number;
  pitch: number;
  bearing: number;
  /** screen point the centre is drawn at */
  x: number;
  y: number;
}

const rad = Math.PI / 180;
const mercatorY = (lat: number) => (1 - Math.log(Math.tan(Math.PI / 4 + (lat * rad) / 2)) / Math.PI) / 2;

function compose(view: Shot, slot: Slot, height: number): Camera {
  const at = { pitch: view.pitch, bearing: view.bearing, x: slot.x + slot.w / 2, y: slot.y + slot.h / 2 };
  if (!view.bounds) {
    const lat = 22;
    // perspective draws a sphere smaller than its radius, so solve for the radius
    // that looks the wanted size from MapLibre's camera (1.5 screen heights away)
    const seen = (Math.min(slot.w, slot.h) / 2) * view.fill;
    const eye = 1.5 * height;
    const radius = (seen * (seen + Math.hypot(seen, eye))) / eye;
    return { ...at, lng: 80, lat, zoom: Math.log2((radius * 2 * Math.PI * Math.cos(lat * rad)) / 512) };
  }
  const [west, south, east, north] = view.bounds;
  const dx = (east - west) / 360;
  const dy = mercatorY(south) - mercatorY(north);
  const cos = Math.abs(Math.cos(view.bearing * rad));
  const sin = Math.abs(Math.sin(view.bearing * rad));
  const wide = dx * cos + dy * sin;
  const tall = (dx * sin + dy * cos) * Math.cos(view.pitch * rad);
  const zoom = Math.log2(Math.min((slot.w * view.fill) / (wide * 512), (slot.h * view.fill) / (tall * 512)));
  return { ...at, lng: (west + east) / 2, lat: (south + north) / 2, zoom };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** A flight from one camera to another that keeps the destination steady on screen. */
function fly(a: Camera, b: Camera, t: number): Camera {
  const dz = b.zoom - a.zoom;
  const far = Math.hypot(b.lng - a.lng, b.lat - a.lat);
  let along = t;
  let zoom = lerp(a.zoom, b.zoom, t);
  if (far > 1 && Math.abs(dz) < 4) {
    // a long hop between sites: pull back, cross, and come down again
    zoom -= Math.max(0, Math.min(a.zoom, b.zoom) - 4.6) * Math.sin(Math.PI * t);
    along = smooth(range(t, 0.22, 0.78));
  } else if (dz > 0.5) {
    along = (1 - 2 ** (-dz * t)) / (1 - 2 ** -dz);
  } else if (dz < -0.5) {
    along = 1 - (1 - 2 ** (dz * (1 - t))) / (1 - 2 ** dz);
  }
  return {
    lng: lerp(a.lng, b.lng, along),
    lat: lerp(a.lat, b.lat, along),
    zoom,
    pitch: lerp(a.pitch, b.pitch, t),
    bearing: lerp(a.bearing, b.bearing, t),
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
  };
}

const mix = (a: Shot, b: Shot, t: number) =>
  shot(a.bounds && b.bounds ? (t < 0.5 ? a.bounds : b.bounds) : a.bounds, lerp(a.pitch, b.pitch, t), lerp(a.bearing, b.bearing, t), lerp(a.fill, b.fill, t));

/** The camera for beat `index`, `q` through its pinned part and `h` into the next. */
export function cameraAt(index: number, q: number, h: number, width: number, height: number): Camera {
  const slot = (beat: Beat) => story.slots[beat] ?? { x: 0, y: 0, w: width, h: height };
  const beat = BEATS[index];
  const [from, to] = SHOTS[beat];
  const eased = smooth(q);
  // the lake shot changes what it frames, so fly between the two ends
  const own =
    from.bounds === to.bounds
      ? compose(mix(from, to, eased), slot(beat), height)
      : fly(compose(from, slot(beat), height), compose(to, slot(beat), height), eased);
  const next = BEATS[index + 1];
  return next && h > 0 ? fly(own, compose(SHOTS[next][0], slot(next), height), smooth(h)) : own;
}
