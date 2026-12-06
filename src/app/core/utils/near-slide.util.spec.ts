import { isNearSlide } from './near-slide.util';

describe('isNearSlide', () => {
  it.each([
    [3, 3, 8, true],
    [4, 3, 8, true],
    [2, 3, 8, true],
    [5, 3, 8, false],
    [0, 7, 8, true],
    [7, 0, 8, true],
    [0, 0, 1, true],
    [1, 0, 2, true],
  ])('isNearSlide(%i, %i, %i) is %s', (i, active, count, want) => expect(isNearSlide(i, active, count)).toBe(want));
});
