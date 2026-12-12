"use client";

// Scroll position as story time. The 3D scene reads `story` every frame without
// re-rendering React; DOM parts subscribe to the few discrete values they show.
import { useSyncExternalStore } from "react";

export const BEATS = ["hero", "claim", "compare", "audit", "verdict", "dossier", "water", "drain", "hunt"] as const;
export type Beat = (typeof BEATS)[number];

/** A region of the screen left free of copy, in canvas pixels. The scene is composed into it. */
export interface Slot {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const story = {
  /** index of the current beat */
  index: 0,
  /** 0..1 through the pinned part of that beat */
  q: 0,
  /** 0..1 handoff into the next beat */
  h: 0,
  /** before/after position chosen by dragging; scrolling clears it */
  wipe: null as number | null,
  slots: {} as Partial<Record<Beat, Slot>>,
};

const listeners = new Set<() => void>();
export const emit = () => listeners.forEach((fn) => fn());

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

/** For parts that write to the DOM themselves instead of re-rendering. */
export const onStory = subscribe;

export function useStory<T extends string | number | boolean>(select: () => T, initial: T): T {
  return useSyncExternalStore(subscribe, select, () => initial);
}

export const beatIndex = (beat: Beat) => BEATS.indexOf(beat);
export const activeIndex = () => (story.h > 0.5 ? story.index + 1 : story.index);

/**
 * The beat whose copy is on screen. Between beats there is none: copy leaves
 * early in the handoff, the camera travels, and the next copy arrives late.
 */
export const shownIndex = () => (story.h < 0.18 ? story.index : story.h > 0.68 ? story.index + 1 : -1);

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

/** Each section is an empty stretch of scroll belonging to one beat. */
export function trackScroll(sections: HTMLElement[]): () => void {
  let frames: { top: number; pinned: number; handoff: number }[] = [];
  let view = 1;
  const update = () => {
    const y = window.scrollY;
    let index = 0;
    for (let i = 0; i < frames.length; i++) if (y >= frames[i].top - 1) index = i;
    const { top, pinned, handoff } = frames[index];
    story.index = index;
    story.q = clamp01((y - top) / pinned);
    story.h = index < frames.length - 1 ? clamp01((y - top - pinned) / handoff) : 0;
    emit();
  };
  const measure = () => {
    view = window.innerHeight;
    frames = sections.map((section) => {
      // some moves cover more ground and get more scroll (in screen heights)
      const handoff = view * Number(section.dataset.handoff ?? 1);
      return {
        top: section.getBoundingClientRect().top + window.scrollY,
        pinned: Math.max(section.offsetHeight - handoff, 1),
        handoff,
      };
    });
    update();
  };
  // scroll events can outpace the screen: do the work once per frame
  let queued = 0;
  const onScroll = () => {
    queued ||= requestAnimationFrame(() => {
      queued = 0;
      story.wipe = null;
      update();
    });
  };
  measure();
  window.addEventListener("scroll", onScroll, { passive: true });
  const observer = new ResizeObserver(measure);
  observer.observe(document.body);
  return () => {
    window.removeEventListener("scroll", onScroll);
    cancelAnimationFrame(queued);
    observer.disconnect();
  };
}

/** Keeps `story.slots` in step with where the layout leaves room. */
export function trackSlots(stage: HTMLElement): () => void {
  const slots = Array.from(stage.querySelectorAll<HTMLElement>("[data-slot]"));
  const measure = () => {
    const origin = stage.getBoundingClientRect();
    for (const slot of slots) {
      const box = slot.getBoundingClientRect();
      story.slots[slot.dataset.slot as Beat] = {
        x: box.left - origin.left,
        y: box.top - origin.top,
        w: box.width,
        h: box.height,
      };
    }
  };
  measure();
  const observer = new ResizeObserver(measure);
  observer.observe(stage);
  for (const slot of slots) observer.observe(slot);
  document.fonts.ready.then(measure);
  return () => observer.disconnect();
}
