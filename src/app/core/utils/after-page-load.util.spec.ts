import { afterPageLoad, belowFoldReady, markHeroPending, markHeroSettled, resetAfterPageLoadForTest } from './after-page-load.util';

describe('afterPageLoad', () => {
  const ric = (window as any).requestIdleCallback;

  beforeEach(() => {
    resetAfterPageLoadForTest();
    jest.useFakeTimers();
    (window as any).requestIdleCallback = (cb: () => void) => setTimeout(cb, 1);
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    (window as any).requestIdleCallback = ric;
  });

  it('turns true after load plus idle', () => {
    jest.spyOn(document, 'readyState', 'get').mockReturnValue('loading');
    const loaded = afterPageLoad();
    expect(loaded()).toBe(false);
    jest.runAllTimers();
    expect(loaded()).toBe(false);
    window.dispatchEvent(new Event('load'));
    expect(loaded()).toBe(false);
    jest.runAllTimers();
    expect(loaded()).toBe(true);
  });

  it('turns true when the document is already complete', () => {
    jest.spyOn(document, 'readyState', 'get').mockReturnValue('complete');
    const loaded = afterPageLoad();
    expect(loaded()).toBe(false);
    jest.runAllTimers();
    expect(loaded()).toBe(true);
  });

  it('falls back to setTimeout without requestIdleCallback', () => {
    delete (window as any).requestIdleCallback;
    jest.spyOn(document, 'readyState', 'get').mockReturnValue('complete');
    const loaded = afterPageLoad();
    jest.runAllTimers();
    expect(loaded()).toBe(true);
  });

  it('returns the same signal', () => {
    jest.spyOn(document, 'readyState', 'get').mockReturnValue('loading');
    const add = jest.spyOn(window, 'addEventListener');
    expect(afterPageLoad()).toBe(afterPageLoad());
    expect(add.mock.calls.filter(([type]) => type === 'load')).toHaveLength(1);
  });
});

describe('belowFoldReady', () => {
  beforeEach(() => {
    resetAfterPageLoadForTest();
    jest.useFakeTimers();
    jest.spyOn(document, 'readyState', 'get').mockReturnValue('complete');
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('without a hero (e.g. /about) follows afterPageLoad', () => {
    const ready = belowFoldReady();
    expect(ready()).toBe(false);
    jest.runAllTimers();
    expect(ready()).toBe(true);
  });

  // Production: the lazy landing chunk arrives after window `load`, so `load` alone would not hold anything back.
  it('with a hero waits for its image, even after window load', () => {
    const ready = belowFoldReady();
    markHeroPending();
    jest.runAllTimers();
    expect(afterPageLoad()()).toBe(true);
    expect(ready()).toBe(false);
    markHeroSettled();
    expect(ready()).toBe(false);   // one idle callback after the image
    jest.runAllTimers();
    expect(ready()).toBe(true);
  });

  it('a hero registering after a transient true still holds the images back', () => {
    const ready = belowFoldReady();
    jest.runAllTimers();
    expect(ready()).toBe(true);
    markHeroPending();
    expect(ready()).toBe(false);
  });

  it('stays true once settled, even if a hero mounts again later (SPA navigation)', () => {
    markHeroPending();
    markHeroSettled();
    jest.runAllTimers();
    markHeroPending();
    expect(belowFoldReady()()).toBe(true);
  });
});
