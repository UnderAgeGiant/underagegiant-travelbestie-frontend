import { signal, Signal, WritableSignal } from '@angular/core';

let state: { sig: WritableSignal<boolean>; ro: Signal<boolean> } | null = null;

/** True once the window `load` event has fired plus one idle callback. Images below the first screen wait for it,
 *  so nothing competes with the hero (LCP) image. One shared signal and one listener, however many callers. */
export function afterPageLoad(): Signal<boolean> {
  if (state) return state.ro;
  const sig = signal(false);
  state = { sig, ro: sig.asReadonly() };
  const idle = () => {
    const ric = (window as any).requestIdleCallback;
    if (ric) ric(() => sig.set(true), { timeout: 2000 });
    else setTimeout(() => sig.set(true), 200);
  };
  if (document.readyState === 'complete') idle();
  else window.addEventListener('load', idle, { once: true });
  return state.ro;
}

export function resetAfterPageLoadForTest(): void {
  state = null;
}
