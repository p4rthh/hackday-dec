"use client";

import { Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";

import { basemap } from "@/lib/basemap";
import { preloadStory } from "@/lib/preload";

import { activeIndex, BEATS, range, smooth, story } from "../progress";
import { cameraAt, CUT } from "./camera";
import { holdLastFrame } from "./hold";
import { approach, reducedMotion } from "./motion";
import { addOverlays } from "./overlays";

/** One full-screen map, flown by the scroll position. */
export default function MapScene({ visible }: { visible: boolean }) {
  const node = useRef<HTMLDivElement>(null);
  const veil = useRef<HTMLDivElement>(null);
  const hold = useRef<HTMLCanvasElement>(null);
  const live = useRef(visible);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    live.current = visible;
  }, [visible]);

  useEffect(() => {
    let map: MapLibreMap | undefined;
    let frame = 0;
    let gone = false;

    void preloadStory().then(() => !gone && (document.documentElement.dataset.story = "cached"));

    // the canvas size, kept by an observer so that no frame has to ask the layout for it
    let width = 0;
    let height = 0;
    const size = new ResizeObserver(([entry]) => {
      width = Math.round(entry.contentRect.width);
      height = Math.round(entry.contentRect.height);
    });
    size.observe(node.current!);

    basemap({ globe: true, quiet: true, local: true })
      .then((style) => {
        if (gone) return;
        map = new MapLibreMap({
          container: node.current!,
          style,
          center: [42, 22],
          zoom: 1.6,
          interactive: false,
          attributionControl: false,
          maxPitch: 70,
          // full retina resolution costs frames on a full-screen map
          pixelRatio: Math.min(window.devicePixelRatio, 1.5),
          maxTileCacheSize: 400,
        });
        holdLastFrame(map, hold.current!);
        // not "load", which waits for every basemap tile: a slow tile server must not hold up the audit layers
        map.once("style.load", async () => {
          const update = await addOverlays(map!);
          if (gone) return;
          let time: number | null = null;
          let last = performance.now();
          let entrance = 0;
          let drawn = "";
          let shade = -1;
          let cut = false;
          /** set after a cut, until the tiles of the new place have arrived */
          let covered = 0;

          // scripts/bundle-map.mjs asks where the camera will go, to know which tiles to keep
          if (new URLSearchParams(location.search).has("bundle"))
            Object.assign(window, {
              storyViews: () =>
                BEATS.flatMap((_, i) => [
                  ...[0, 0.25, 0.5, 0.75].map((q) => cameraAt(i, q, 0, width, height)),
                  ...Array.from({ length: 21 }, (_, n) => cameraAt(i, 1, n / 20, width, height)),
                ]).map((camera) => ({ ...camera, width, height })),
            });
          const tick = (now: number) => {
            frame = requestAnimationFrame(tick);
            const delta = Math.min(0.1, (now - last) / 1000);
            last = now;
            if (!live.current) return;
            const still = reducedMotion();
            // the story as one number: two units per beat (its pinned part, then the handoff)
            const goal = still ? activeIndex() * 2 + 1 : story.index * 2 + story.q + story.h;
            time = time === null || still ? goal : approach(time, goal, delta, 6);
            const index = Math.min(BEATS.length - 1, Math.floor(time / 2));
            const local = time - index * 2;
            const q = Math.min(local, 1);
            const h = Math.max(local - 1, 0);
            if (!width) return;
            const camera = cameraAt(index, q, h, width, height);
            // the globe turns into place on arrival
            entrance = still ? 1 : Math.min(1, entrance + delta / 2.4);
            const lng = camera.lng - (index === 0 ? 38 * Math.pow(1 - entrance, 3) * (1 - h) : 0);
            const padding = {
              left: Math.max(0, 2 * camera.x - width),
              right: Math.max(0, width - 2 * camera.x),
              top: Math.max(0, 2 * camera.y - height),
              bottom: Math.max(0, height - 2 * camera.y),
            };
            const past = index > CUT || (index === CUT && h >= 0.5);
            if (past !== cut) {
              cut = past;
              covered = now + 2500;
            }
            const key = [lng, camera.lat, camera.zoom, camera.pitch, camera.bearing, camera.x, camera.y]
              .map((v) => v.toFixed(5))
              .join();
            if (key !== drawn) {
              drawn = key;
              map!.jumpTo({ center: [lng, camera.lat], zoom: camera.zoom, pitch: camera.pitch, bearing: camera.bearing, padding });
            }
            update(index, q, h, delta);
            // the veil: behind the documents, and solid across the cut to the next site
            if (covered && (now > covered || (now > covered - 2200 && map!.areTilesLoaded()))) covered = 0;
            const documents =
              index === CUT - 1
                ? 0.88 * smooth(range(h, 0.4, 0.9))
                : index === CUT
                  ? h < 0.5
                    ? 0.88 + 0.12 * smooth(range(h, 0.1, 0.4))
                    : 1 - smooth(range(h, 0.62, 0.95))
                  : index === BEATS.indexOf("drain")
                    ? 0.92 * smooth(range(h, 0.15, 0.6))
                    : index === BEATS.indexOf("hunt")
                      ? 0.92
                      : 0;
            const opacity = Math.round((covered ? 1 : documents) * 100) / 100;
            if (opacity !== shade) {
              shade = opacity;
              veil.current!.style.opacity = `${opacity}`;
            }
          };
          frame = requestAnimationFrame(tick);
        });
      })
      .catch(() => setFailed(true));

    return () => {
      gone = true;
      cancelAnimationFrame(frame);
      size.disconnect();
      map?.remove();
    };
  }, []);

  if (failed) return <p className="no-scene">This browser could not draw the map.</p>;
  return (
    <>
      <div ref={node} className="map-scene" />
      <canvas ref={hold} className="map-hold" aria-hidden="true" />
      <div ref={veil} className="veil" />
    </>
  );
}
