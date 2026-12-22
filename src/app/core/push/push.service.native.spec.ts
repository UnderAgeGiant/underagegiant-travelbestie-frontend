import { NgZone } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { Router } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import { PushService } from './push.service';
import { environment } from '../../../environments/environment';

const listeners: Record<string, (e: unknown) => void> = {};
const plugin = {
  checkPermissions: jest.fn(),
  requestPermissions: jest.fn(),
  getToken: jest.fn(),
  addListener: jest.fn(async (name: string, cb: (e: unknown) => void) => { listeners[name] = cb; }),
};
jest.mock('@capacitor-firebase/messaging', () => ({ get FirebaseMessaging() { return plugin; } }));

describe('PushService (app, F28)', () => {
  let http: HttpTestingController;
  let svc: PushService;
  const router = { url: '/', navigateByUrl: jest.fn().mockResolvedValue(true) };
  const url = `${environment.apiUrl}/push/devices`;
  const settle = () => new Promise(r => setTimeout(r, 0));

  function start(platform = 'android'): void {
    TestBed.resetTestingModule();
    jest.spyOn(Capacitor, 'getPlatform').mockReturnValue(platform);
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: Router, useValue: router }],
    });
    http = TestBed.inject(HttpTestingController);
    svc = TestBed.inject(PushService);
  }
  /** One login: resync() runs, and the POST it may send succeeds. Returns the POST bodies. */
  async function login(): Promise<unknown[]> {
    const done = svc.resync();
    await settle();
    const reqs = http.match(url);
    reqs.forEach(r => r.flush(null, { status: 204, statusText: 'No Content' }));
    await done;
    return reqs.map(r => r.request.body);
  }

  beforeEach(() => {
    localStorage.clear();
    jest.clearAllMocks();
    plugin.checkPermissions.mockResolvedValue({ receive: 'prompt' });
    plugin.requestPermissions.mockImplementation(async () => {
      plugin.checkPermissions.mockResolvedValue({ receive: 'granted' });
      return { receive: 'granted' };
    });
    plugin.getToken.mockResolvedValue({ token: 'fcm-1' });
    start();
  });
  afterEach(() => { http.verify(); jest.restoreAllMocks(); });

  it('never asks from the constructor', async () => {
    await settle();
    expect(svc.supported()).toBe(true);
    expect(plugin.requestPermissions).not.toHaveBeenCalled();
  });

  it.each(['android', 'ios'])('first login on %s asks once, then registers the FCM token with the platform', async (platform) => {
    start(platform);
    expect(await login()).toEqual([{ token: 'fcm-1', platform }]);
    expect(svc.enabled()).toBe(true);
    await login();
    expect(plugin.requestPermissions).toHaveBeenCalledTimes(1);
  });

  it('a denied prompt sends nothing and is not repeated at the next login', async () => {
    plugin.requestPermissions.mockResolvedValue({ receive: 'denied' });
    expect(await login()).toEqual([]);
    plugin.checkPermissions.mockResolvedValue({ receive: 'denied' });
    expect(await login()).toEqual([]);
    expect(plugin.requestPermissions).toHaveBeenCalledTimes(1);
    expect(svc.enabled()).toBe(false);
  });

  it('logout then login on the same phone registers it again, for the new user', async () => {
    await login();
    const out = svc.disable();
    http.expectOne(url).flush(null, { status: 204, statusText: 'No Content' });
    await out;
    expect(svc.enabled()).toBe(false);
    expect(await login()).toEqual([{ token: 'fcm-1', platform: 'android' }]);
  });

  it('switched off by the user: a later login leaves it off, and switching on works again', async () => {
    await login();
    const off = svc.turnOff();
    http.expectOne(url).flush(null, { status: 204, statusText: 'No Content' });
    await off;
    expect(await login()).toEqual([]);
    const on = svc.enable();
    await settle();
    http.expectOne(url).flush(null, { status: 204, statusText: 'No Content' });
    expect(await on).toBe('granted');
    expect((await login()).length).toBe(1);
  });

  it('a failing FCM token (no Firebase config in the build) never breaks login', async () => {
    plugin.getToken.mockRejectedValue(new Error('Default FirebaseApp is not initialized'));
    await expect(login()).resolves.toEqual([]);
    expect(svc.enabled()).toBe(false);
  });

  it('a tap opens data.url inside the Angular zone', async () => {
    await settle();
    let inZone = false;
    router.navigateByUrl.mockImplementation(async () => { inZone = NgZone.isInAngularZone(); return true; });
    listeners['notificationActionPerformed']({ actionId: 'tap', notification: { data: { url: '/my-trips?tab=trips&focus=x' } } });
    expect(router.navigateByUrl).toHaveBeenCalledWith('/my-trips?tab=trips&focus=x');
    expect(inZone).toBe(true);
  });

  it.each(['//evil.com', 'https://evil.com', '', undefined])('a tap with url %p goes nowhere', async (bad) => {
    await settle();
    listeners['notificationActionPerformed']({ actionId: 'tap', notification: { data: { url: bad } } });
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('a push received in the foreground emits received$', async () => {
    await settle();
    let n = 0;
    svc.received$.subscribe(() => n++);
    listeners['notificationReceived']({ notification: {} });
    expect(n).toBe(1);
  });
});
