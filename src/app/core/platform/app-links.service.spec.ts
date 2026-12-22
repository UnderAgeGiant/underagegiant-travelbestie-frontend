import { NgZone } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NavigationEnd, NavigationStart, Router } from '@angular/router';
import { Subject } from 'rxjs';
import { Capacitor } from '@capacitor/core';
import { AppLinksService } from './app-links.service';
import { ReferralService } from '../referral/referral.service';

let open: ((e: { url: string }) => void) | undefined;
jest.mock('@capacitor/app', () => ({ App: { addListener: (name: string, cb: typeof open) => { if (name === 'appUrlOpen') open = cb; return Promise.resolve({ remove: () => undefined }); } } }));

describe('AppLinksService', () => {
  const captureFromUrl = jest.fn();
  let events: Subject<unknown>;
  let router: { url: string; navigated: boolean; events: Subject<unknown>; navigateByUrl: jest.Mock };

  function start(platform = 'android', navigated = false): void {
    open = undefined;
    events = new Subject();
    router = { url: '/', navigated, events, navigateByUrl: jest.fn().mockResolvedValue(true) };
    jest.spyOn(Capacitor, 'getPlatform').mockReturnValue(platform);
    TestBed.configureTestingModule({ providers: [{ provide: Router, useValue: router }, { provide: ReferralService, useValue: { captureFromUrl } }] });
    TestBed.inject(AppLinksService).start();
  }
  beforeEach(() => captureFromUrl.mockReset());
  afterEach(() => jest.restoreAllMocks());

  it('cold start: waits for the first NavigationEnd, then opens the link and captures the referral', async () => {
    start();
    open!({ url: 'https://tripilove.com/shared/abc?ref=ana7k2xq' });
    events.next(new NavigationStart(1, '/'));
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    router.navigated = true;
    events.next(new NavigationEnd(1, '/', '/'));
    expect(router.navigateByUrl).toHaveBeenCalledTimes(1);
    expect(router.navigateByUrl).toHaveBeenCalledWith('/shared/abc?ref=ana7k2xq');
    expect(captureFromUrl).not.toHaveBeenCalled();
    await Promise.resolve(); await Promise.resolve();
    expect(captureFromUrl).toHaveBeenCalledTimes(1);
  });

  it('running app: opens at once, inside the Angular zone', () => {
    start('ios', true);
    let inZone = false;
    router.navigateByUrl.mockImplementation(async () => { inZone = NgZone.isInAngularZone(); return true; });
    open!({ url: 'https://www.tripilove.com/?ref=ana7k2xq' });
    expect(router.navigateByUrl).toHaveBeenCalledWith('/?ref=ana7k2xq');
    expect(inZone).toBe(true);
  });

  it('an old ?share= link opens the shared plan', () => {
    start('android', true);
    open!({ url: 'https://tripilove.com/?share=abc' });
    expect(router.navigateByUrl).toHaveBeenCalledWith('/shared/abc');
  });

  it.each(['https://evil.com/shared/abc', 'http://tripilove.com/shared/abc', 'https://tripilove.com.evil.com/shared/a', 'not a url'])('ignores %s', (url) => {
    start('android', true);
    open!({ url });
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('web: registers nothing', () => { start('web'); expect(open).toBeUndefined(); });
});
