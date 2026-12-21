import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { PushService } from './push.service';
import { environment } from '../../../environments/environment';

jest.mock('firebase/app', () => ({ getApps: () => [], initializeApp: () => ({}) }));
jest.mock('firebase/messaging', () => ({ getMessaging: () => ({}), getToken: () => Promise.resolve('fcm-token-1') }));

describe('PushService (web)', () => {
  let httpMock: HttpTestingController;
  let svc: PushService;
  const requestPermission = jest.fn();
  const url = `${environment.apiUrl}/push/devices`;
  const original = { firebase: environment.firebase, vapidKey: environment.firebaseVapidKey };

  /** Rebuilds the service so its constructor sees the current env / localStorage. */
  const fresh = () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    httpMock = TestBed.inject(HttpTestingController);
    svc = TestBed.inject(PushService);
  };

  /** Lets the awaited dynamic imports + SW registration settle so the HTTP call is issued. */
  const settle = () => new Promise(r => setTimeout(r, 0));

  beforeEach(() => {
    localStorage.clear();
    requestPermission.mockReset();
    environment.firebase = { apiKey: 'k', projectId: 'p', appId: 'a', messagingSenderId: 's' };
    environment.firebaseVapidKey = 'v';
    Object.defineProperty(window, 'Notification', { configurable: true, value: { requestPermission, permission: 'default' } });
    Object.defineProperty(window, 'PushManager', { configurable: true, value: function PushManager() {} });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { register: () => Promise.resolve({}), addEventListener: jest.fn() },
    });
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    httpMock = TestBed.inject(HttpTestingController);
    svc = TestBed.inject(PushService);
  });

  afterEach(() => {
    httpMock.verify();
    environment.firebase = original.firebase;
    environment.firebaseVapidKey = original.vapidKey;
  });

  it('never asks for permission from its constructor', () => {
    expect(svc.supported()).toBe(true);
    expect(requestPermission).not.toHaveBeenCalled();
  });

  it('enable(): granted → posts { token, platform: web } and stores the token', async () => {
    requestPermission.mockResolvedValue('granted');
    const result = svc.enable();
    await settle();
    const req = httpMock.expectOne(url);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ token: 'fcm-token-1', platform: 'web' });
    req.flush(null, { status: 204, statusText: 'No Content' });
    expect(await result).toBe('granted');
    expect(localStorage.getItem('tb_push_token')).toBe('fcm-token-1');
    expect(svc.enabled()).toBe(true);
  });

  it('enable(): denied → no POST, returns denied', async () => {
    requestPermission.mockResolvedValue('denied');
    expect(await svc.enable()).toBe('denied');
    httpMock.expectNone(url);
    expect(svc.enabled()).toBe(false);
  });

  it('enable(): unsupported without the Firebase config → no prompt', async () => {
    environment.firebaseVapidKey = '';
    fresh();
    expect(svc.supported()).toBe(false);
    expect(await svc.enable()).toBe('unsupported');
    expect(requestPermission).not.toHaveBeenCalled();
  });

  it('disable(): sends DELETE with the stored token synchronously and clears it on success', async () => {
    localStorage.setItem('tb_push_token', 'fcm-token-1');
    const done = svc.disable();
    const req = httpMock.expectOne(url);   // issued before disable() returns: logout clears the JWT right after
    expect(req.request.method).toBe('DELETE');
    expect(req.request.body).toEqual({ token: 'fcm-token-1' });
    req.flush(null, { status: 204, statusText: 'No Content' });
    await done;
    expect(localStorage.getItem('tb_push_token')).toBeNull();
    expect(svc.enabled()).toBe(false);
  });

  it('disable(): a failed DELETE keeps the token, so the next login moves it (review F-1)', async () => {
    localStorage.setItem('tb_push_token', 'fcm-token-1');
    fresh();
    const done = svc.disable();
    httpMock.expectOne(url).flush({ error: 'x' }, { status: 500, statusText: 'Server Error' });
    await done;
    expect(localStorage.getItem('tb_push_token')).toBe('fcm-token-1');
    expect(svc.enabled()).toBe(true);
  });

  it('enable(): a dismissed prompt returns default, not denied (review F-2)', async () => {
    requestPermission.mockResolvedValue('default');
    expect(await svc.enable()).toBe('default');
    httpMock.expectNone(url);
  });

  it('disable(): nothing stored → no request', async () => {
    await svc.disable();
    httpMock.expectNone(url);
  });

  it('resync(): re-registers a stored token without prompting when permission is granted', async () => {
    localStorage.setItem('tb_push_token', 'old');
    (window.Notification as unknown as { permission: string }).permission = 'granted';
    fresh();
    void svc.resync();
    await settle();
    httpMock.expectOne(url).flush(null, { status: 204, statusText: 'No Content' });
    await settle();
    expect(requestPermission).not.toHaveBeenCalled();
    expect(localStorage.getItem('tb_push_token')).toBe('fcm-token-1');
  });

  it('resync(): permission revoked → forgets the token, no request', async () => {
    localStorage.setItem('tb_push_token', 'old');
    (window.Notification as unknown as { permission: string }).permission = 'denied';
    fresh();
    await svc.resync();
    httpMock.expectNone(url);
    expect(localStorage.getItem('tb_push_token')).toBeNull();
    expect(svc.enabled()).toBe(false);
  });
});
