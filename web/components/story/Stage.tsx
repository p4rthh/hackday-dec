"use client";

// The full-screen stage: one map behind everything, and the copy layers on top of it.
import dynamic from "next/dynamic";
import { useEffect, useRef, useState, type ReactNode } from "react";

import PerfMeter from "./PerfMeter";
import { activeIndex, BEATS, trackSlots, useStory, type Beat } from "./progress";

const MapScene = dynamic(() => import("./scene/MapScene"), { ssr: false });

export default function Stage({ children }: { children: ReactNode }) {
  const beat = useStory<Beat>(() => BEATS[activeIndex()], "hero");
  const stage = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const element = stage.current!;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(element);
    const untrack = trackSlots(element);
    return () => {
      observer.disconnect();
      untrack();
    };
  }, []);

  return (
    <div className="stage" ref={stage} data-beat={beat}>
      <MapScene visible={visible} />
      <p className="map-credit">
        <a href="https://openfreemap.org" target="_blank" rel="noreferrer">
          OpenFreeMap
        </a>{" "}
        © OpenMapTiles, data © OpenStreetMap contributors
      </p>
      {children}
      <PerfMeter />
    </div>
  );
}
