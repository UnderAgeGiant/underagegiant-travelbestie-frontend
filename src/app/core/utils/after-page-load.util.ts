import { computed, signal, Signal, WritableSignal } from '@angular/core';

type Hero = 'none' | 'pending' | 'done';
let state: { loaded: WritableSignal<boolean>; ro: Signal<boolean> } | null = null;
let hero = signal<Hero>('none');
let ready: Signal<boolean> | null = null;

function whenIdle(fn: () => void): void {
  const ric = (window as any).requestIdleCallback;
  if (ric) ric(fn, { timeout: 2000 });
  else setTimeout(fn, 200);
}

/** True once the window `load` event has fired plus one idle callback. One shared signal and one listener. */
export function afterPageLoad(): Signal<boolean> {
  if (state) return state.ro;
  const loaded = signal(false);
  state = { loaded, ro: loaded.asReadonly() };
  const idle = () => whenIdle(() => loaded.set(true));
  if (document.readyState === 'complete') idle();
  else window.addEventListener('load', idle, { once: true });
  return state.ro;
}

/** The landing hero calls this when it is created: below-the-fold images then wait for its image, not just `load`
 *  (in production the lazy landing chunk, and so the hero, arrives after window `load`). */
export function markHeroPending(): void {
  if (hero() === 'none') hero.set('pending');
}

/** The hero's active image loaded or failed: release the below-the-fold images after one idle callback. */
export function markHeroSettled(): void {
  if (hero() === 'pending') whenIdle(() => hero.set('done'));
}

/** True when images below the first screen may load without competing with the LCP image:
 *  after the hero image on pages that have one, else after page load. */
export function belowFoldReady(): Signal<boolean> {
  if (ready) return ready;
  const loaded = afterPageLoad();
  return ready = computed(() => hero() === 'done' || (hero() === 'none' && loaded()));
}

export function resetAfterPageLoadForTest(): void {
  state = null;
  ready = null;
  hero = signal<Hero>('none');
}
