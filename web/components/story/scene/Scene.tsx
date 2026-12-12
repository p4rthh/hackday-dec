"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Suspense, useRef } from "react";
import * as THREE from "three";

import { activeIndex, BEATS, smooth, story, useStory, type Beat } from "../progress";
import Globe from "./Globe";
import LakeTile from "./LakeTile";
import { approach, reducedMotion } from "./motion";
import RoadTile from "./RoadTile";

interface Shot {
  azimuth: number;
  elevation: number;
  distance: number;
  /** where the camera looks */
  target: [number, number, number];
}

/** One camera move per beat: [start of the pinned part, end of it]. */
const SHOTS: Record<Beat, [Shot, Shot]> = {
  hero: [shot(0, 40, 4.4), shot(0, 40, 4.4)],
  claim: [shot(-34, 30, 5.0), shot(-24, 40, 4.3)],
  compare: [shot(-10, 58, 4.6), shot(4, 62, 4.4)],
  audit: [shot(-30, 46, 4.5), shot(-52, 38, 4.0, [0, 0.05, 0])],
  verdict: [shot(-48, 56, 4.8), shot(-38, 62, 4.6)],
  dossier: [shot(30, 70, 5.2), shot(30, 70, 5.4)],
  water: [shot(-18, 46, 6.3), shot(10, 54, 6.0)],
  drain: [shot(10, 54, 6.0), shot(10, 54, 6.0)],
};

function shot(azimuth: number, elevation: number, distance: number, target: [number, number, number] = [0, 0, 0]): Shot {
  return { azimuth, elevation, distance, target };
}

function mix(a: Shot, b: Shot, t: number): Shot {
  const l = THREE.MathUtils.lerp;
  return {
    azimuth: l(a.azimuth, b.azimuth, t),
    elevation: l(a.elevation, b.elevation, t),
    distance: l(a.distance, b.distance, t),
    target: [0, 1, 2].map((i) => l(a.target[i], b.target[i], t)) as Shot["target"],
  };
}

function Rig() {
  const size = useThree((s) => s.size);
  const current = useRef<Shot>(SHOTS.hero[0]);
  useFrame(({ camera }, delta) => {
    const beat = BEATS[story.index];
    const next = BEATS[story.index + 1] ?? beat;
    const own = mix(SHOTS[beat][0], SHOTS[beat][1], smooth(story.q));
    // reduced motion: one fixed shot per beat, no travel tied to the scroll
    const goal = reducedMotion() ? SHOTS[BEATS[activeIndex()]][1] : mix(own, SHOTS[next][0], smooth(story.h));
    const c = current.current;
    const eased: Shot = {
      azimuth: approach(c.azimuth, goal.azimuth, delta),
      elevation: approach(c.elevation, goal.elevation, delta),
      distance: approach(c.distance, goal.distance, delta),
      target: [0, 1, 2].map((i) => approach(c.target[i], goal.target[i], delta)) as Shot["target"],
    };
    current.current = eased;
    // narrow stages pull back so the block never leaves the frame
    const aspect = size.width / size.height;
    const distance = eased.distance * Math.max(1, 1.12 / aspect);
    const az = THREE.MathUtils.degToRad(eased.azimuth);
    const el = THREE.MathUtils.degToRad(eased.elevation);
    camera.position.set(
      distance * Math.cos(el) * Math.sin(az),
      distance * Math.sin(el),
      distance * Math.cos(el) * Math.cos(az),
    );
    camera.lookAt(...eased.target);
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
      camera={{ fov: 30, near: 0.1, far: 40, position: [0, 2.8, 3.4] }}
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
