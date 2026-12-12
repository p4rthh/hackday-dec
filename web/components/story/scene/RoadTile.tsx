"use client";

import { Line } from "@react-three/drei";
import { useFrame, useLoader } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";

import centreline from "@/data/ganga/centreline.json";
import demJson from "@/data/ganga/dem.json";
import { dossier, result, toolCalls } from "@/lib/case";

import { activeIndex, auditRows, beatIndex, progressOf, range, smooth, story, wipePosition } from "../progress";
import { box, subjects } from "./frame";
import { approach, reducedMotion } from "./motion";
import { buildBlock, wallMaterial, type Dem } from "./terrain";

export const ROAD_EXAGGERATION = 7;

const PAPER = "#ede8df";
const SIGNAL = "#d9573b";

const surfaceShader = {
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    varying vec3 vNormal;
    void main() {
      vUv = uv;
      vNormal = normal;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  // Imagery is colour-muted for display only; measurements run on the raw bands.
  fragmentShader: /* glsl */ `
    uniform sampler2D uBefore;
    uniform sampler2D uAfter;
    uniform float uWipe;
    uniform float uDim;
    uniform float uOpacity;
    varying vec2 vUv;
    varying vec3 vNormal;
    void main() {
      vec3 c = mix(texture2D(uBefore, vUv).rgb, texture2D(uAfter, vUv).rgb, step(vUv.x, uWipe));
      // fields read as umber and ochre rather than green
      float green = max(c.g - max(c.r, c.b), 0.0);
      c.g -= green * 0.6;
      c.r += green * 0.15;
      float luma = dot(c, vec3(0.299, 0.587, 0.114));
      c = mix(vec3(luma), c, 0.78);
      c *= vec3(1.2, 1.04, 0.9);
      c = (c - 0.42) * 1.14 + 0.47;
      float lit = dot(normalize(vNormal), normalize(vec3(-0.6, 0.7, -0.35)));
      c *= 0.62 + 0.56 * max(lit, 0.0);
      c = mix(c, vec3(0.10, 0.11, 0.135), uDim);
      if (uWipe > 0.004 && uWipe < 0.996) {
        float edge = 1.0 - smoothstep(0.0022, 0.0042, abs(vUv.x - uWipe));
        c = mix(c, vec3(0.93, 0.91, 0.87), edge);
      }
      gl_FragColor = vec4(c, uOpacity);
    }`,
};

export default function RoadTile() {
  const [before, after] = useLoader(THREE.TextureLoader, ["/data/ganga/before.jpg", "/data/ganga/after.jpg"]);
  const group = useRef<THREE.Group>(null);
  const rows = useMemo(() => toolCalls(dossier.events).map((c) => c.tool), []);

  const built = useMemo(() => {
    const block = buildBlock(demJson as Dem, 2, ROAD_EXAGGERATION, 3);
    const surface = new THREE.ShaderMaterial({
      ...surfaceShader,
      transparent: true,
      uniforms: {
        uBefore: { value: before },
        uAfter: { value: after },
        uWipe: { value: 0 },
        uDim: { value: 0 },
        uOpacity: { value: 1 },
      },
    });

    // densify the centreline so it follows the ground
    const line: THREE.Vector3[] = [];
    const along: number[][] = [];
    const coords = centreline.coordinates;
    for (let i = 0; i < coords.length - 1; i++)
      for (let s = 0; s < 8; s++)
        along.push([0, 1].map((k) => coords[i][k] + ((coords[i + 1][k] - coords[i][k]) * s) / 8));
    along.push(coords[coords.length - 1]);
    for (const p of along) line.push(block.at(p, 0.008));

    // the measured ground profile, raised above the road
    const profile = result.detail.gradient_profile;
    const total = profile[profile.length - 1].distance_m;
    const distances = along.map((_, i) => (i ? line[i].distanceTo(line[i - 1]) : 0));
    for (let i = 1; i < distances.length; i++) distances[i] += distances[i - 1];
    const onLine = (fraction: number) => {
      const target = fraction * distances[distances.length - 1];
      const i = Math.max(1, distances.findIndex((d) => d >= target));
      return line[i - 1].clone().lerp(line[i], (target - distances[i - 1]) / (distances[i] - distances[i - 1] || 1));
    };
    // one patch per measured segment, drawn wider than the 30 m corridor so it reads
    const across = 0.022;
    const patches = result.detail.segments.map((segment) => {
      const gap = 14;
      const cuts = [0, 0.25, 0.5, 0.75, 1].map((t) =>
        onLine((segment.from_m + gap + (segment.to_m - segment.from_m - 2 * gap) * t) / total),
      );
      const ring: THREE.Vector3[] = [];
      cuts.forEach((point, i) => {
        const next = cuts[Math.min(i + 1, cuts.length - 1)];
        const previous = cuts[Math.max(i - 1, 0)];
        const side = new THREE.Vector3(next.z - previous.z, 0, previous.x - next.x).setLength(across);
        ring.push(point.clone().add(side).setY(point.y + 0.004), point.clone().sub(side).setY(point.y + 0.004));
      });
      const geometry = new THREE.BufferGeometry().setFromPoints(ring);
      geometry.setIndex(cuts.slice(1).flatMap((_, i) => [0, 1, 2, 2, 1, 3].map((v) => v + i * 2)));
      const material = new THREE.MeshBasicMaterial({
        color: segment.status === "changed" ? PAPER : SIGNAL,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      return { geometry, material };
    });

    const low = Math.min(...profile.map((p) => p.elevation_m));
    const high = Math.max(...profile.map((p) => p.elevation_m));
    const curtain = profile.map((p) => {
      const point = onLine(p.distance_m / total);
      point.y = 0.2 + ((p.elevation_m - low) / (high - low)) * 0.16;
      return point;
    });
    const ties = curtain
      .filter((_, i) => i % 12 === 0 || i === curtain.length - 1)
      .flatMap((top) => [new THREE.Vector3(top.x, onLine(0).y, top.z), top]);
    for (let i = 0; i < ties.length; i += 2) {
      const top = ties[i + 1];
      const nearest = line.reduce((best, p) =>
        Math.hypot(p.x - top.x, p.z - top.z) < Math.hypot(best.x - top.x, best.z - top.z) ? p : best,
      );
      ties[i].y = nearest.y;
    }

    subjects.road = box(block.width, block.depth, block.base, 0.08);
    subjects.profile = curtain;
    return { block, surface, walls: wallMaterial(), line, patches, curtain, ties };
  }, [before, after]);

  const centre = useRef<THREE.Group>(null);
  const profile = useRef<THREE.Group>(null);
  const state = useRef({ show: 0, dim: 0, line: 0, patches: 0, curtain: 0 });

  useFrame((_, delta) => {
    const still = reducedMotion();
    const s = state.current;
    // the block leaves before the dossier sheets arrive, so the two never share the frame
    const inRoad = story.index <= beatIndex("verdict");
    const leaving = story.index === beatIndex("verdict") ? smooth(range(story.h, 0, 0.45)) : 0;
    // it rises out of the globe during the dive
    const rising = still ? Number(activeIndex() >= beatIndex("claim")) : smooth(range(story.h, 0.56, 0.94));
    const show = story.index >= beatIndex("claim") ? 1 : rising;
    s.show = approach(s.show, inRoad ? show * (1 - leaving) : 0, delta, 9);

    const done = auditRows(rows.length);
    const after_ = story.index > beatIndex("audit");
    const has = (tool: string) => after_ || done > rows.indexOf(tool);
    const audit = story.index === beatIndex("audit");
    s.dim = approach(s.dim, (audit && has("get_geometry")) || story.index === beatIndex("verdict") ? 0.3 : 0, delta);
    s.line = approach(s.line, has("get_geometry") ? 1 : 0, delta, 3.5);
    s.patches = approach(s.patches, has("road_corridor") ? 1 : 0, delta, 2.2);
    s.curtain = approach(s.curtain, has("road_corridor") && story.index < beatIndex("verdict") ? 1 : 0, delta, 4);

    const uniforms = built.surface.uniforms;
    // the claim is shown against the old ground; the audit then fetches both dates
    let wipe = story.index <= beatIndex("compare") ? wipePosition() : has("fetch_imagery") ? 1 : 0;
    if (story.index === beatIndex("claim")) wipe = 0;
    uniforms.uWipe.value = still ? wipe : approach(uniforms.uWipe.value, wipe, delta, story.wipe === null ? 7 : 30);
    uniforms.uDim.value = s.dim;
    uniforms.uOpacity.value = s.show;
    built.walls.uniforms.uOpacity.value = s.show;

    if (group.current) {
      group.current.visible = s.show > 0.01;
      group.current.position.y = -(1 - s.show) * 0.35;
      group.current.scale.y = 0.2 + 0.8 * s.show;
    }
    if (centre.current) {
      centre.current.visible = s.line > 0.02 && !has("road_corridor");
      const line = centre.current.children[0] as THREE.Mesh<THREE.InstancedBufferGeometry>;
      if (line) line.geometry.instanceCount = Math.ceil(s.line * (built.line.length - 1));
    }
    const lit = s.patches * built.patches.length;
    built.patches.forEach((patch, i) => {
      patch.material.opacity = Math.min(1, Math.max(0, lit - i)) * s.show;
    });
    if (profile.current) {
      profile.current.visible = s.curtain > 0.02;
      profile.current.scale.y = 0.6 + 0.4 * s.curtain;
      profile.current.traverse((child) => {
        const material = (child as THREE.Mesh).material as THREE.Material | undefined;
        if (material) material.opacity = s.curtain * (child.userData.strength ?? 1);
      });
    }
  });

  return (
    <group ref={group}>
      <mesh geometry={built.block.surface} material={built.surface} />
      <mesh geometry={built.block.walls} material={built.walls} />
      <group ref={centre}>
        <Line points={built.line} color={PAPER} lineWidth={2.5} />
      </group>
      {built.patches.map((patch, i) => (
        <mesh key={i} geometry={patch.geometry} material={patch.material} renderOrder={2} />
      ))}
      <group ref={profile}>
        <Line points={built.curtain} color={PAPER} lineWidth={1.75} transparent />
        <Line points={built.ties} segments color={PAPER} lineWidth={1} transparent userData={{ strength: 0.4 }} />
      </group>
    </group>
  );
}
