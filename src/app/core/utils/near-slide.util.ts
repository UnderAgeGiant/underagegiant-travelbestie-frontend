/** True when slide `i` is the active one or a direct neighbour, wrapping around `count` slides. */
export function isNearSlide(i: number, active: number, count: number): boolean {
  const d = Math.abs(i - active);
  return d <= 1 || d === count - 1;
}
