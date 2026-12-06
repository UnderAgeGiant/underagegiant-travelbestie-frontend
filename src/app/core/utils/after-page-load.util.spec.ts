import { afterPageLoad, resetAfterPageLoadForTest } from './after-page-load.util';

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
