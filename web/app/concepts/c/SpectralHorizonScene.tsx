"use client";

import { OrbitControls } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import React, { Suspense, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { ScrollState } from "../_components/useConceptScroll";
import type { ConceptCase } from "../_data/auditCases";

interface SpectralHorizonSceneProps {
  scrollState: React.MutableRefObject<ScrollState>;
  activeCase: ConceptCase;
  inspectMode: boolean;
  reducedMotion: boolean;
  compareRatio: number;
  timelineYear: number;
}

const CANYON_VERT = /* glsl */ `
  uniform sampler2D uHeightMap;
  uniform float uAmp;
  varying vec2 vUv;
  varying float vElev;

  void main() {
    vUv = uv;
    float h = texture2D(uHeightMap, uv).r;
    vElev = h;
    vec3 pos = position;
    pos.z += h * uAmp;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const CANYON_FRAG = /* glsl */ `
  uniform sampler2D uSpectralTex;
  uniform sampler2D uOpticalTex;
  uniform float uSpectralMix;
  uniform float uGridMix;
  uniform float uTime;
  uniform float uYearRatio;

  varying vec2 vUv;
  varying float vElev;

  void main() {
    vec3 spec = texture2D(uSpectralTex, vUv).rgb;
    vec3 opt = texture2D(uOpticalTex, vUv).rgb;

    // Blend optical -> spectral false color along timeline & scroll
    vec3 col = mix(opt, spec, clamp(uSpectralMix * 0.8 + uYearRatio * 0.25, 0.0, 1.0));

    // Hyper-spectral contour lines + radar grid
    float contour = 1.0 - smoothstep(0.0, 0.04, abs(fract(vElev * 14.0) - 0.5));
    float gridX = 1.0 - smoothstep(0.0, 0.025, abs(fract(vUv.x * 16.0) - 0.5));
    float gridY = 1.0 - smoothstep(0.0, 0.025, abs(fract(vUv.y * 16.0) - 0.5));
    float grid = max(gridX, gridY) * 0.28 * uGridMix;

    col += vec3(0.78, 1.0, 0.2) * contour * 0.42 * uGridMix;
    col += vec3(0.23, 0.51, 0.96) * grid;

    // Pulsing swath laser wave
    float pulse = exp(-abs(vUv.x - fract(uTime * 0.16)) * 36.0) * uGridMix;
    col += vec3(0.78, 1.0, 0.2) * pulse * 0.5;

    float vignette = smoothstep(0.0, 0.09, vUv.x) * smoothstep(1.0, 0.91, vUv.x) *
                     smoothstep(0.0, 0.09, vUv.y) * smoothstep(1.0, 0.91, vUv.y);
    col = mix(vec3(0.043, 0.047, 0.055), col, vignette);

    gl_FragColor = vec4(col, 1.0);
  }
`;

function loadTex(url: string, linear = false): THREE.Texture {
  const tex = new THREE.TextureLoader().load(url);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.colorSpace = linear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  return tex;
}

function SpectralWorld({
  scrollState,
  activeCase,
  inspectMode,
  reducedMotion,
  timelineYear,
}: SpectralHorizonSceneProps) {
  const { camera, pointer } = useThree();
  const terrainMatRef = useRef<THREE.ShaderMaterial>(null);
  const gatesGroupRef = useRef<THREE.Group>(null);
  const pillarsRef = useRef<THREE.InstancedMesh>(null);
  const swathConeRef = useRef<THREE.Mesh>(null);
  const ftlRingsRef = useRef<THREE.Group>(null);

  const smoothPtr = useRef({ x: 0, y: 0 });
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const colorAnomaly = useMemo(() => new THREE.Color("#FF3B30"), []);
  const colorWater = useMemo(() => new THREE.Color("#3B82F6"), []);
  const colorRidge = useMemo(() => new THREE.Color("#C6FF33"), []);

  const textures = useMemo(
    () => ({
      spectral: loadTex("/concepts/c/spectral-falsecolor.png"),
      canyonDem: loadTex("/concepts/c/radar-heightmap.png", true),
      lakeAfter: loadTex("/concepts/b/sat-after-lake.png"),
      roadAfter: loadTex("/concepts/a/sat-after-road.png"),
    }),
    []
  );

  useEffect(() => {
    return () => {
      Object.values(textures).forEach((t) => t.dispose());
    };
  }, [textures]);

  const uniforms = useMemo(
    () => ({
      uHeightMap: { value: textures.canyonDem },
      uSpectralTex: { value: textures.spectral },
      uOpticalTex: { value: textures.lakeAfter },
      uAmp: { value: 1.5 },
      uSpectralMix: { value: 0.4 },
      uGridMix: { value: 0.5 },
      uTime: { value: 0 },
      uYearRatio: { value: 1.0 },
    }),
    [textures]
  );

  useEffect(() => {
    if (!terrainMatRef.current) return;
    terrainMatRef.current.uniforms.uOpticalTex.value =
      activeCase.id === "lake" ? textures.lakeAfter : textures.roadAfter;
  }, [activeCase.id, textures]);

  // Kinetic spiral + canyon dive camera path
  const camPosCurve = useMemo(
    () =>
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 3.6, 17.5), // Beat 1: Looking down orbital tunnel gates
        new THREE.Vector3(5.8, 5.2, 8.8), // Beat 2: Clockwise spiral dive into swath
        new THREE.Vector3(9.4, 5.8, -4.6), // Beat 3: 140° turntable orbit around instanced DEM island
        new THREE.Vector3(-4.2, 2.3, -6.2), // Beat 4: Low canyon flythrough skim
        new THREE.Vector3(0.4, 5.8, 10.2), // Beat 5: Horizon pullback over spectral terrain
      ]),
    []
  );

  const camLookCurve = useMemo(
    () =>
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 1.4, 0),
        new THREE.Vector3(0, 0.7, 0),
        new THREE.Vector3(0, 1.1, 0),
        new THREE.Vector3(0.6, 0.9, 0.8),
        new THREE.Vector3(0, 0.8, 0),
      ]),
    []
  );

  // Precompute deterministic height field for the 20x20 instanced elevation pillars (1 draw call!)
  const pillarData = useMemo(() => {
    const items: Array<{ x: number; z: number; h: number; isWater: boolean; isAnomaly: boolean }> = [];
    const n = 20;
    for (let ix = 0; ix < n; ix++) {
      for (let iz = 0; iz < n; iz++) {
        const u = ix / (n - 1) - 0.5;
        const v = iz / (n - 1) - 0.5;
        const dist = Math.hypot(u, v);
        const ridge = Math.max(0.12, Math.sin(u * 5.2) * Math.cos(v * 4.8) * 0.7 + dist * 1.4);
        const isWater = dist < 0.23 && v > -0.05;
        const isAnomaly = dist < 0.28 && v < -0.04 && Math.abs(u) < 0.16;
        items.push({
          x: u * 11.4,
          z: v * 11.4,
          h: isWater ? 0.18 : isAnomaly ? 0.75 : ridge * 1.35,
          isWater,
          isAnomaly,
        });
      }
    }
    return items;
  }, []);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const p = scrollState.current.progress;
    const t = reducedMotion ? 0 : state.clock.elapsedTime;
    const yearNorm = Math.max(0, Math.min(1, (timelineYear - 1984) / (2026 - 1984)));

    if (terrainMatRef.current) {
      const u = terrainMatRef.current.uniforms;
      u.uTime.value = t;
      u.uYearRatio.value = yearNorm;
      u.uAmp.value = THREE.MathUtils.lerp(0.55, 2.25, THREE.MathUtils.smoothstep(p, 0.18, 0.75));
      u.uSpectralMix.value = THREE.MathUtils.smoothstep(p, 0.12, 0.6);
      u.uGridMix.value = THREE.MathUtils.lerp(0.25, 1.0, THREE.MathUtils.smoothstep(p, 0.25, 0.72));
    }

    // Tunnel aperture rings rotating & scaling open as camera passes through
    if (gatesGroupRef.current) {
      const gateFade = 1.0 - THREE.MathUtils.smoothstep(p, 0.18, 0.42);
      gatesGroupRef.current.visible = gateFade > 0.01;
      gatesGroupRef.current.children.forEach((ring, idx) => {
        if (!reducedMotion) {
          ring.rotation.z += dt * (idx % 2 === 0 ? 0.22 : -0.18);
        }
        ring.scale.setScalar(1.0 + THREE.MathUtils.smoothstep(p, 0.0, 0.3) * (idx + 1) * 0.45);
      });
    }

    // Sentinel-2 swath scan cone sweeping
    if (swathConeRef.current) {
      swathConeRef.current.rotation.z = reducedMotion ? 0 : Math.sin(t * 0.5) * 0.28;
      swathConeRef.current.position.x = reducedMotion ? 0 : Math.sin(t * 0.35) * 2.2;
    }

    // 400 Instanced Elevation Pillars peeking up during Beat 3 turntable
    if (pillarsRef.current) {
      const pillarShow =
        THREE.MathUtils.smoothstep(p, 0.35, 0.52) * (1.0 - THREE.MathUtils.smoothstep(p, 0.68, 0.85));
      pillarsRef.current.visible = pillarShow > 0.02;
      if (pillarsRef.current.visible) {
        pillarData.forEach((item, idx) => {
          const wave = reducedMotion ? 1 : 0.88 + 0.12 * Math.sin(t * 2.4 + idx * 0.15);
          const h = Math.max(0.02, item.h * pillarShow * wave * 1.45);
          dummy.position.set(item.x, 0.6 + h * 0.5, item.z);
          dummy.scale.set(0.22, h, 0.22);
          dummy.updateMatrix();
          pillarsRef.current!.setMatrixAt(idx, dummy.matrix);
          const colObj = item.isAnomaly ? colorAnomaly : item.isWater ? colorWater : colorRidge;
          pillarsRef.current!.setColorAt(idx, colObj);
        });
        pillarsRef.current.instanceMatrix.needsUpdate = true;
        if (pillarsRef.current.instanceColor) pillarsRef.current.instanceColor.needsUpdate = true;
      }
    }

    // FTL / corridor perimeter rings shrinking by timeline year!
    if (ftlRingsRef.current) {
      const showRings = THREE.MathUtils.smoothstep(p, 0.5, 0.72);
      ftlRingsRef.current.visible = showRings > 0.02;
      if (ftlRingsRef.current.children[1]) {
        // Inner actual water ring shrinks from 1984 (1.0) to 2026 (0.62)
        const waterScale = THREE.MathUtils.lerp(1.0, 0.62, yearNorm);
        ftlRingsRef.current.children[1].scale.setScalar(waterScale);
      }
    }

    if (!inspectMode) {
      smoothPtr.current.x = THREE.MathUtils.lerp(smoothPtr.current.x, pointer.x, 0.06);
      smoothPtr.current.y = THREE.MathUtils.lerp(smoothPtr.current.y, pointer.y, 0.06);

      const pos = camPosCurve.getPointAt(Math.min(0.999, Math.max(0.001, p)));
      const look = camLookCurve.getPointAt(Math.min(0.999, Math.max(0.001, p)));
      const amp = reducedMotion ? 0 : 0.45;
      camera.position.set(
        pos.x + smoothPtr.current.x * amp,
        pos.y + smoothPtr.current.y * amp * 0.5,
        pos.z
      );
      camera.lookAt(look);

      // Subtle camera bank/roll during Beat 2 clockwise spiral dive
      const bank = reducedMotion
        ? 0
        : Math.sin(THREE.MathUtils.smoothstep(p, 0.12, 0.48) * Math.PI) * -0.09;
      camera.rotation.z += bank;
    }
  });

  return (
    <>
      <color attach="background" args={["#0B0C0E"]} />
      <fog attach="fog" args={["#0B0C0E", 16, 42]} />
      <ambientLight intensity={0.7} />
      <directionalLight position={[10, 14, 8]} intensity={1.5} color="#FFFFFF" />

      {/* 1. Orbital Tunnel Aperture Gates (Beat 1-2) */}
      <group ref={gatesGroupRef} position={[0, 2.2, 6.5]}>
        {[0, 3.2, 6.4].map((zOff, idx) => (
          <mesh key={zOff} position={[0, 0, zOff]}>
            <torusGeometry args={[3.4 + idx * 0.9, 0.03, 8, 6]} />
            <meshBasicMaterial color={idx === 1 ? "#3B82F6" : "#C6FF33"} transparent opacity={0.55} />
          </mesh>
        ))}
      </group>

      {/* 2. Sentinel-2 Orbital Swath Beam */}
      <mesh ref={swathConeRef} position={[0, 7.2, 0]} rotation={[0, 0, 0]}>
        <coneGeometry args={[4.8, 12, 4, 1, true]} />
        <meshBasicMaterial color="#C6FF33" wireframe transparent opacity={0.09} />
      </mesh>

      {/* 3. Extruded Watershed Canyon DEM + Spectral Shader */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
        <planeGeometry args={[14, 14, 144, 144]} />
        <shaderMaterial
          ref={terrainMatRef}
          vertexShader={CANYON_VERT}
          fragmentShader={CANYON_FRAG}
          uniforms={uniforms}
        />
      </mesh>

      {/* 4. Instanced 400-Bar DEM Topography Matrix (Beat 3 Turntable) */}
      <instancedMesh ref={pillarsRef} args={[undefined, undefined, 400]} visible={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial transparent opacity={0.85} />
      </instancedMesh>

      {/* 5. Dynamic FTL & Contraction Boundary Rings (Beat 4-5) */}
      <group ref={ftlRingsRef} position={[0, 0.95, 0]} visible={false}>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[3.3, 3.46, 48]} />
          <meshBasicMaterial color="#FF3B30" side={THREE.DoubleSide} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.05, 0]}>
          <ringGeometry args={[3.15, 3.3, 48]} />
          <meshBasicMaterial color="#3B82F6" side={THREE.DoubleSide} />
        </mesh>
      </group>

      {inspectMode && (
        <OrbitControls
          enableDamping
          dampingFactor={0.05}
          maxPolarAngle={Math.PI * 0.48}
          minDistance={4}
          maxDistance={24}
        />
      )}
    </>
  );
}

export default function SpectralHorizonScene(props: SpectralHorizonSceneProps) {
  return (
    <Canvas
      dpr={[1, 1.75]}
      camera={{ position: [0, 3.6, 17.5], fov: 48, near: 0.1, far: 100 }}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      style={{ position: "fixed", inset: 0, width: "100%", height: "100%", zIndex: 0 }}
    >
      <Suspense fallback={null}>
        <SpectralWorld {...props} />
      </Suspense>
    </Canvas>
  );
}
