"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Suspense, useRef } from "react";
import type * as THREE from "three";

import { activeIndex, BEATS, range, smooth, story, useStory, type Beat, type Slot } from "../progress";
import { direction, FOV, frameBox, frameGlobe, mixPose, subjects, type Pose, type Shot } from "./frame";
import Globe from "./Globe";
import LakeTile from "./LakeTile";
import { approach, reducedMotion } from "./motion";
import RoadTile from "./RoadTile";

/** One camera move per beat: [start of the pinned part, end of it]. */
const SHOTS: Record<Beat, [Shot, Shot]> = {
  hero: [shot(0, 0, 1), shot(0, 0, 1.12)],
  claim: [shot(-52, 20, 1.04), shot(-34, 34, 1.08)],
  compare: [shot(-8, 64, 1), shot(8, 74, 1)],
  audit: [shot(-48, 30, 1), shot(-64, 36, 1.02)],
  verdict: [shot(-30, 52, 1.04), shot(-52, 62, 1.08)],
  dossier: [shot(30, 70, 1), shot(30, 70, 1)],
  water: [shot(-26, 34, 1.06), shot(14, 48, 1.1)],
  drain: [shot(14, 48, 1), shot(14, 48, 1)],
};

function shot(azimuth: number, elevation: number, fill: number): Shot {
  return { azimuth, elevation, fill };
}

const mixShot = (a: Shot, b: Shot, t: number): Shot =>
  shot(a.azimuth + (b.azimuth - a.azimuth) * t, a.elevation + (b.elevation - a.elevation) * t, a.fill + (b.fill - a.fill) * t);

const mixSlot = (a: Slot, b: Slot, t: number): Slot => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  w: a.w + (b.w - a.w) * t,
  h: a.h + (b.h - a.h) * t,
});

function compose(beat: Beat, view: Shot, width: number, height: number, slot?: Slot): Pose {
  const area = slot ?? story.slots[beat] ?? { x: 0, y: 0, w: width, h: height };
  if (beat === "hero") return frameGlobe(view, area, width, height);
  const points =
    beat === "water" || beat === "drain"
      ? subjects.lake
      : beat === "audit"
        ? [...subjects.road, ...subjects.profile]
        : subjects.road;
  return frameBox(points, view, area, width, height);
}

function Rig() {
  const { width, height } = useThree((s) => s.size);
  const current = useRef<Pose | null>(null);
  useFrame(({ camera }, delta) => {
    const beat = BEATS[story.index];
    const next = BEATS[story.index + 1] ?? beat;
    let goal: Pose;
    if (reducedMotion()) {
      // one fixed composition per beat, no travel tied to the scroll
      const fixed = BEATS[activeIndex()];
      goal = compose(fixed, SHOTS[fixed][1], width, height);
    } else {
      const view = mixShot(SHOTS[beat][0], SHOTS[beat][1], smooth(story.q));
      if (beat === "hero") {
        // the dive: the globe swells past the whole screen while no copy is up
        const slot = story.slots.hero ?? { x: 0, y: 0, w: width, h: height };
        const huge = { x: width / 2 - height * 1.3, y: height / 2 - height * 1.3, w: height * 2.6, h: height * 2.6 };
        const dive = compose(beat, view, width, height, mixSlot(slot, huge, smooth(range(story.h, 0, 0.58))));
        goal = mixPose(dive, compose(next, SHOTS[next][0], width, height), smooth(range(story.h, 0.52, 0.96)));
      } else {
        const own = compose(beat, view, width, height);
        goal = story.h > 0 ? mixPose(own, compose(next, SHOTS[next][0], width, height), smooth(story.h)) : own;
      }
    }
    const c = current.current ?? goal;
    const pose: Pose = {
      azimuth: approach(c.azimuth, goal.azimuth, delta, 5),
      elevation: approach(c.elevation, goal.elevation, delta, 5),
      distance: approach(c.distance, goal.distance, delta, 5),
      target: c.target.clone().set(
        approach(c.target.x, goal.target.x, delta, 5),
        approach(c.target.y, goal.target.y, delta, 5),
        approach(c.target.z, goal.target.z, delta, 5),
      ),
      x: approach(c.x, goal.x, delta, 5),
      y: approach(c.y, goal.y, delta, 5),
    };
    current.current = pose;
    direction(pose.azimuth, pose.elevation, camera.position).multiplyScalar(pose.distance).add(pose.target);
    camera.lookAt(pose.target);
    (camera as THREE.PerspectiveCamera).setViewOffset(width, height, pose.x, pose.y, width, height);
  }, -1);
  return null;
}

export default function Scene({ visible }: { visible: boolean }) {
  // the drain sketch and the end of the page need no 3D, so the loop stops
  const idle = useStory(() => activeIndex() >= BEATS.indexOf("drain") && story.h === 0, false);
  return (
    <Canvas
      legacy
      linear
      flat
      dpr={[1, 1.75]}
      frameloop={visible && !idle ? "always" : "never"}
      camera={{ fov: FOV, near: 0.02, far: 80, position: [0, 0, 6] }}
      gl={{ antialias: true, alpha: true }}
    >
      <Rig />
      <Suspense fallback={null}>
        <Globe />
        <RoadTile />
      </Suspense>
      <LakeTile />
    </Canvas>
  );
}
