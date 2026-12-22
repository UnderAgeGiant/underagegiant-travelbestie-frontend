import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import { BackButtonService } from './back-button.service';

let back: ((e: { canGoBack: boolean }) => void) | undefined;
const exitApp = jest.fn();
jest.mock('@capacitor/app', () => ({ App: {
  addListener: (name: string, cb: typeof back) => { if (name === 'backButton') back = cb; return Promise.resolve({ remove: () => undefined }); },
  exitApp: () => exitApp(),
} }));

describe('BackButtonService', () => {
  let historyBack: jest.SpyInstance;
  const router = { url: '/' };

  beforeEach(() => {
    exitApp.mockReset();
    router.url = '/';
    historyBack = jest.spyOn(window.history, 'back').mockImplementation(() => undefined);
    // jsdom has no layout: every connected element counts as visible.
    jest.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
    jest.spyOn(Capacitor, 'getPlatform').mockReturnValue('android');
    TestBed.configureTestingModule({ providers: [{ provide: Router, useValue: router }] });
    TestBed.inject(BackButtonService).start();
  });
  afterEach(() => { document.body.innerHTML = ''; jest.restoreAllMocks(); jest.useRealTimers(); });

  it.each(['/', '/?ref=x'])('at %s it exits the app', (url) => {
    router.url = url;
    back!({ canGoBack: true });
    expect(exitApp).toHaveBeenCalledTimes(1);
    expect(historyBack).not.toHaveBeenCalled();
  });

  it('elsewhere it goes back', () => {
    router.url = '/my-trips';
    back!({ canGoBack: true });
    expect(historyBack).toHaveBeenCalledTimes(1);
    expect(exitApp).not.toHaveBeenCalled();
  });

  it('elsewhere with no history (the boot redirect to /plan) it exits instead of doing nothing', () => {
    router.url = '/plan';
    back!({ canGoBack: false });
    expect(exitApp).toHaveBeenCalledTimes(1);
  });

  it('an open drawer closes through its backdrop, and nothing else happens', () => {
    document.body.innerHTML = '<div class="nav-m-backdrop"></div>';
    document.querySelector('.nav-m-backdrop')!.addEventListener('click', e => (e.target as Element).remove());
    back!({ canGoBack: true });
    expect(document.querySelector('.nav-m-backdrop')).toBeNull();
    expect(exitApp).not.toHaveBeenCalled();
    expect(historyBack).not.toHaveBeenCalled();
  });

  it('a modal that ignores backdrop taps closes through its close button', () => {
    jest.useFakeTimers();
    document.body.innerHTML = '<div class="modal-backdrop"><button aria-label="Cerrar">✕</button></div>';
    document.querySelector('button')!.addEventListener('click', () => (document.body.innerHTML = ''));
    back!({ canGoBack: true });
    jest.advanceTimersByTime(500);
    expect(document.querySelector('.modal-backdrop')).toBeNull();
    expect(exitApp).not.toHaveBeenCalled();
  });

  it('only the top overlay closes', () => {
    jest.useFakeTimers();
    document.body.innerHTML = '<div class="modal-backdrop" id="a" style="z-index:400"></div><div class="lb-overlay" id="b" style="z-index:1000"></div>';
    document.querySelectorAll('div').forEach(d => d.addEventListener('click', e => (e.currentTarget as Element).remove()));
    back!({ canGoBack: true });
    jest.advanceTimersByTime(500);
    expect(document.getElementById('b')).toBeNull();
    expect(document.getElementById('a')).not.toBeNull();
  });
});
