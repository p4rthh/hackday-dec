"use client";

import { OrbitControls } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import React, { Suspense, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { ScrollState } from "../_components/useConceptScroll";
import type { ConceptCase } from "../_data/auditCases";

interface SurveyMonumentSceneProps {
  scrollState: React.MutableRefObject<ScrollState>;
  activeCase: ConceptCase;
  inspectMode: boolean;
  reducedMotion: boolean;
  compareRatio: number;
}

const RELIEF_VERT = /* glsl */ `
  uniform sampler2D uHeightMap;
  uniform float uElevAmp;
  varying vec2 vUv;
  varying float vH;

  void main() {
    vUv = uv;
    float h = texture2D(uHeightMap, uv).r;
    vH = h;
    vec3 pos = position;
    pos.z += h * uElevAmp;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const RELIEF_FRAG = /* glsl */ `
  uniform sampler2D uIndiaTex;
  uniform sampler2D uBeforeTex;
  uniform sampler2D uAfterTex;
  uniform float uIndiaMix;
  uniform float uSwipeMix;
  uniform float uContourMix;
  uniform int uCaseMode;

  varying vec2 vUv;
  varying float vH;

  void main() {
    vec3 indiaCol = texture2D(uIndiaTex, vUv).rgb;
    vec3 beforeCol = texture2D(uBeforeTex, vUv).rgb;
    vec3 afterCol = texture2D(uAfterTex, vUv).rgb;

    float split = smoothstep(uSwipeMix - 0.012, uSwipeMix + 0.012, vUv.x);
    vec3 satCol = mix(afterCol, beforeCol, split);

    // Subtle paper relief shading for architectural daylight table look
    vec3 vellumSlope = mix(vec3(0.93, 0.90, 0.84), vec3(0.76, 0.72, 0.65), 1.0 - vH);
    vec3 mixedPlate = mix(satCol, indiaCol, uIndiaMix);
    mixedPlate = mix(mixedPlate, vellumSlope, (1.0 - uIndiaMix) * 0.22);

    // Fine charcoal surveyor contour isolines
    float isoline = abs(fract(vH * 16.0) - 0.5);
    float contour = (1.0 - smoothstep(0.0, 0.036, isoline)) * uContourMix;
    mixedPlate = mix(mixedPlate, vec3(0.11, 0.13, 0.15), contour * 0.55);

    // Brass caliper line on optical split
    float caliper = exp(-abs(vUv.x - uSwipeMix) * 160.0) * (1.0 - uIndiaMix);
    mixedPlate = mix(mixedPlate, vec3(0.72, 0.49, 0.08), caliper * 0.9);

    // Lake teal FTL ring highlight
    if (uCaseMode == 1 && uIndiaMix < 0.5) {
      float d = length(vUv - vec2(0.5, 0.5));
      float ring = exp(-abs(d - 0.29) * 85.0);
      mixedPlate = mix(mixedPlate, vec3(0.05, 0.43, 0.43), ring * uContourMix);
    }

    gl_FragColor = vec4(mixedPlate, 1.0);
  }
`;

function loadTexture(url: string, linear = false): THREE.Texture {
  const tex = new THREE.TextureLoader().load(url);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.colorSpace = linear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  return tex;
}

function MonumentTable({
  scrollState,
  activeCase,
  inspectMode,
  reducedMotion,
  compareRatio,
}: SurveyMonumentSceneProps) {
  const { camera, pointer } = useThree();
  const reliefMatRef = useRef<THREE.ShaderMaterial>(null);
  const strataGroupRef = useRef<THREE.Group>(null);
  const profileWallRef = useRef<THREE.Group>(null);
  const pinGroupRef = useRef<THREE.Group>(null);
  const encroachersRef = useRef<THREE.InstancedMesh>(null);

  const smoothPtr = useRef({ x: 0, y: 0 });
  const dummy = useMemo(() => new THREE.Object3D(), []);

  const textures = useMemo(
    () => ({
      india: loadTexture("/concepts/b/india-relief-vellum.png"),
      height: loadTexture("/concepts/a/terrain-heightmap.png", true),
      roadBefore: loadTexture("/concepts/a/sat-before-road.png"),
      roadAfter: loadTexture("/concepts/a/sat-after-road.png"),
      lakeBefore: loadTexture("/concepts/b/sat-before-lake.png"),
      lakeAfter: loadTexture("/concepts/b/sat-after-lake.png"),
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
      uHeightMap: { value: textures.height },
      uIndiaTex: { value: textures.india },
      uBeforeTex: { value: textures.roadBefore },
      uAfterTex: { value: textures.roadAfter },
      uElevAmp: { value: 0.45 },
      uIndiaMix: { value: 1.0 },
      uSwipeMix: { value: 0.52 },
      uContourMix: { value: 0.45 },
      uCaseMode: { value: 2 },
    }),
    [textures]
  );

  useEffect(() => {
    if (!reliefMatRef.current) return;
    const u = reliefMatRef.current.uniforms;
    if (activeCase.id === "lake") {
      u.uBeforeTex.value = textures.lakeBefore;
      u.uAfterTex.value = textures.lakeAfter;
      u.uCaseMode.value = 1;
    } else {
      u.uBeforeTex.value = textures.roadBefore;
      u.uAfterTex.value = textures.roadAfter;
      u.uCaseMode.value = activeCase.id === "drain" ? 2 : 0;
    }
  }, [activeCase.id, textures]);

  // Multi-angle architectural museum camera rig
  const camPosCurve = useMemo(
    () =>
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(7.4, 6.9, 7.8), // Beat 1: Sculpted India vellum relief oblique
        new THREE.Vector3(0.05, 11.4, 0.25), // Beat 2: 90° planimetric nadir orthophoto lightbox
        new THREE.Vector3(-9.2, 3.4, 2.6), // Beat 3: 24° side-elevation strata cutaway
        new THREE.Vector3(0.6, 2.7, 8.9), // Beat 4: Vertical cross-section elevation wall
        new THREE.Vector3(6.6, 6.0, 6.8), // Beat 5: Calm museum isometric settle
      ]),
    []
  );

  const camLookCurve = useMemo(
    () =>
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.3, 0),
        new THREE.Vector3(0, 0.2, 0),
        new THREE.Vector3(0, 1.35, 0),
        new THREE.Vector3(0, 0.95, 0),
        new THREE.Vector3(0, 0.45, 0),
      ]),
    []
  );

  // Sculpted cross-section elevation wall + intended vs surveyed lines
  const { sectionGeo, surveyedTube, intendedTube, roadBuiltTube, roadGapTube } = useMemo(() => {
    const profilePts = [
      new THREE.Vector2(-4.2, 0.9),
      new THREE.Vector2(-2.8, 0.72),
      new THREE.Vector2(-1.4, 1.04),
      new THREE.Vector2(0.0, 1.62), // +2.4m uphill crest blocking gravity drain
      new THREE.Vector2(1.4, 1.12),
      new THREE.Vector2(2.8, 0.56),
      new THREE.Vector2(4.2, 0.38),
    ];

    const shape = new THREE.Shape();
    shape.moveTo(-4.2, 0);
    profilePts.forEach((pt) => shape.lineTo(pt.x, pt.y));
    shape.lineTo(4.2, 0);
    shape.closePath();

    const extrude = new THREE.ExtrudeGeometry(shape, { depth: 0.16, bevelEnabled: false });
    const actualCurve = new THREE.CatmullRomCurve3(
      profilePts.map((p) => new THREE.Vector3(p.x, p.y + 0.06, 0.08))
    );
    const idealCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-4.2, 0.96, 0.12),
      new THREE.Vector3(0.0, 0.67, 0.12),
      new THREE.Vector3(4.2, 0.42, 0.12),
    ]);

    const roadBuilt = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-3.8, 0.55, 3.8),
      new THREE.Vector3(-1.8, 0.62, 1.8),
    ]);
    const roadGap = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-1.8, 0.62, 1.8),
      new THREE.Vector3(1.2, 0.68, -1.2),
      new THREE.Vector3(3.8, 0.58, -3.8),
    ]);

    return {
      sectionGeo: extrude,
      surveyedTube: new THREE.TubeGeometry(actualCurve, 36, 0.055, 8, false),
      intendedTube: new THREE.TubeGeometry(idealCurve, 16, 0.03, 6, false),
      roadBuiltTube: new THREE.TubeGeometry(roadBuilt, 16, 0.08, 8, false),
      roadGapTube: new THREE.TubeGeometry(roadGap, 32, 0.065, 8, false),
    };
  }, []);

  useEffect(() => {
    return () => {
      sectionGeo.dispose();
      surveyedTube.dispose();
      intendedTube.dispose();
      roadBuiltTube.dispose();
      roadGapTube.dispose();
    };
  }, [sectionGeo, surveyedTube, intendedTube, roadBuiltTube, roadGapTube]);

  useFrame((state) => {
    const p = scrollState.current.progress;
    const t = reducedMotion ? 0 : state.clock.elapsedTime;

    if (reliefMatRef.current) {
      const u = reliefMatRef.current.uniforms;
      u.uIndiaMix.value = 1.0 - THREE.MathUtils.smoothstep(p, 0.1, 0.25);
      u.uElevAmp.value = THREE.MathUtils.lerp(0.38, 1.35, THREE.MathUtils.smoothstep(p, 0.28, 0.62));
      u.uContourMix.value = THREE.MathUtils.lerp(0.32, 0.92, THREE.MathUtils.smoothstep(p, 0.26, 0.72));
      u.uSwipeMix.value = compareRatio;
    }

    // Target pin pulse on Beat 1
    if (pinGroupRef.current) {
      const pinVis = 1.0 - THREE.MathUtils.smoothstep(p, 0.16, 0.28);
      pinGroupRef.current.visible = pinVis > 0.02;
      pinGroupRef.current.position.y = 0.4 + (reducedMotion ? 0 : Math.sin(t * 2.2) * 0.08);
    }

    // Exploded strata plates on Beat 3
    if (strataGroupRef.current) {
      const explode = THREE.MathUtils.smoothstep(p, 0.36, 0.5) * (1 - THREE.MathUtils.smoothstep(p, 0.64, 0.76));
      strataGroupRef.current.visible = explode > 0.02;
      strataGroupRef.current.children.forEach((child, idx) => {
        child.position.y = 0.8 + idx * 1.15 * explode;
      });
    }

    // Cross-section elevation wall on Beat 4–5
    if (profileWallRef.current) {
      const wallRise = THREE.MathUtils.smoothstep(p, 0.54, 0.7);
      profileWallRef.current.visible = wallRise > 0.02;
      profileWallRef.current.scale.y = Math.max(0.01, wallRise);
    }

    // Lake encroachments
    if (encroachersRef.current) {
      const showLake = activeCase.id === "lake" ? THREE.MathUtils.smoothstep(p, 0.54, 0.72) : 0;
      encroachersRef.current.visible = showLake > 0.02;
      if (showLake > 0.02) {
        for (let i = 0; i < 14; i++) {
          const c = i % 5;
          const r = Math.floor(i / 5);
          dummy.position.set(-1.3 + c * 0.62, 0.5 + showLake * 0.16, -2.0 + r * 0.56);
          dummy.scale.set(0.32, showLake * 0.3, 0.28);
          dummy.updateMatrix();
          encroachersRef.current.setMatrixAt(i, dummy.matrix);
        }
        encroachersRef.current.instanceMatrix.needsUpdate = true;
      }
    }

    if (!inspectMode) {
      smoothPtr.current.x = THREE.MathUtils.lerp(smoothPtr.current.x, pointer.x, 0.05);
      smoothPtr.current.y = THREE.MathUtils.lerp(smoothPtr.current.y, pointer.y, 0.05);

      const pos = camPosCurve.getPointAt(Math.min(0.999, Math.max(0.001, p)));
      const look = camLookCurve.getPointAt(Math.min(0.999, Math.max(0.001, p)));
      const amp = reducedMotion ? 0 : 0.32;
      camera.position.set(pos.x + smoothPtr.current.x * amp, pos.y + smoothPtr.current.y * amp * 0.4, pos.z);
      camera.lookAt(look);
    }
  });

  return (
    <>
      <color attach="background" args={["#EAE3D4"]} />
      <fog attach="fog" args={["#EAE3D4", 18, 38]} />
      <ambientLight intensity={1.05} color="#FFF9EE" />
      <directionalLight position={[-8, 14, 6]} intensity={1.45} color="#FFF4DC" />
      <directionalLight position={[6, 5, -6]} intensity={0.45} color="#D8E4E6" />

      {/* Physical Museum Plinth Base */}
      <mesh position={[0, -0.35, 0]}>
        <boxGeometry args={[9.6, 0.65, 9.6]} />
        <meshStandardMaterial color="#D8D0C0" roughness={0.85} />
      </mesh>
      <mesh position={[0, -0.68, 0]}>
        <boxGeometry args={[10.2, 0.08, 10.2]} />
        <meshStandardMaterial color="#B87D14" metalness={0.55} roughness={0.38} />
      </mesh>

      {/* Main Sculpted Vellum & Satellite Relief Surface */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]}>
        <planeGeometry args={[9.4, 9.4, 128, 128]} />
        <shaderMaterial
          ref={reliefMatRef}
          vertexShader={RELIEF_VERT}
          fragmentShader={RELIEF_FRAG}
          uniforms={uniforms}
        />
      </mesh>

      {/* Brass Meridian Arc + Survey Pin (Beat 1) */}
      <group ref={pinGroupRef} position={[-0.4, 0.4, 1.35]}>
        <mesh position={[0, 0.9, 0]}>
          <cylinderGeometry args={[0.025, 0.025, 1.8, 8]} />
          <meshStandardMaterial color="#17191C" />
        </mesh>
        <mesh position={[0, 1.85, 0]}>
          <sphereGeometry args={[0.14, 16, 16]} />
          <meshStandardMaterial color="#C83228" roughness={0.35} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.05, 0]}>
          <ringGeometry args={[0.25, 0.31, 32]} />
          <meshBasicMaterial color="#C83228" side={THREE.DoubleSide} />
        </mesh>
      </group>

      {/* Architectural Strata Plates (Beat 3) */}
      <group ref={strataGroupRef} visible={false}>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[8.6, 8.6, 20, 20]} />
          <meshBasicMaterial color="#0D6E6E" wireframe transparent opacity={0.3} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[8.6, 8.6, 12, 12]} />
          <meshBasicMaterial color="#B87D14" wireframe transparent opacity={0.28} />
        </mesh>
      </group>

      {/* Vertical Cross-Section Elevation Wall / Case Geometry (Beat 4-5) */}
      <group ref={profileWallRef} position={[0, 0.28, 0]} visible={false}>
        {activeCase.id === "drain" && (
          <group position={[0, 0, -0.08]}>
            <mesh geometry={sectionGeo}>
              <meshStandardMaterial color="#D5CCB9" transparent opacity={0.92} />
            </mesh>
            <mesh geometry={surveyedTube}>
              <meshBasicMaterial color="#C83228" />
            </mesh>
            <mesh geometry={intendedTube}>
              <meshBasicMaterial color="#0D6E6E" />
            </mesh>
          </group>
        )}

        {activeCase.id === "road" && (
          <group>
            <mesh geometry={roadBuiltTube}>
              <meshBasicMaterial color="#0D6E6E" />
            </mesh>
            <mesh geometry={roadGapTube}>
              <meshBasicMaterial color="#C83228" />
            </mesh>
          </group>
        )}

        {activeCase.id === "lake" && (
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.38, 0]}>
            <ringGeometry args={[2.55, 2.75, 64]} />
            <meshBasicMaterial color="#0D6E6E" side={THREE.DoubleSide} />
          </mesh>
        )}
      </group>

      <instancedMesh ref={encroachersRef} args={[undefined, undefined, 14]} visible={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#C83228" roughness={0.4} />
      </instancedMesh>

      {inspectMode && (
        <OrbitControls
          enableDamping
          dampingFactor={0.05}
          maxPolarAngle={Math.PI * 0.48}
          minDistance={4}
          maxDistance={18}
        />
      )}
    </>
  );
}

export default function SurveyMonumentScene(props: SurveyMonumentSceneProps) {
  return (
    <Canvas
      dpr={[1, 1.75]}
      camera={{ position: [7.4, 6.9, 7.8], fov: 40, near: 0.1, far: 80 }}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      style={{ width: "100%", height: "100%" }}
    >
      <Suspense fallback={null}>
        <MonumentTable {...props} />
      </Suspense>
    </Canvas>
  );
}
