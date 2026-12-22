const VERSION = /^\d+(\.\d+)*$/;

/** Numeric per part, so 1.10.0 > 1.9.0 and 1.2 = 1.2.0. A malformed version compares equal: it must never block the app. */
export function compareVersions(a: string, b: string): -1 | 0 | 1 {
  if (!VERSION.test(a) || !VERSION.test(b)) return 0;
  const [pa, pb] = [a, b].map(v => v.split('.').map(Number));
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}
