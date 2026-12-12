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

export default function Globe() {
  const texture = useLoader(THREE.TextureLoader, "/data/earth.png");
  const group = useRef<THREE.Group>(null);
  const marker = useRef<THREE.Group>(null);
  const entrance = useRef(0);
  const state = useRef({ zoom: 0, show: 1 });

  const material = useMemo(() => {
    texture.anisotropy = 8;
    return new THREE.ShaderMaterial({
      transparent: true,
      uniforms: { uMap: { value: texture }, uOpacity: { value: 1 } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vView;
        void main() {
          vUv = uv;
          vView = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        uniform float uOpacity;
        varying vec2 vUv;
        varying vec3 vView;
        void main() {
          vec3 c = texture2D(uMap, vUv).rgb;
          float lit = max(dot(vView, normalize(vec3(-0.45, 0.5, 0.75))), 0.0);
          c *= 0.3 + 0.95 * lit;
          gl_FragColor = vec4(c, uOpacity);
        }`,
    });
  }, [texture]);

  const anchor = useMemo(() => {
    const position = onSphere(SITE.lat, SITE.lon, 1.002);
    const quaternion = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), position.clone().normalize());
    return { position, quaternion };
  }, []);

  useFrame(({ camera }, delta) => {
    const s = state.current;
    entrance.current = reducedMotion() ? 1 : Math.min(1, entrance.current + Math.min(delta, 0.05) / 2.2);
    const arrive = 1 - Math.pow(1 - entrance.current, 3);
    const hero = smooth(range(progressOf("hero"), 0.05, 1));
    const claim = smooth(range(progressOf("claim"), 0, 0.3));
    const still = reducedMotion();
    s.zoom = approach(s.zoom, still ? 0 : hero * 0.75 + claim * 0.25, delta, 5);
    const leaving = story.index === 1 ? smooth(range(progressOf("claim"), 0.12, 0.34)) : story.index > 1 ? 1 : 0;
    const show = still ? Number(activeIndex() === 0) : 1 - leaving;
    s.show = approach(s.show, show, delta, 10);
    material.uniforms.uOpacity.value = s.show;
    if (!group.current) return;
    group.current.visible = s.show > 0.01;
    const lat = THREE.MathUtils.lerp(INDIA.lat, SITE.lat, s.zoom);
    const lon = THREE.MathUtils.lerp(INDIA.lon, SITE.lon, s.zoom) - (1 - arrive) * 38;
    group.current.rotation.set(rad(lat), rad(-90 - lon), 0);
    // the globe moves toward the camera rather than the camera toward it, so the tile's rig stays put
    const distance = camera.position.length();
    const near = THREE.MathUtils.lerp(0, distance - 2.05, s.zoom);
    group.current.position.copy(camera.position).normalize().multiplyScalar(near);
    group.current.quaternion.premultiply(camera.quaternion);
    if (marker.current) {
      // held at one size on screen as the globe approaches
      marker.current.scale.setScalar(1.25 - 0.55 * s.zoom);
      marker.current.children.forEach((child) => {
        ((child as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = s.show;
      });
    }
  });

  return (
    <group ref={group}>
      <mesh material={material}>
        <sphereGeometry args={[1, 96, 64]} />
      </mesh>
      <group position={anchor.position} quaternion={anchor.quaternion}>
        <group ref={marker}>
          <mesh>
            <ringGeometry args={[0.02, 0.025, 48]} />
            <meshBasicMaterial color="#ede8df" transparent />
          </mesh>
          <mesh>
            <circleGeometry args={[0.006, 24]} />
            <meshBasicMaterial color="#ede8df" transparent />
          </mesh>
        </group>
      </group>
    </group>
  );
}
