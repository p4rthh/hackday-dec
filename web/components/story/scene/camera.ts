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

/**
 * One move per beat: [start of the pinned part, end of it]. Wherever a satellite image is
 * on screen the camera looks straight down, so the image stays a window and not a wedge.
 */
const SHOTS: Record<Beat, [Shot, Shot]> = {
  hero: [shot(null, 0, 0, 1), shot(null, 0, 0, 1.14)],
  claim: [shot(ROAD, 0, 0, 0.94), shot(ROAD, 0, 0, 1.04)],
  compare: [shot(ROAD, 0, 0, 1), shot(ROAD, 0, 0, 1.08)],
  audit: [shot(ROAD, 0, 0, 1.02), shot(ROAD, 0, 0, 1.14)],
  verdict: [shot(ROAD, 0, 0, 1), shot(ROAD, 0, 0, 1.06)],
  dossier: [shot(ROAD, 0, 0, 0.8), shot(ROAD, 0, 0, 0.8)],
  water: [shot(LAKE, 0, 0, 1), shot(LAKE, 0, 0, 1.14)],
  drain: [shot(PIPE, 52, 24, 0.82), shot(PIPE, 56, 52, 0.86)],
  // behind the veil: the map holds still while the scan is read
  hunt: [shot(PIPE, 56, 52, 0.86), shot(PIPE, 56, 52, 0.86)],
};

/** Between these two the sites are far apart, so the scene cuts behind the veil instead of flying. */
export const CUT = BEATS.indexOf("dossier");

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
  // a squeezed layout can leave no room at all, and a zoom of -Infinity hangs the map
  const room = (size: number) => Math.max(size, 40) * view.fill;
  const zoom = Math.log2(Math.min(room(slot.w) / (wide * 512), room(slot.h) / (tall * 512)));
  return { ...at, lng: (west + east) / 2, lat: (south + north) / 2, zoom };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** One continuous move that keeps the destination steady on screen while zooming. */
function fly(a: Camera, b: Camera, t: number): Camera {
  const dz = b.zoom - a.zoom;
  let along = t;
  if (dz > 0.5) along = (1 - 2 ** (-dz * t)) / (1 - 2 ** -dz);
  else if (dz < -0.5) along = 1 - (1 - 2 ** (dz * (1 - t))) / (1 - 2 ** dz);
  // stay flat until the image underneath has faded
  const tilt = smooth(range(t, 0.45, 1));
  return {
    lng: lerp(a.lng, b.lng, along),
    lat: lerp(a.lat, b.lat, along),
    zoom: lerp(a.zoom, b.zoom, t),
    pitch: lerp(a.pitch, b.pitch, tilt),
    bearing: lerp(a.bearing, b.bearing, tilt),
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
  };
}

const mix = (a: Shot, b: Shot, t: number) =>
  shot(a.bounds, lerp(a.pitch, b.pitch, t), lerp(a.bearing, b.bearing, t), lerp(a.fill, b.fill, t));

/** The camera for beat `index`, `q` through its pinned part and `h` into the next. */
export function cameraAt(index: number, q: number, h: number, width: number, height: number): Camera {
  // the last beat has no subject of its own, so it keeps the drain's composition
  const slot = (beat: Beat) => story.slots[beat === "hunt" ? "drain" : beat] ?? { x: 0, y: 0, w: width, h: height };
  const beat = BEATS[index];
  const [from, to] = SHOTS[beat];
  const next = BEATS[index + 1];
  if (index === CUT && h >= 0.5) return compose(SHOTS[next][0], slot(next), height);
  const own = compose(mix(from, to, smooth(q)), slot(beat), height);
  if (index === CUT || !next || h <= 0) return own;
  return fly(own, compose(SHOTS[next][0], slot(next), height), smooth(h));
}
