"use client";

import { Map as MapLibreMap, setWorkerUrl } from "maplibre-gl";
import { useEffect, useRef } from "react";

setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");

export default function MapView() {
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!container.current) return;
    const map = new MapLibreMap({
      container: container.current,
      style: "https://demotiles.maplibre.org/style.json",
      center: [78.9, 22.5],
      zoom: 4,
    });
    return () => map.remove();
  }, []);

  // MapLibre's own stylesheet sets position: relative on its container, so size a wrapper.
  return (
    <div className="map">
      <div ref={container} style={{ width: "100%", height: "100%" }} />
    </div>
  );
}
