"use client";

import { useFrame, useLoader } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";

import { result } from "@/lib/case";

import { activeIndex, progressOf, range, smooth, story } from "../progress";
import { approach, reducedMotion } from "./motion";

const rad = THREE.MathUtils.degToRad;
export const SITE = { lon: result.aoi.bbox[0], lat: result.aoi.bbox[1] };
const INDIA = { lon: 79, lat: 21 };

/** Unit-sphere position matching three's sphere UVs for an equirectangular texture. */
function onSphere(lat: number, lon: number, r = 1) {
  return new THREE.Vector3(
    r * Math.cos(rad(lat)) * Math.cos(rad(lon)),
    r * Math.sin(rad(lat)),
    -r * Math.cos(rad(lat)) * Math.sin(rad(lon)),
  );
}

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vToEye;
  void main() {
    vUv = uv;
    vNormal = normalize(normalMatrix * normal);
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    vToEye = -view.xyz;
    gl_Position = projectionMatrix * view;
  }`;

/** A thin haze around the limb: steel blue, warming to dawn on the lit side. */
const atmosphereShader = /* glsl */ `
  uniform float uOpacity;
  varying vec3 vNormal;
  varying vec3 vToEye;
  void main() {
    float facing = abs(dot(normalize(vNormal), normalize(vToEye)));
    float haze = pow(clamp(facing / 0.36, 0.0, 1.0), 2.2);
    float dawn = smoothstep(-0.2, 0.9, dot(vNormal, normalize(vec3(0.75, -0.55, 0.2))));
    vec3 colour = mix(vec3(0.36, 0.55, 0.72), vec3(0.85, 0.50, 0.33), dawn);
    gl_FragColor = vec4(colour, haze * 0.62 * uOpacity);
  }`;

export default function Globe() {
  const texture = useLoader(THREE.TextureLoader, "/data/earth.png");
  const group = useRef<THREE.Group>(null);
  const halo = useRef<THREE.Mesh>(null);
  const marker = useRef<THREE.Group>(null);
  const entrance = useRef(0);
  const state = useRef({ zoom: 0, show: 1 });

  const { surface, atmosphere } = useMemo(() => {
    texture.anisotropy = 8;
    const surface = new THREE.ShaderMaterial({
      transparent: true,
      uniforms: { uMap: { value: texture }, uOpacity: { value: 1 } },
      vertexShader,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        uniform float uOpacity;
        varying vec2 vUv;
        varying vec3 vNormal;
        varying vec3 vToEye;
        void main() {
          vec3 c = texture2D(uMap, vUv).rgb;
          float lit = max(dot(vNormal, normalize(vec3(-0.45, 0.5, 0.75))), 0.0);
          c *= 0.34 + 0.95 * lit;
          float rim = pow(1.0 - max(dot(normalize(vNormal), normalize(vToEye)), 0.0), 3.0);
          c = mix(c, vec3(0.36, 0.55, 0.72), rim * 0.55);
          gl_FragColor = vec4(c, uOpacity);
        }`,
    });
    const atmosphere = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
      uniforms: { uOpacity: { value: 1 } },
      vertexShader,
      fragmentShader: atmosphereShader,
    });
    return { surface, atmosphere };
  }, [texture]);

  const anchor = useMemo(() => {
    const position = onSphere(SITE.lat, SITE.lon, 1.002);
    const quaternion = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), position.clone().normalize());
    return { position, quaternion };
  }, []);

  useFrame(({ camera }, delta) => {
    const s = state.current;
    const still = reducedMotion();
    entrance.current = still ? 1 : Math.min(1, entrance.current + Math.min(delta, 0.05) / 2.2);
    const arrive = 1 - Math.pow(1 - entrance.current, 3);
    const first = story.index === 0;
    const travel = smooth(range(progressOf("hero"), 0.05, 1)) * 0.6 + (first ? smooth(range(story.h, 0, 0.55)) : 1) * 0.4;
    s.zoom = approach(s.zoom, still ? 0 : travel, delta, 5);
    const leaving = first ? smooth(range(story.h, 0.5, 0.72)) : 1;
    s.show = approach(s.show, still ? Number(activeIndex() === 0) : 1 - leaving, delta, 10);
    surface.uniforms.uOpacity.value = s.show;
    atmosphere.uniforms.uOpacity.value = s.show;
    const visible = s.show > 0.01;
    if (halo.current) halo.current.visible = visible;
    if (!group.current) return;
    group.current.visible = visible;
    const lat = THREE.MathUtils.lerp(INDIA.lat, SITE.lat, s.zoom);
    const lon = THREE.MathUtils.lerp(INDIA.lon, SITE.lon, s.zoom) - (1 - arrive) * 38;
    group.current.rotation.set(rad(lat), rad(-90 - lon), 0);
    group.current.quaternion.premultiply(camera.quaternion);
    if (marker.current) {
      // held at one size on screen as the camera closes in
      marker.current.scale.setScalar(Math.max(0.12, (camera.position.length() - 1) * 0.2));
      marker.current.children.forEach((child) => {
        ((child as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = s.show;
      });
    }
  });

  return (
    <>
      <mesh ref={halo} material={atmosphere}>
        <sphereGeometry args={[1.07, 96, 64]} />
      </mesh>
      <group ref={group}>
        <mesh material={surface}>
          <sphereGeometry args={[1, 128, 96]} />
        </mesh>
        <group position={anchor.position} quaternion={anchor.quaternion}>
          <group ref={marker}>
            <mesh>
              <ringGeometry args={[0.026, 0.034, 48]} />
              <meshBasicMaterial color="#f06a48" transparent />
            </mesh>
            <mesh>
              <circleGeometry args={[0.009, 24]} />
              <meshBasicMaterial color="#f7f2e8" transparent />
            </mesh>
          </group>
        </group>
      </group>
    </>
  );
}
