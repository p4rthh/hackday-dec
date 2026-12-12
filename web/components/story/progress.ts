"use client";

// Scroll position as story time. The 3D scene reads `story` every frame without
// re-rendering React; DOM parts subscribe to the few discrete values they show.
import { useSyncExternalStore } from "react";

export const BEATS = ["hero", "claim", "compare", "audit", "verdict", "dossier", "water", "drain"] as const;
export type Beat = (typeof BEATS)[number];

export const story = {
  /** index of the pinned beat */
  index: 0,
  /** 0..1 through the pinned part of that beat */
  q: 0,
  /** 0..1 handoff into the next beat */
  h: 0,
  /** before/after position chosen by dragging; scrolling clears it */
  wipe: null as number | null,
};

const listeners = new Set<() => void>();
export const emit = () => listeners.forEach((fn) => fn());

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

export function useStory<T extends string | number | boolean>(select: () => T, initial: T): T {
  return useSyncExternalStore(subscribe, select, () => initial);
}

export const beatIndex = (beat: Beat) => BEATS.indexOf(beat);
export const activeIndex = () => (story.h > 0.5 ? story.index + 1 : story.index);

/** q of a beat as seen from anywhere in the story: 0 before it, 1 after it. */
export function progressOf(beat: Beat): number {
  const i = beatIndex(beat);
  return story.index === i ? story.q : story.index > i ? 1 : 0;
}

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export const range = (v: number, from: number, to: number) => clamp01((v - from) / (to - from));
export const smooth = (v: number) => v * v * (3 - 2 * v);

export const wipePosition = () => story.wipe ?? smooth(range(progressOf("compare"), 0.12, 0.85));

/** Which layers the audit has switched on, as a number of completed tool rows. */
export const auditRows = (total: number) =>
  Math.floor(range(progressOf("audit"), 0.02, 0.86) * total + 1e-6);

/** Each section is one beat; its first child is the pinned copy. */
export function trackScroll(sections: HTMLElement[]): () => void {
  let frames: { top: number; pinned: number; view: number }[] = [];
  const update = () => {
    const y = window.scrollY;
    let index = 0;
    for (let i = 0; i < frames.length; i++) if (y >= frames[i].top - 1) index = i;
    const { top, pinned, view } = frames[index];
    story.index = index;
    story.q = clamp01((y - top) / pinned);
    story.h = index < frames.length - 1 ? clamp01((y - top - pinned) / view) : 0;
    emit();
  };
  const measure = () => {
    frames = sections.map((section) => {
      const copy = section.firstElementChild as HTMLElement;
      const stickyTop = parseFloat(getComputedStyle(copy).top) || 0;
      return {
        top: section.getBoundingClientRect().top + window.scrollY - stickyTop,
        pinned: Math.max(section.offsetHeight - copy.offsetHeight, 1),
        view: Math.max(copy.offsetHeight, 1),
      };
    });
    update();
  };
  const onScroll = () => {
    story.wipe = null;
    update();
  };
  measure();
  window.addEventListener("scroll", onScroll, { passive: true });
  const observer = new ResizeObserver(measure);
  observer.observe(document.body);
  return () => {
    window.removeEventListener("scroll", onScroll);
    observer.disconnect();
  };
}
