"use client";

import { useEffect, useRef } from "react";

import { reducedMotion } from "../scene/motion";

/** Counts to a measured value once it is on screen. Writes text directly, no re-renders. */
export default function Count({ value, decimals, active }: { value: number; decimals: number; active: boolean }) {
  const node = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const element = node.current;
    if (!element) return;
    if (!active || reducedMotion()) {
      element.textContent = value.toFixed(decimals);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 1100);
      element.textContent = (value * (1 - Math.pow(1 - t, 4))).toFixed(decimals);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, decimals, active]);
  return <span ref={node}>{value.toFixed(decimals)}</span>;
}
