"use client";

// Frame rate on the machine in front of you: open the story with ?perf.
import { useEffect, useRef } from "react";

export default function PerfMeter() {
  const node = useRef<HTMLOutputElement>(null);
  useEffect(() => {
    const element = node.current!;
    if (!new URLSearchParams(location.search).has("perf")) return;
    element.hidden = false;
    let long = 0;
    const observer = new PerformanceObserver((list) => (long += list.getEntries().length));
    if (PerformanceObserver.supportedEntryTypes.includes("longtask")) observer.observe({ type: "longtask" });
    let frames = 0;
    let worst = 0;
    let since = performance.now();
    let last = since;
    let frame = requestAnimationFrame(function tick(now) {
      frames++;
      worst = Math.max(worst, now - last);
      last = now;
      if (now - since >= 500) {
        const cached = document.documentElement.dataset.story === "cached" ? "cached" : "caching";
        element.textContent = `${Math.round((frames * 1000) / (now - since))} fps · worst ${Math.round(worst)} ms · long tasks ${long} · ${cached}`;
        frames = worst = 0;
        since = now;
      }
      frame = requestAnimationFrame(tick);
    });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);
  return <output ref={node} className="perf-meter num" hidden />;
}
