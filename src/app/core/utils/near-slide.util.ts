import { linkedSignal, Signal } from '@angular/core';

/** True when slide `i` is the active one or a direct neighbour, wrapping around `count` slides. */
export function isNearSlide(i: number, active: number, count: number): boolean {
  const d = Math.abs(i - active);
  return d <= 1 || d === count - 1;
}

/** Indexes of every slide that has been near the active one so far: load these, and keep them once seen so going back never re-downloads. */
export function seenNearSlides(active: () => number, count: () => number): Signal<ReadonlySet<number>> {
  return linkedSignal<{ a: number; n: number }, ReadonlySet<number>>({
    source: () => ({ a: active(), n: count() }),
    computation: ({ a, n }, prev) => {
      const seen = new Set(prev?.value);
      for (let i = 0; i < n; i++) if (isNearSlide(i, a, n)) seen.add(i);
      return seen;
    },
  });
}
