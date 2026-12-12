"use client";

import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import { useEffect, useRef, useState } from "react";

export interface ScrollState {
  progress: number;
  velocity: number;
}

const BEAT_THRESHOLDS = [0, 0.19, 0.4, 0.62, 0.83];

export function progressToBeat(p: number): number {
  for (let i = BEAT_THRESHOLDS.length - 1; i >= 0; i -= 1) {
    if (p >= BEAT_THRESHOLDS[i]) return i;
  }
  return 0;
}

export function useConceptScroll(containerRef: React.RefObject<HTMLDivElement | null>) {
  const scrollState = useRef<ScrollState>({ progress: 0, velocity: 0 });
  const [activeBeat, setActiveBeat] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);
  const lenisRef = useRef<Lenis | null>(null);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updateRM = () => setReducedMotion(mq.matches);
    updateRM();
    mq.addEventListener("change", updateRM);

    gsap.registerPlugin(ScrollTrigger);

    let lenis: Lenis | null = null;
    let rafTicker: ((time: number) => void) | null = null;

    if (!mq.matches) {
      lenis = new Lenis({
        duration: 1.1,
        easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
        smoothWheel: true,
        touchMultiplier: 1.4,
      });
      lenisRef.current = lenis;
      lenis.on("scroll", ScrollTrigger.update);

      rafTicker = (time: number) => {
        lenis?.raf(time * 1000);
      };
      gsap.ticker.add(rafTicker);
      gsap.ticker.lagSmoothing(0);
    }

    const ctx = gsap.context(() => {
      if (!containerRef.current) return;
      ScrollTrigger.create({
        trigger: containerRef.current,
        start: "top top",
        end: "bottom bottom",
        scrub: mq.matches ? 0 : 0.45,
        onUpdate: (self) => {
          const p = Math.min(1, Math.max(0, self.progress));
          scrollState.current.progress = p;
          scrollState.current.velocity = self.getVelocity();
          const nextBeat = progressToBeat(p);
          setActiveBeat((prev) => (prev === nextBeat ? prev : nextBeat));
        },
      });
    }, containerRef);

    return () => {
      mq.removeEventListener("change", updateRM);
      ctx.revert();
      if (rafTicker) gsap.ticker.remove(rafTicker);
      if (lenis) lenis.destroy();
      lenisRef.current = null;
    };
  }, [containerRef]);

  const jumpToBeat = (beatIndex: number) => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const maxScroll = Math.max(1, containerRef.current.scrollHeight - window.innerHeight);
    const targetPct = BEAT_THRESHOLDS[Math.min(BEAT_THRESHOLDS.length - 1, Math.max(0, beatIndex))] + 0.02;
    const targetY = window.scrollY + rect.top + maxScroll * Math.min(0.98, targetPct);

    if (lenisRef.current && !reducedMotion) {
      lenisRef.current.scrollTo(targetY, { duration: 1.0 });
    } else {
      window.scrollTo({ top: targetY, behavior: reducedMotion ? "auto" : "smooth" });
    }
  };

  return { scrollState, activeBeat, reducedMotion, jumpToBeat };
}
