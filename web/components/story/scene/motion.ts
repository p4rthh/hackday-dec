let query: MediaQueryList | null = null;

export function reducedMotion(): boolean {
  query ??= window.matchMedia("(prefers-reduced-motion: reduce)");
  return query.matches;
}

/** Critically damped approach from the current value, so any scroll reversal stays continuous. */
export function approach(current: number, target: number, delta: number, rate = 6): number {
  if (reducedMotion()) return target;
  const next = current + (target - current) * (1 - Math.exp(-rate * Math.min(delta, 0.1)));
  return Math.abs(target - next) < 1e-4 ? target : next;
}
