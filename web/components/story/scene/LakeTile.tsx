"use client";

import { Line } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";

import demJson from "@/data/bellandur/dem.json";
import layers from "@/data/bellandur/layers.json";

import { beatIndex, progressOf, range, smooth, story } from "../progress";
import { box, subjects } from "./frame";
import { approach } from "./motion";
import { buildBlock, wallMaterial, type Block, type Dem } from "./terrain";

export const LAKE_EXAGGERATION = 9;

const surfaceShader = {
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    varying vec3 vNormal;
    varying float vY;
    void main() {
      vUv = uv;
      vNormal = normal;
      vY = position.y;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D uWater;
    uniform float uTop;
    uniform float uFill;
    uniform float uOpacity;
    varying vec2 vUv;
    varying vec3 vNormal;
    varying float vY;
    void main() {
      float t = clamp(vY / uTop, 0.0, 1.0);
      vec3 sand = mix(vec3(0.36, 0.25, 0.17), vec3(0.86, 0.68, 0.45), t);
      float lit = max(dot(normalize(vNormal), normalize(vec3(-0.6, 0.55, -0.5))), 0.0);
      vec3 c = sand * (0.45 + 0.8 * lit);
      float water = texture2D(uWater, vUv).r * uFill;
      c = mix(c, vec3(0.22, 0.46, 0.66) * (0.85 + 0.25 * lit), water * 0.94);
      gl_FragColor = vec4(c, uOpacity);
    }`,
};

/** The mapped lake polygon painted into a mask that lines up with the terrain's uv. */
function waterMask(block: Block): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = Math.round((1024 * block.depth) / block.width);
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#000";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#fff";
  context.beginPath();
  for (const ring of layers.outline)
    ring.forEach((p, i) => {
      const { x, z } = block.at(p, 0);
      const px = (x / block.width + 0.5) * canvas.width;
      const py = (z / block.depth + 0.5) * canvas.height;
      if (i) context.lineTo(px, py);
      else context.moveTo(px, py);
    });
  context.fill();
  return new THREE.CanvasTexture(canvas);
}

export default function LakeTile() {
  const built = useMemo(() => {
    const block = buildBlock(demJson as Dem, 1.75, LAKE_EXAGGERATION, 1);
    const top = Math.max(...Array.from(block.surface.attributes.position.array).filter((_, i) => i % 3 === 1));
    const surface = new THREE.ShaderMaterial({
      ...surfaceShader,
      transparent: true,
      uniforms: {
        uWater: { value: waterMask(block) },
        uTop: { value: top * 0.8 },
        uFill: { value: 0 },
        uOpacity: { value: 0 },
      },
    });
    const pairs = (paths: number[][][], lift: number) =>
      paths.flatMap((path) =>
        path.slice(1).flatMap((p, i) => [block.at(path[i], lift), block.at(p, lift)]),
      );
    subjects.lake = box(block.width, block.depth, block.base, top * 0.5);
    return {
      block,
      surface,
      walls: wallMaterial(),
      drainage: pairs(layers.drainage, 0.005),
      contour: pairs(layers.contour, 0.01),
      outline: pairs(layers.outline, 0.012),
    };
  }, []);

  const group = useRef<THREE.Group>(null);
  const drainage = useRef<THREE.Group>(null);
  const contour = useRef<THREE.Group>(null);
  const state = useRef({ show: 0, drain: 0, contour: 0 });

  useFrame((_, delta) => {
    const s = state.current;
    const water = beatIndex("water");
    const arriving = story.index === water - 1 ? smooth(range(story.h, 0.45, 1)) : 0;
    const leaving = story.index === water ? smooth(range(story.h, 0, 0.55)) : story.index > water ? 1 : 0;
    s.show = approach(s.show, story.index === water ? 1 - leaving : arriving, delta, 8);
    const q = progressOf("water");
    s.drain = approach(s.drain, smooth(range(q, 0.05, 0.4)), delta);
    s.contour = approach(s.contour, smooth(range(q, 0.4, 0.75)), delta);

    built.surface.uniforms.uOpacity.value = s.show;
    built.surface.uniforms.uFill.value = smooth(range(s.show, 0.3, 1));
    built.walls.uniforms.uOpacity.value = s.show;
    if (!group.current) return;
    group.current.visible = s.show > 0.01;
    group.current.position.y = -(1 - s.show) * 0.3;
    group.current.scale.y = 0.2 + 0.8 * s.show;
    for (const [ref, amount] of [
      [drainage, s.drain],
      [contour, s.contour],
    ] as const) {
      ref.current?.traverse((child) => {
        const material = (child as THREE.Mesh).material as THREE.Material | undefined;
        if (material) material.opacity = amount * s.show;
      });
    }
  });

  return (
    <group ref={group} visible={false}>
      <mesh geometry={built.block.surface} material={built.surface} />
      <mesh geometry={built.block.walls} material={built.walls} />
      <group ref={drainage}>
        <Line points={built.drainage} segments color="#9cc4e0" lineWidth={1} transparent opacity={0} />
      </group>
      <group ref={contour}>
        <Line points={built.contour} segments color="#f06a48" lineWidth={1.6} transparent opacity={0} />
      </group>
      <Line points={built.outline} segments color="#ede8df" lineWidth={1.4} />
    </group>
  );
}
