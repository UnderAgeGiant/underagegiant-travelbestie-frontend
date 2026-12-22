import { compareVersions } from './version-compare';

describe('compareVersions', () => {
  it.each([
    ['1.10.0', '1.9.0', 1], ['1.9.0', '1.10.0', -1], ['1.2.0', '1.2.0', 0], ['1.2', '1.2.0', 0],
    ['2.0.0', '1.99.99', 1], ['x', '1.0.0', 0], ['1.0.0', '', 0], ['1.0.0-beta', '9.0.0', 0], ['1..0', '9.0.0', 0],
  ] as const)('%s vs %s → %i', (a, b, r) => expect(compareVersions(a, b)).toBe(r));
});
