"use client";

import { Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";

import { basemap, PALETTE } from "@/lib/basemap";
import { formatDate } from "@/lib/case";
import { featherMask, loadImage } from "@/lib/feather";

import type { Site } from "./imagery";

const LAYERS = ["area", "patch", "patch-edge", "outline-casing", "outline", "drain-casing", "drain", "imagery"];

/** The satellite image, soft-edged, under the measured layers. */
async function addImagery(map: MapLibreMap, site: Site, side: "before" | "after") {
  const image = await loadImage(site.imagery![side]).catch(() => null);
  // the site may have changed, or the map gone, while the image loaded
  if (!image || map.getSource("imagery") || (map as { wanted?: string }).wanted !== site.imagery![side]) return;
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d")!;
  context.drawImage(image, 0, 0);
  context.globalCompositeOperation = "destination-in";
  context.drawImage(featherMask(image.width, image.height), 0, 0);
  map.addSource("imagery", { type: "canvas", canvas, coordinates: site.imagery!.corners, animate: false });
  map.addLayer(
    { id: "imagery", type: "raster", source: "imagery", paint: { "raster-fade-duration": 0 } },
    map.getLayer("outline-casing") ? "outline-casing" : undefined,
  );
}

function draw(map: MapLibreMap, site: Site, side: "before" | "after", measured: boolean) {
  (map as { wanted?: string }).wanted = site.imagery?.[side];
  for (const id of LAYERS) if (map.getLayer(id)) map.removeLayer(id);
  for (const id of ["site", "imagery"]) if (map.getSource(id)) map.removeSource(id);

  map.addSource("site", { type: "geojson", data: { type: "FeatureCollection", features: site.features } });

  const kind = (name: string) => ["==", ["get", "kind"], name] as ["==", ["get", string], string];
  const stroke = (id: string, name: string, color: string, width: number) =>
    map.addLayer({
      id,
      type: "line",
      source: "site",
      filter: kind(name),
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": color, "line-width": width },
    });
  stroke("outline-casing", "outline", "#ffffff", 5);
  stroke("outline", "outline", PALETTE.accent, 2.2);
  stroke("drain-casing", "drain", "#ffffff", 11);
  stroke("drain", "drain", PALETTE.accent, 5.5);
  if (site.imagery) void addImagery(map, site, side);
  if (side === "before" && site.imagery) return;

  stroke("area", "area", PALETTE.accent, 3);
  if (measured) {
    const patches = ["in", ["get", "kind"], ["literal", ["changed", "unchanged"]]] as ["in", ["get", string], ["literal", string[]]];
    const tone = ["match", ["get", "kind"], "changed", PALETTE.accent, PALETTE.signal] as ["match", ["get", string], string, string, string];
    map.addLayer({ id: "patch", type: "fill", source: "site", filter: patches, paint: { "fill-color": tone, "fill-opacity": 0.7 } });
    map.addLayer({ id: "patch-edge", type: "line", source: "site", filter: patches, paint: { "line-color": tone, "line-width": 2 } });
  }
}

/** Map-first view of a site. With imagery, the after image sits on a second map behind a swipe handle. */
export default function MapPane({ site, measured, inset }: { site: Site; measured: boolean; inset: number }) {
  const frame = useRef<HTMLDivElement>(null);
  const under = useRef<HTMLDivElement>(null);
  const over = useRef<HTMLDivElement>(null);
  const maps = useRef<MapLibreMap[]>([]);
  const [ready, setReady] = useState(false);
  const [split, setSplit] = useState(56);

  useEffect(() => {
    let gone = false;
    basemap().then((style) => {
      if (gone) return;
      const options = { style, center: [79, 23] as [number, number], zoom: 4, attributionControl: { compact: true } };
      const main = new MapLibreMap({ ...options, container: under.current! });
      const second = new MapLibreMap({ ...options, container: over.current!, interactive: false, attributionControl: false });
      maps.current = [main, second];
      main.on("move", () =>
        second.jumpTo({ center: main.getCenter(), zoom: main.getZoom(), bearing: main.getBearing(), pitch: main.getPitch() }),
      );
      main.on("resize", () => second.resize());
      Promise.all(maps.current.map((map) => new Promise((done) => map.once("load", done)))).then(() => !gone && setReady(true));
    });
    return () => {
      gone = true;
      maps.current.forEach((map) => map.remove());
      maps.current = [];
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    draw(maps.current[0], site, "before", measured);
    draw(maps.current[1], site, "after", measured);
  }, [ready, site, measured]);

  useEffect(() => {
    if (!ready) return;
    // the whole image when there is one, so the audited line is never cut off
    const lon = site.imagery?.corners.map((c) => c[0]);
    const lat = site.imagery?.corners.map((c) => c[1]);
    const [west, south, east, north] =
      lon && lat ? [Math.min(...lon), Math.min(...lat), Math.max(...lon), Math.max(...lat)] : site.bounds;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const narrow = frame.current!.clientWidth < 600;
    // the floating panel covers the left edge of the map
    const padding = narrow
      ? { top: 16, bottom: 16, left: 16, right: 16 }
      : { top: 72, bottom: 88, left: inset + 40, right: 64 };
    const small = east - west < 0.005;
    // satellite images are only ever seen from straight above; tilted, they read as a wedge
    for (const map of maps.current) map.setMaxPitch(site.imagery ? 0 : 60);
    const main = maps.current[0];
    const bounds: [number, number, number, number] = [west, south, east, north];
    const options = { padding, pitch: small && !site.imagery ? 45 : 0, maxZoom: 16.5 };
    const view = main.getBounds();
    // a far site: cut behind a fade rather than zooming out across the country and back in
    const far = west > view.getEast() || east < view.getWest() || south > view.getNorth() || north < view.getSouth();
    if (reduce || !far) {
      main.fitBounds(bounds, { ...options, duration: reduce ? 0 : 700, linear: true });
      return;
    }
    const node = frame.current!;
    const show = () => delete node.dataset.cut;
    let timer = window.setTimeout(() => {
      main.fitBounds(bounds, { ...options, duration: 0 });
      main.once("idle", show);
      timer = window.setTimeout(show, 2000);
    }, 180);
    node.dataset.cut = "";
    return () => {
      window.clearTimeout(timer);
      main.off("idle", show);
      show();
    };
  }, [ready, site.key, inset]);

  const drag = (clientX: number) => {
    const box = frame.current!.getBoundingClientRect();
    setSplit(Math.min(100, Math.max(0, ((clientX - box.left) / box.width) * 100)));
  };

  const swipe = site.imagery !== null;
  return (
    <div className="map-pane">
      <div className="map-frame" ref={frame}>
        <div className="map-layer">
          <div ref={under} />
        </div>
        <div className="map-layer map-over" style={{ clipPath: `inset(0 0 0 ${split}%)`, visibility: swipe ? "visible" : "hidden" }}>
          <div ref={over} />
        </div>
        {swipe && (
          <div
            className="handle"
            style={{ left: `${split}%` }}
            role="slider"
            tabIndex={0}
            aria-label="Swipe between the before and after image"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(split)}
            onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
            onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && drag(e.clientX)}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft") setSplit((v) => Math.max(0, v - 5));
              if (e.key === "ArrowRight") setSplit((v) => Math.min(100, v + 5));
            }}
          >
            <span />
          </div>
        )}
      </div>
      <div className="map-bar">
        {site.imagery ? (
          <>
            <p>
              Left <span className="num">{formatDate(site.imagery.beforeDate)}</span>
            </p>
            {site.features.some((f) => f.properties.kind === "changed") && (
              <p className="legend">
                <span className="key key-new">New surface</span>
                <span className="key key-signal">No new surface</span>
              </p>
            )}
            <p>
              Right <span className="num">{formatDate(site.imagery.afterDate)}</span>
            </p>
          </>
        ) : (
          <p>No imagery for this site. The line marks what was audited.</p>
        )}
      </div>
    </div>
  );
}
