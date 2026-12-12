"use client";

import { OrbitControls } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import React, { Suspense, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { ScrollState } from "../_components/useConceptScroll";
import type { ConceptCase } from "../_data/auditCases";

interface OrbitalLockSceneProps {
  scrollState: React.MutableRefObject<ScrollState>;
  activeCase: ConceptCase;
  inspectMode: boolean;
  reducedMotion: boolean;
  compareRatio: number;
}

const TERRAIN_VERT = /* glsl */ `
  uniform sampler2D uHeightMap;
  uniform float uElevationScale;
  varying vec2 vUv;
  varying float vElev;

  void main() {
    vUv = uv;
    float h = texture2D(uHeightMap, uv).r;
    // Carve subtle saddle along diagonal (bottom-left to top-right)
    float diagDist = abs(uv.x - uv.y);
    float saddle = smoothstep(0.0, 0.22, diagDist);
    float disp = mix(h * 0.45, h, saddle) * uElevationScale;
    vElev = disp;

    vec3 pos = position;
    pos.z += disp;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const TERRAIN_FRAG = /* glsl */ `
  uniform sampler2D uBeforeTex;
  uniform sampler2D uAfterTex;
  uniform float uSwipeMix;
  uniform float uSpectralMix;
  uniform float uContourMix;
  uniform float uTime;
  uniform float uElevationScale;
  uniform int uCaseMode;

  varying vec2 vUv;
  varying float vElev;

  void main() {
    vec3 beforeCol = texture2D(uBeforeTex, vUv).rgb;
    vec3 afterCol = texture2D(uAfterTex, vUv).rgb;

    // Animated diagonal/linear optical comparison sweep
    float wipeEdge = smoothstep(uSwipeMix - 0.015, uSwipeMix + 0.015, vUv.x);
    vec3 optical = mix(afterCol, beforeCol, wipeEdge);

    // Subtle lidar scanline across the terrain
    float scanPos = fract(uTime * 0.14);
    float scanLine = exp(-abs(vUv.y - scanPos) * 42.0) * 0.55;

    // Topographic contour isolines
    float normElev = vElev / max(0.001, uElevationScale);
    float contourWave = abs(fract(normElev * 18.0) - 0.5);
    float contourLine = (1.0 - smoothstep(0.0, 0.045, contourWave)) * uContourMix;

    // Spectral ΔNDBI / MNDWI overlay calculation
    float corridorMask = exp(-abs(vUv.x - vUv.y) * 18.0);
    float builtHalf = 1.0 - smoothstep(0.24, 0.28, vUv.x);
    vec3 spectralTint = mix(vec3(1.0, 0.23, 0.36), vec3(0.0, 0.88, 0.59), builtHalf);
    if (uCaseMode == 1) {
      // Lake water vs encroachment highlight
      float lakeDist = length(vUv - vec2(0.5, 0.48));
      float basin = 1.0 - smoothstep(0.18, 0.34, lakeDist);
      float encroached = step(0.54, vUv.y) * (1.0 - smoothstep(0.12, 0.25, length(vUv - vec2(0.52, 0.66))));
      spectralTint = mix(vec3(0.0, 0.89, 1.0) * basin, vec3(1.0, 0.23, 0.36), encroached);
      corridorMask = max(basin * 0.7, encroached);
    }

    vec3 baseCol = mix(optical, optical * 0.48 + spectralTint * 0.72, uSpectralMix * (0.35 + 0.65 * corridorMask));
    baseCol += vec3(0.0, 0.9, 1.0) * contourLine * 0.45;
    baseCol += vec3(0.0, 0.9, 1.0) * scanLine * uSpectralMix;

    // Swipe divider glow
    float divider = exp(-abs(vUv.x - uSwipeMix) * 140.0) * (1.0 - step(0.99, uSwipeMix));
    baseCol += vec3(0.0, 0.9, 1.0) * divider * 0.8;

    // Soft outer square vignette into deep space void
    float edgeFade = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x) *
                     smoothstep(0.0, 0.08, vUv.y) * smoothstep(1.0, 0.92, vUv.y);
    vec3 finalCol = mix(vec3(0.02, 0.03, 0.05), baseCol, edgeFade);

    gl_FragColor = vec4(finalCol, 1.0);
  }
`;

const ATMOS_VERT = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vViewPos;
  void main() {
    vNormal = normalize(normalMatrix * normal);
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewPos = -mvPos.xyz;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const ATMOS_FRAG = /* glsl */ `
  uniform float uOpacity;
  varying vec3 vNormal;
  varying vec3 vViewPos;
  void main() {
    vec3 viewDir = normalize(vViewPos);
    float rim = pow(1.0 - max(0.0, dot(vNormal, viewDir)), 3.2);
    gl_FragColor = vec4(0.0, 0.89, 1.0, rim * uOpacity);
  }
`;

function loadSafeTexture(url: string, isLinear = false): THREE.Texture {
  const loader = new THREE.TextureLoader();
  const tex = loader.load(url);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.colorSpace = isLinear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  return tex;
}

function OrbitalWorld({
  scrollState,
  activeCase,
  inspectMode,
  reducedMotion,
  compareRatio,
}: OrbitalLockSceneProps) {
  const { camera, pointer } = useThree();
  const terrainMatRef = useRef<THREE.ShaderMaterial>(null);
  const atmosMatRef = useRef<THREE.ShaderMaterial>(null);
  const orbitGroupRef = useRef<THREE.Group>(null);
  const cloudsRef = useRef<THREE.Group>(null);
  const strataRef = useRef<THREE.Group>(null);
  const satProbeRef = useRef<THREE.Mesh>(null);
  const beaconsRef = useRef<THREE.InstancedMesh>(null);
  const encroachRef = useRef<THREE.InstancedMesh>(null);

  const smoothPointer = useRef({ x: 0, y: 0 });
  const dummyObj = useMemo(() => new THREE.Object3D(), []);
  const colorGap = useMemo(() => new THREE.Color("#FF3B5C"), []);
  const colorBuilt = useMemo(() => new THREE.Color("#00E096"), []);

  const textures = useMemo(() => {
    return {
      orbit: loadSafeTexture("/concepts/a/earth-india-orbit.png"),
      clouds: loadSafeTexture("/concepts/a/cloud-layer.png"),
      height: loadSafeTexture("/concepts/a/terrain-heightmap.png", true),
      roadBefore: loadSafeTexture("/concepts/a/sat-before-road.png"),
      roadAfter: loadSafeTexture("/concepts/a/sat-after-road.png"),
      lakeBefore: loadSafeTexture("/concepts/b/sat-before-lake.png"),
      lakeAfter: loadSafeTexture("/concepts/b/sat-after-lake.png"),
    };
  }, []);

  useEffect(() => {
    return () => {
      Object.values(textures).forEach((t) => t.dispose());
    };
  }, [textures]);

  // Multi-angle camera spline covering all 5 story beats
  const camPosCurve = useMemo(
    () =>
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.2, 14.2, 15.6), // Beat 1: High India orbit
        new THREE.Vector3(1.1, 8.6, 5.2), // Beat 2: Plunging through cloud strata
        new THREE.Vector3(-8.4, 5.0, 6.8), // Beat 3: Oblique side orbit (exploded spectral stack)
        new THREE.Vector3(-3.8, 2.2, 4.9), // Beat 4a: Grazing valley entrance
        new THREE.Vector3(3.1, 2.5, -2.9), // Beat 4b: Low-angle sweep across gap
        new THREE.Vector3(6.2, 6.2, 7.6), // Beat 5: Architectural isometric dossier lock
      ]),
    []
  );

  const camLookCurve = useMemo(
    () =>
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, -1.6, -2.8),
        new THREE.Vector3(0, 0.35, 0),
        new THREE.Vector3(0, 1.3, 0),
        new THREE.Vector3(0.4, 0.75, -0.4),
        new THREE.Vector3(1.4, 0.65, -1.4),
        new THREE.Vector3(0, 0.8, 0),
      ]),
    []
  );

  // Corridor curves hugging the saddle elevation
  const { builtTube, gapTube, satOrbitCurve, drainWallGeo } = useMemo(() => {
    const builtPts: THREE.Vector3[] = [];
    const gapPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 20; i++) {
      const f = i / 20;
      const tBuilt = f * 0.26;
      const xB = -5.6 + tBuilt * 11.2;
      const zB = 5.6 - tBuilt * 11.2;
      const yB = 0.42 + Math.sin(tBuilt * Math.PI) * 0.25;
      builtPts.push(new THREE.Vector3(xB, yB, zB));

      const tGap = 0.26 + f * 0.74;
      const xG = -5.6 + tGap * 11.2;
      const zG = 5.6 - tGap * 11.2;
      const yG = 0.42 + Math.sin(tGap * Math.PI) * 0.32;
      gapPts.push(new THREE.Vector3(xG, yG, zG));
    }

    const builtCurve = new THREE.CatmullRomCurve3(builtPts);
    const gapCurve = new THREE.CatmullRomCurve3(gapPts);

    const satPts = [
      new THREE.Vector3(-9, 10.2, 6),
      new THREE.Vector3(-3, 11.4, 2),
      new THREE.Vector3(3, 11.2, -2),
      new THREE.Vector3(9, 9.6, -6),
    ];
    const orbitCurve = new THREE.CatmullRomCurve3(satPts);

    // Drain uphill longitudinal profile wall
    const shape = new THREE.Shape();
    shape.moveTo(-4.5, 0);
    shape.lineTo(-4.5, 0.9);
    shape.lineTo(-2.5, 0.72);
    shape.lineTo(-0.2, 1.55); // +2.4m uphill crest
    shape.lineTo(2.4, 1.05);
    shape.lineTo(4.5, 0.55);
    shape.lineTo(4.5, 0);
    shape.closePath();
    const wall = new THREE.ExtrudeGeometry(shape, { depth: 0.08, bevelEnabled: false });

    return {
      builtTube: new THREE.TubeGeometry(builtCurve, 28, 0.085, 8, false),
      gapTube: new THREE.TubeGeometry(gapCurve, 44, 0.075, 8, false),
      satOrbitCurve: orbitCurve,
      drainWallGeo: wall,
    };
  }, []);

  useEffect(() => {
    return () => {
      builtTube.dispose();
      gapTube.dispose();
      drainWallGeo.dispose();
    };
  }, [builtTube, gapTube, drainWallGeo]);

  const uniforms = useMemo(
    () => ({
      uHeightMap: { value: textures.height },
      uBeforeTex: { value: textures.roadBefore },
      uAfterTex: { value: textures.roadAfter },
      uElevationScale: { value: 1.45 },
      uSwipeMix: { value: 0.5 },
      uSpectralMix: { value: 0.0 },
      uContourMix: { value: 0.2 },
      uTime: { value: 0 },
      uCaseMode: { value: 0 },
    }),
    [textures]
  );

  // Sync textures and case mode whenever captain switches cases
  useEffect(() => {
    if (!terrainMatRef.current) return;
    if (activeCase.id === "lake") {
      terrainMatRef.current.uniforms.uBeforeTex.value = textures.lakeBefore;
      terrainMatRef.current.uniforms.uAfterTex.value = textures.lakeAfter;
      terrainMatRef.current.uniforms.uCaseMode.value = 1;
    } else {
      terrainMatRef.current.uniforms.uBeforeTex.value = textures.roadBefore;
      terrainMatRef.current.uniforms.uAfterTex.value = textures.roadAfter;
      terrainMatRef.current.uniforms.uCaseMode.value = activeCase.id === "drain" ? 2 : 0;
    }
  }, [activeCase.id, textures]);

  const atmosUniforms = useMemo(() => ({ uOpacity: { value: 0.55 } }), []);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const p = scrollState.current.progress;
    const t = reducedMotion ? 0 : state.clock.elapsedTime;

    // 1. Update shader uniforms (zero allocations)
    if (terrainMatRef.current) {
      const u = terrainMatRef.current.uniforms;
      u.uTime.value = t;
      u.uElevationScale.value = THREE.MathUtils.lerp(0.25, 1.85, THREE.MathUtils.smoothstep(p, 0.16, 0.62));
      u.uSpectralMix.value = THREE.MathUtils.smoothstep(p, 0.36, 0.64);
      u.uContourMix.value = THREE.MathUtils.lerp(0.15, 0.9, THREE.MathUtils.smoothstep(p, 0.32, 0.72));
      // Blend interactive compare ratio with subtle scroll breathing at Beat 2
      u.uSwipeMix.value = compareRatio;
    }

    // 2. Orbit globe fade-down as camera plunges into local AOI
    if (orbitGroupRef.current) {
      const orbitFade = 1.0 - THREE.MathUtils.smoothstep(p, 0.08, 0.34);
      orbitGroupRef.current.visible = orbitFade > 0.01;
      orbitGroupRef.current.position.y = -THREE.MathUtils.smoothstep(p, 0.0, 0.35) * 4.5;
      if (atmosMatRef.current) {
        atmosMatRef.current.uniforms.uOpacity.value = 0.6 * orbitFade;
      }
    }

    // 3. Satellite probe traversing orbit curve
    if (satProbeRef.current) {
      const orbT = (t * 0.045) % 1;
      satProbeRef.current.position.copy(satOrbitCurve.getPointAt(orbT));
    }

    // 4. Parallax cloud strata
    if (cloudsRef.current) {
      const cloudVis = 1.0 - THREE.MathUtils.smoothstep(p, 0.24, 0.42);
      cloudsRef.current.visible = cloudVis > 0.01;
      cloudsRef.current.children.forEach((child, idx) => {
        const mesh = child as THREE.Mesh;
        if (!reducedMotion) {
          mesh.rotation.z += dt * (idx % 2 === 0 ? 0.018 : -0.014);
        }
        const spread = THREE.MathUtils.smoothstep(p, 0.14, 0.36) * (idx + 1) * 1.6;
        mesh.scale.setScalar(1 + spread * 0.35);
        const mat = mesh.material as THREE.MeshBasicMaterial;
        mat.opacity = (0.28 - idx * 0.05) * cloudVis;
      });
    }

    // 5. Exploded spectral strata layers at Beat 3
    if (strataRef.current) {
      const lift = THREE.MathUtils.smoothstep(p, 0.36, 0.52) * (1 - THREE.MathUtils.smoothstep(p, 0.62, 0.76));
      strataRef.current.visible = lift > 0.02;
      strataRef.current.children.forEach((layer, idx) => {
        layer.position.y = 1.6 + idx * 1.15 * lift;
        layer.scale.setScalar(0.92 + lift * 0.08);
      });
    }

    // 6. Instanced telemetry beacons along corridor / perimeter (1 draw call)
    if (beaconsRef.current) {
      const reveal = THREE.MathUtils.smoothstep(p, 0.56, 0.74);
      const count = 36;
      for (let i = 0; i < count; i++) {
        const f = i / (count - 1);
        let bx = 0;
        let bz = 0;
        if (activeCase.id === "lake") {
          const ang = f * Math.PI * 2;
          bx = Math.cos(ang) * 3.1;
          bz = Math.sin(ang) * 2.5;
        } else {
          bx = -5.4 + f * 10.8;
          bz = 5.4 - f * 10.8;
        }
        const isGap = activeCase.id === "road" ? f > 0.26 : f > 0.35 && f < 0.72;
        const pulse = reducedMotion ? 1 : 0.78 + 0.22 * Math.sin(t * 3.5 + i * 0.45);
        const h = (isGap ? 1.15 : 0.48) * reveal * pulse;
        dummyObj.position.set(bx, 0.65 + h * 0.5, bz);
        dummyObj.scale.set(1, Math.max(0.001, h), 1);
        dummyObj.updateMatrix();
        beaconsRef.current.setMatrixAt(i, dummyObj.matrix);
        beaconsRef.current.setColorAt(i, isGap ? colorGap : colorBuilt);
      }
      beaconsRef.current.instanceMatrix.needsUpdate = true;
      if (beaconsRef.current.instanceColor) beaconsRef.current.instanceColor.needsUpdate = true;
    }

    // 7. Instanced lake encroachment markers (14 buildings inside FTL)
    if (encroachRef.current) {
      const showLake = activeCase.id === "lake" ? THREE.MathUtils.smoothstep(p, 0.55, 0.72) : 0;
      encroachRef.current.visible = showLake > 0.02;
      if (showLake > 0.02) {
        for (let i = 0; i < 14; i++) {
          const col = i % 5;
          const row = Math.floor(i / 5);
          dummyObj.position.set(-1.4 + col * 0.68, 0.7 + showLake * 0.16, -2.2 + row * 0.62);
          dummyObj.scale.set(0.38, Math.max(0.01, showLake * 0.32), 0.32);
          dummyObj.updateMatrix();
          encroachRef.current.setMatrixAt(i, dummyObj.matrix);
        }
        encroachRef.current.instanceMatrix.needsUpdate = true;
      }
    }

    // 8. Camera choreography unless user enabled manual Inspect Orbit
    if (!inspectMode) {
      smoothPointer.current.x = THREE.MathUtils.lerp(smoothPointer.current.x, pointer.x, 0.06);
      smoothPointer.current.y = THREE.MathUtils.lerp(smoothPointer.current.y, pointer.y, 0.06);

      const camPos = camPosCurve.getPointAt(Math.min(0.999, Math.max(0.001, p)));
      const lookPos = camLookCurve.getPointAt(Math.min(0.999, Math.max(0.001, p)));

      const parallaxAmp = reducedMotion ? 0 : 0.42;
      camera.position.set(
        camPos.x + smoothPointer.current.x * parallaxAmp,
        camPos.y + smoothPointer.current.y * parallaxAmp * 0.5,
        camPos.z
      );
      camera.lookAt(lookPos);

      if (camera instanceof THREE.PerspectiveCamera) {
        const targetFov = THREE.MathUtils.lerp(46, 36, THREE.MathUtils.smoothstep(p, 0.15, 0.72));
        if (Math.abs(camera.fov - targetFov) > 0.05) {
          camera.fov = targetFov;
          camera.updateProjectionMatrix();
        }
      }
    }
  });

  return (
    <>
      <color attach="background" args={["#05070B"]} />
      <fog attach="fog" args={["#05070B", 15, 38]} />
      <ambientLight intensity={0.75} />
      <directionalLight position={[9, 14, 7]} intensity={1.8} color="#DCEEFF" />
      <pointLight position={[-6, 6, -4]} intensity={1.4} color="#00E5FF" />

      {/* 1. India Orbital Plate + Fresnel Atmosphere + Satellite Trajectory */}
      <group ref={orbitGroupRef} position={[0, 0, 0]}>
        <mesh position={[0, 4.2, -5.8]} rotation={[-0.36, 0, 0]}>
          <planeGeometry args={[26, 14.6]} />
          <meshBasicMaterial map={textures.orbit} transparent opacity={0.94} />
        </mesh>
        <mesh position={[0, -14.8, -5.2]}>
          <sphereGeometry args={[17.5, 48, 36]} />
          <shaderMaterial
            ref={atmosMatRef}
            vertexShader={ATMOS_VERT}
            fragmentShader={ATMOS_FRAG}
            uniforms={atmosUniforms}
            transparent
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </mesh>
        <mesh>
          <tubeGeometry args={[satOrbitCurve, 48, 0.025, 6, false]} />
          <meshBasicMaterial color="#00E5FF" transparent opacity={0.55} />
        </mesh>
        <mesh ref={satProbeRef}>
          <boxGeometry args={[0.24, 0.14, 0.36]} />
          <meshBasicMaterial color="#00E5FF" />
        </mesh>
      </group>

      {/* 2. Volumetric Parallax Cloud Strata */}
      <group ref={cloudsRef}>
        {[8.8, 6.2, 3.6].map((y, idx) => (
          <mesh key={y} position={[0, y, idx * 0.4]} rotation={[-Math.PI / 2, 0, idx * 0.9]}>
            <planeGeometry args={[18 + idx * 2, 18 + idx * 2]} />
            <meshBasicMaterial
              map={textures.clouds}
              transparent
              opacity={0.26}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
            />
          </mesh>
        ))}
      </group>

      {/* 3. Extruded Copernicus DEM + Sentinel-2 Comparison Terrain */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
        <planeGeometry args={[14, 14, 144, 144]} />
        <shaderMaterial
          ref={terrainMatRef}
          vertexShader={TERRAIN_VERT}
          fragmentShader={TERRAIN_FRAG}
          uniforms={uniforms}
        />
      </mesh>

      {/* Base wireframe bounding grid */}
      <gridHelper args={[14, 28, "#162438", "#0E1726"]} position={[0, 0.04, 0]} />

      {/* 4. Exploded Spectral & Hydrology Layers (Beat 3) */}
      <group ref={strataRef} visible={false}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 1.8, 0]}>
          <planeGeometry args={[11.2, 11.2, 24, 24]} />
          <meshBasicMaterial color="#00E5FF" wireframe transparent opacity={0.22} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 3.1, 0]}>
          <planeGeometry args={[11.2, 11.2, 16, 16]} />
          <meshBasicMaterial color="#FFB020" wireframe transparent opacity={0.18} />
        </mesh>
      </group>

      {/* 5. Case-Specific Glowing Vector Corridor / FTL Ring / Uphill Drain */}
      {activeCase.id === "road" && (
        <group>
          <mesh geometry={builtTube}>
            <meshBasicMaterial color="#00E096" />
          </mesh>
          <mesh geometry={gapTube}>
            <meshBasicMaterial color="#FF3B5C" />
          </mesh>
        </group>
      )}

      {activeCase.id === "lake" && (
        <group position={[0, 0.72, 0]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[2.9, 3.05, 64]} />
            <meshBasicMaterial color="#00E5FF" side={THREE.DoubleSide} />
          </mesh>
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]}>
            <ringGeometry args={[1.95, 2.08, 64]} />
            <meshBasicMaterial color="#00E096" side={THREE.DoubleSide} />
          </mesh>
        </group>
      )}

      {activeCase.id === "drain" && (
        <mesh geometry={drainWallGeo} position={[0, 0.55, 0]} rotation={[0, Math.PI / 4, 0]}>
          <meshBasicMaterial color="#FF3B5C" transparent opacity={0.48} side={THREE.DoubleSide} />
        </mesh>
      )}

      {/* 6. Instanced Telemetry Beacons & Lake Encroachment Blocks */}
      <instancedMesh ref={beaconsRef} args={[undefined, undefined, 36]}>
        <cylinderGeometry args={[0.04, 0.04, 1, 6]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>

      <instancedMesh ref={encroachRef} args={[undefined, undefined, 14]} visible={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial color="#FF3B5C" transparent opacity={0.88} />
      </instancedMesh>

      {inspectMode && (
        <OrbitControls
          enableDamping
          dampingFactor={0.05}
          maxPolarAngle={Math.PI * 0.47}
          minDistance={3.5}
          maxDistance={21}
        />
      )}
    </>
  );
}

export default function OrbitalLockScene(props: OrbitalLockSceneProps) {
  return (
    <Canvas
      dpr={[1, 1.75]}
      camera={{ position: [0.2, 14.2, 15.6], fov: 46, near: 0.1, far: 120 }}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      style={{ position: "fixed", inset: 0, width: "100%", height: "100%", zIndex: 0 }}
    >
      <Suspense fallback={null}>
        <OrbitalWorld {...props} />
      </Suspense>
    </Canvas>
  );
}
