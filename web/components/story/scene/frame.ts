// Composes a subject into a slot: the camera keeps its angle and lens, the distance
// is solved so the subject fills the slot, and the lens is shifted to put it there.
import * as THREE from "three";

import type { Slot } from "../progress";

export const FOV = 28;
const TAN = Math.tan(THREE.MathUtils.degToRad(FOV / 2));

export interface Shot {
  azimuth: number;
  elevation: number;
  /** how much of the slot the subject takes; above 1 it bleeds past the edges */
  fill: number;
}

export interface Pose {
  azimuth: number;
  elevation: number;
  distance: number;
  target: THREE.Vector3;
  /** lens shift in pixels */
  x: number;
  y: number;
}

/** Corners that the tiles register so the camera knows how big they are. */
export const subjects: { road: THREE.Vector3[]; profile: THREE.Vector3[]; lake: THREE.Vector3[] } = {
  road: [],
  profile: [],
  lake: [],
};

export const box = (width: number, depth: number, low: number, high: number) =>
  [-width / 2, width / 2].flatMap((x) =>
    [low, high].flatMap((y) => [-depth / 2, depth / 2].map((z) => new THREE.Vector3(x, y, z))),
  );

export function direction(azimuth: number, elevation: number, out = new THREE.Vector3()) {
  const az = THREE.MathUtils.degToRad(azimuth);
  const el = THREE.MathUtils.degToRad(elevation);
  return out.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
}

const centreOf = (slot: Slot) => ({ x: slot.x + slot.w / 2, y: slot.y + slot.h / 2 });

/** A unit sphere at the origin. */
export function frameGlobe(shot: Shot, slot: Slot, width: number, height: number): Pose {
  const radius = (Math.min(slot.w, slot.h) / 2) * shot.fill;
  const focal = height / 2 / TAN;
  const centre = centreOf(slot);
  return {
    azimuth: shot.azimuth,
    elevation: shot.elevation,
    distance: Math.hypot(focal / radius, 1),
    target: new THREE.Vector3(),
    x: width / 2 - centre.x,
    y: height / 2 - centre.y,
  };
}

const rel = new THREE.Vector3();
const forward = new THREE.Vector3();
const right = new THREE.Vector3();
const up = new THREE.Vector3();

/** A set of corner points. */
export function frameBox(points: THREE.Vector3[], shot: Shot, slot: Slot, width: number, height: number): Pose {
  // nothing to frame until the tile has loaded
  if (!points.length) return { ...shot, distance: 6, target: new THREE.Vector3(), x: 0, y: 0 };
  const target = points.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(points.length);
  const away = direction(shot.azimuth, shot.elevation);
  forward.copy(away).negate();
  right.crossVectors(forward, THREE.Object3D.DEFAULT_UP).normalize();
  up.crossVectors(right, forward);
  const focal = height / 2 / TAN;
  let distance = 6;
  let minX = 0;
  let maxX = 0;
  let minY = 0;
  let maxY = 0;
  // perspective makes size only roughly inverse to distance, so settle it in a few passes
  for (let pass = 0; pass < 4; pass++) {
    minX = minY = Infinity;
    maxX = maxY = -Infinity;
    for (const point of points) {
      rel.copy(point).sub(target).addScaledVector(away, -distance);
      const z = rel.dot(forward);
      const x = width / 2 + (rel.dot(right) / z) * focal;
      const y = height / 2 - (rel.dot(up) / z) * focal;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    const scale = Math.max((maxX - minX) / (slot.w * shot.fill), (maxY - minY) / (slot.h * shot.fill));
    if (pass < 3 && scale > 0) distance *= scale;
  }
  const centre = centreOf(slot);
  return {
    azimuth: shot.azimuth,
    elevation: shot.elevation,
    distance,
    target,
    x: (minX + maxX) / 2 - centre.x,
    y: (minY + maxY) / 2 - centre.y,
  };
}

export function mixPose(a: Pose, b: Pose, t: number): Pose {
  const l = THREE.MathUtils.lerp;
  return {
    azimuth: l(a.azimuth, b.azimuth, t),
    elevation: l(a.elevation, b.elevation, t),
    distance: l(a.distance, b.distance, t),
    target: a.target.clone().lerp(b.target, t),
    x: l(a.x, b.x, t),
    y: l(a.y, b.y, t),
  };
}
