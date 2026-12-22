import { TestBed, fakeAsync, flushMicrotasks } from '@angular/core/testing';
import { provideHttpClient, withXhr, withInterceptors } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { of } from 'rxjs';
import { AuthService } from './auth.service';
import { authInterceptor } from './auth.interceptor';
import { PushService } from '../push/push.service';
import { Capacitor } from '@capacitor/core';
import { TokenStore } from './token-store';

describe('AuthService', () => {
  let service: AuthService;
  let http: HttpTestingController;

  beforeEach(() => {
    // AuthService stores the token in sessionStorage; clear both storages so the
    // signal field initializer starts clean in every test.
    localStorage.clear();
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        AuthService,
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
      ],
    });
    service = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
    // jsdom does not implement crypto.subtle — mock it to allow HTTP path tests
    (service as any)['encryptPayload'] = jest.fn().mockResolvedValue({ encryptedPayload: 'mock-encrypted' });
  });

  afterEach(() => http.verify());

  it('stores token and user after login', () => {
    // encryptPayload returns a Promise (async crypto.subtle). Mock it with a
    // synchronous Observable so from(observable) emits immediately and the HTTP
    // call is available synchronously for http.expectOne().
    jest.spyOn(service as any, 'encryptPayload').mockReturnValue(of({ encryptedPayload: 'fake' }));
    service.login('test@test.com', 'pass', 'tok').subscribe();

    const req = http.expectOne(r => r.url.includes('/auth/login'));
    // The refresh token now arrives as an HttpOnly cookie the test backend does not model.
    req.flush({ token: 'fake.jwt.token', user: { name: 'Test', email: 'test@test.com' } });

    expect(service.token()).toBe('fake.jwt.token');
    expect(service.currentUser()?.name).toBe('Test');
    expect(localStorage.getItem('tb_refresh_token')).toBeNull();
  });

  it('login sends X-Anonymous-Id so the backend can migrate anon seen-state onto this account', () => {
    jest.spyOn(service as any, 'encryptPayload').mockReturnValue(of({ encryptedPayload: 'fake' }));
    service.login('test@test.com', 'pass', 'tok').subscribe();

    const req = http.expectOne(r => r.url.includes('/auth/login'));
    expect(req.request.headers.get('X-Anonymous-Id')).toMatch(/^[0-9a-f-]{36}$/i);
    req.flush({ token: 'fake.jwt.token', user: { name: 'Test', email: 'test@test.com' } });
  });

  it('register sends X-Anonymous-Id too', () => {
    jest.spyOn(service as any, 'encryptPayload').mockReturnValue(of({ encryptedPayload: 'fake' }));
    service.register('Test', 'test@test.com', 'pass', '123456').subscribe();

    const req = http.expectOne(r => r.url.includes('/auth/register'));
    expect(req.request.headers.get('X-Anonymous-Id')).toMatch(/^[0-9a-f-]{36}$/i);
    req.flush({ token: 'fake.jwt.token', user: { name: 'Test', email: 'test@test.com' } });
  });

  it('register sends the pending referral next to encryptedPayload and clears it on 201', () => {
    localStorage.setItem('tb_referral', JSON.stringify({ code: 'ana7k2xq', channel: 'card', at: Date.now() }));
    jest.spyOn(service as any, 'encryptPayload').mockReturnValue(of({ encryptedPayload: 'fake' }));
    service.register('Test', 'test@test.com', 'pass', '123456').subscribe();

    const req = http.expectOne(r => r.url.includes('/auth/register'));
    expect(req.request.body).toEqual({ encryptedPayload: 'fake', referralCode: 'ana7k2xq', referralChannel: 'card' });
    req.flush({ token: 'fake.jwt.token', user: { name: 'Test', email: 'test@test.com' } });
    expect(localStorage.getItem('tb_referral')).toBeNull();
  });

  it('register keeps the pending referral when it fails', () => {
    localStorage.setItem('tb_referral', JSON.stringify({ code: 'ana7k2xq', channel: 'link', at: Date.now() }));
    jest.spyOn(service as any, 'encryptPayload').mockReturnValue(of({ encryptedPayload: 'fake' }));
    service.register('Test', 'test@test.com', 'pass', '123456').subscribe({ error: () => {} });
    http.expectOne(r => r.url.includes('/auth/register')).flush({}, { status: 400, statusText: 'Bad Request' });
    expect(localStorage.getItem('tb_referral')).not.toBeNull();
  });

  it('register without a pending referral sends only encryptedPayload', () => {
    jest.spyOn(service as any, 'encryptPayload').mockReturnValue(of({ encryptedPayload: 'fake' }));
    service.register('Test', 'test@test.com', 'pass', '123456').subscribe();
    const req = http.expectOne(r => r.url.includes('/auth/register'));
    expect(req.request.body).toEqual({ encryptedPayload: 'fake' });
    req.flush({ token: 'fake.jwt.token', user: { name: 'Test', email: 'test@test.com' } });
  });

  it('refresh sends X-Anonymous-Id', () => {
    service.refreshAccessToken().subscribe();
    const req = http.expectOne(r => r.url.includes('/auth/refresh'));
    expect(req.request.headers.get('X-Anonymous-Id')).toMatch(/^[0-9a-f-]{36}$/i);
    req.flush({ token: 'fake.jwt.token', user: { name: 'Test', email: 'test@test.com' } });
  });

  it('maps HTTP 409 on updateProfile to code CONFLICT', done => {
    jest.spyOn(service as any, 'encryptPayload').mockReturnValue(of({ encryptedPayload: 'fake' }));
    service.updateProfile({ username: 'ana' }).subscribe({ error: (e: { code: string }) => { expect(e.code).toBe('CONFLICT'); done(); } });
    http.expectOne(r => r.url.endsWith('/auth/profile')).flush({ error: 'USERNAME_TAKEN' }, { status: 409, statusText: 'Conflict' });
  });

  it('firstPlanAvailable() is false when the backend omits the field', () => {
    service.setTokens('t', { name: 'Test', email: 'test@test.com' });
    expect(service.firstPlanAvailable()).toBe(false);
    service.setTokens('t', { name: 'Test', email: 'test@test.com', firstPlanAvailable: true });
    expect(service.firstPlanAvailable()).toBe(true);
  });

  it('setFirstPlanAvailable(false) flips the computed and the localStorage marker', () => {
    service.setTokens('t', { name: 'Test', email: 'test@test.com', firstPlanAvailable: true });
    service.setFirstPlanAvailable(false);
    expect(service.firstPlanAvailable()).toBe(false);
    expect(JSON.parse(localStorage.getItem('tb_session_user')!).firstPlanAvailable).toBe(false);
  });

  it('isLoggedIn returns false when no token', () => {
    expect(service.isLoggedIn()).toBe(false);
  });

  it('never seeds a mock user registry into localStorage', () => {
    expect(localStorage.getItem('tb_mock_users')).toBeNull();
  });

  it('logout clears token and user', () => {
    service.logout();
    expect(service.token()).toBeNull();
    expect(service.currentUser()).toBeNull();
  });

  it('logout unregisters this device from push while the JWT is still set (F28)', () => {
    const push = TestBed.inject(PushService);
    let tokenAtDisable: string | null = 'unset';
    jest.spyOn(push, 'disable').mockImplementation(() => { tokenAtDisable = service.token(); return Promise.resolve(); });
    service.setTokens('jwt-1', { name: 'A', email: 'a@x.cl' });
    service.logout();
    expect(tokenAtDisable).toBe('jwt-1');
    http.match(() => true).forEach(r => r.flush({}));
  });
});

describe('AuthService boot-time silent refresh (NG0200 regression)', () => {
  // authInterceptor calls inject(AuthService) on every outgoing request, including the
  // one the constructor fires for itself. If that call is dispatched synchronously
  // during construction, Angular's DI detects the re-entrant inject(AuthService) as a
  // circular dependency (NG0200) before the request ever reaches the network — silently
  // caught by refreshAccessToken()'s catchError, which then wipes the session marker on
  // every reload. The constructor must defer the call past construction (queueMicrotask)
  // so the interceptor's inject(AuthService) resolves against the finished singleton.
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('does not throw NG0200 and issues the refresh request when a session marker exists on construction', fakeAsync(() => {
    localStorage.setItem('tb_session_user', JSON.stringify({ name: 'Test', email: 'test@test.com' }));
    TestBed.configureTestingModule({
      providers: [
        AuthService,
        provideHttpClient(withXhr(), withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });

    expect(() => TestBed.inject(AuthService)).not.toThrow();

    flushMicrotasks();
    const http = TestBed.inject(HttpTestingController);
    const req = http.expectOne(r => r.url.includes('/auth/refresh'));
    req.flush({ token: 'fresh.jwt.token', user: { name: 'Test', email: 'test@test.com' } });
    http.verify();
  }));
});

describe('AuthService — Turnstile token (F88)', () => {
  let service: AuthService;
  let http: HttpTestingController;
  let encrypt: jest.SpyInstance;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    TestBed.configureTestingModule({ providers: [AuthService, provideHttpClient(withXhr()), provideHttpClientTesting()] });
    service = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
    encrypt = jest.spyOn(service as any, 'encryptPayload').mockReturnValue(of({ encryptedPayload: 'fake' }));
  });
  afterEach(() => http.verify());

  it('login sends the token as a plain field next to encryptedPayload (RSA plaintext cap, contract §1.3)', () => {
    service.login('a@b.cl', 'pw', 'tok-1').subscribe();
    expect(encrypt).toHaveBeenCalledWith({ email: 'a@b.cl', password: 'pw' });
    const req = http.expectOne(r => r.url.endsWith('/auth/login'));
    expect(req.request.body).toEqual({ encryptedPayload: 'fake', turnstileToken: 'tok-1' });
    req.flush({ token: 't', user: { name: 'A', email: 'a@b.cl' } });
  });

  it('requestOtp posts the token in the plain body', () => {
    service.requestOtp('a@b.cl', 'tok-2').subscribe();
    const req = http.expectOne(r => r.url.endsWith('/auth/request-otp'));
    expect(req.request.body).toEqual({ email: 'a@b.cl', turnstileToken: 'tok-2' });
    req.flush(null);
  });

  it.each([
    [400, 'CAPTCHA_REQUIRED'],
    [403, 'CAPTCHA_FAILED'],
    [503, 'CAPTCHA_UNAVAILABLE'],
  ])('a %i %s keeps its code on login and requestOtp', (status, code) => {
    const got: string[] = [];
    service.login('a@b.cl', 'pw', 't').subscribe({ error: e => got.push(e.code) });
    http.expectOne(r => r.url.endsWith('/auth/login')).flush({ error: 'x', code }, { status, statusText: 'x' });
    service.requestOtp('a@b.cl', 't').subscribe({ error: e => got.push(e.code) });
    http.expectOne(r => r.url.endsWith('/auth/request-otp')).flush({ error: 'x', code }, { status, statusText: 'x' });
    expect(got).toEqual([code, code]);
  });
});

describe('AuthService — account deletion (F90)', () => {
  let service: AuthService;
  let http: HttpTestingController;
  let encrypt: jest.SpyInstance;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    TestBed.configureTestingModule({ providers: [AuthService, provideHttpClient(withXhr()), provideHttpClientTesting()] });
    service = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
    encrypt = jest.spyOn(service as any, 'encryptPayload').mockReturnValue(of({ encryptedPayload: 'fake' }));
  });
  afterEach(() => http.verify());

  it('requestDeleteOtp posts the encrypted password to /auth/request-delete-otp', () => {
    let msg = '';
    service.requestDeleteOtp('pw').subscribe(r => (msg = r.message));
    expect(encrypt).toHaveBeenCalledWith({ currentPassword: 'pw' });
    const req = http.expectOne(r => r.url.endsWith('/auth/request-delete-otp'));
    expect(req.request.body).toEqual({ encryptedPayload: 'fake' });
    req.flush({ message: 'Te enviamos un código' });
    expect(msg).toBe('Te enviamos un código');
  });

  it('deleteAccount posts password + otp with credentials and clears the session on 204', () => {
    service.setTokens('t', { name: 'Ana', email: 'ana@mail.com' });
    service.deleteAccount('pw', '123456').subscribe();
    expect(encrypt).toHaveBeenCalledWith({ currentPassword: 'pw', otp: '123456' });
    const req = http.expectOne(r => r.url.endsWith('/auth/delete-account'));
    expect(req.request.body).toEqual({ encryptedPayload: 'fake' });
    expect(req.request.withCredentials).toBe(true);
    req.flush(null, { status: 204, statusText: 'No Content' });
    expect(service.token()).toBeNull();
    expect(localStorage.getItem('tb_session_user')).toBeNull();
  });

  it('deleteAccount errors carry the server copy and keep the session', () => {
    service.setTokens('t', { name: 'Ana', email: 'ana@mail.com' });
    let err: { message: string } | undefined;
    service.deleteAccount('pw', '000000').subscribe({ error: e => (err = e) });
    http.expectOne(r => r.url.endsWith('/auth/delete-account'))
      .flush({ error: 'Código incorrecto. Se ha enviado un nuevo código a tu correo.' }, { status: 400, statusText: 'Bad Request' });
    expect(err?.message).toBe('Código incorrecto. Se ha enviado un nuevo código a tu correo.');
    expect(service.token()).toBe('t');
  });

  it('a register response with returningUser: true raises returningUserWelcome until dismissed', () => {
    service.register('Ana', 'ana@mail.com', 'pw', '123456').subscribe();
    http.expectOne(r => r.url.endsWith('/auth/register')).flush({ token: 't', user: { name: 'Ana', email: 'ana@mail.com' }, returningUser: true });
    expect(service.returningUserWelcome()).toBe(true);
    service.dismissReturningUserWelcome();
    expect(service.returningUserWelcome()).toBe(false);
  });

  it('a register response without returningUser leaves returningUserWelcome false', () => {
    service.register('Ana', 'ana@mail.com', 'pw', '123456').subscribe();
    http.expectOne(r => r.url.endsWith('/auth/register')).flush({ token: 't', user: { name: 'Ana', email: 'ana@mail.com' } });
    expect(service.returningUserWelcome()).toBe(false);
  });
});

describe('AuthService — app session (F28, native)', () => {
  const USER = { name: 'Ana', email: 'ana@mail.com' };
  let stored: string | null;
  let store: { get: jest.Mock; set: jest.Mock; clear: jest.Mock };
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    stored = null;
    store = {
      // Promise.resolve, not async: fakeAsync can't flush native async functions.
      get: jest.fn(() => Promise.resolve(stored)),
      set: jest.fn((t: string) => { stored = t; return Promise.resolve(); }),
      clear: jest.fn(() => { stored = null; return Promise.resolve(); }),
    };
  });
  afterEach(() => { http.verify(); jest.restoreAllMocks(); });

  function boot(platform = 'android'): AuthService {
    jest.spyOn(Capacitor, 'getPlatform').mockReturnValue(platform);
    TestBed.configureTestingModule({
      providers: [
        AuthService,
        { provide: TokenStore, useValue: store },
        provideHttpClient(withXhr(), withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    const service = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
    jest.spyOn(service as any, 'encryptPayload').mockReturnValue(of({ encryptedPayload: 'fake' }));
    flushMicrotasks();
    return service;
  }
  const refreshCall = () => http.expectOne(r => r.url.endsWith('/auth/refresh'));

  it.each(['login', 'register'] as const)('%s stores the body refresh token and uses no cookie', fakeAsync((path: 'login' | 'register') => {
    const service = boot();
    (path === 'login' ? service.login('a@b.cl', 'pw', 'tok') : service.register('Ana', 'a@b.cl', 'pw', '123456')).subscribe();
    const req = http.expectOne(r => r.url.endsWith(`/auth/${path}`));
    expect(req.request.withCredentials).toBe(false);
    expect(req.request.headers.get('X-Client')).toBe('app');
    req.flush({ token: 'jwt', user: USER, refreshToken: 'r1' });
    flushMicrotasks();
    expect(stored).toBe('r1');
    expect(service.token()).toBe('jwt');
  }));

  it.each([[window, 'online'], [document, 'visibilitychange']] as const)('an offline launch recovers the session on %s %s', fakeAsync((target: EventTarget, event: string) => {
    stored = 'r1';
    localStorage.setItem('tb_session_user', JSON.stringify(USER));
    const service = boot();
    refreshCall().error(new ProgressEvent('error'));
    flushMicrotasks();
    expect(service.isLoggedIn()).toBe(false);
    target.dispatchEvent(new Event(event));
    flushMicrotasks();
    refreshCall().flush({ token: 'jwt2', user: USER, refreshToken: 'r2' });
    flushMicrotasks();
    expect(service.token()).toBe('jwt2');
    target.dispatchEvent(new Event(event));   // signed in: nothing to do
    flushMicrotasks();
  }));

  it('login still succeeds when secure storage rejects the write', fakeAsync(() => {
    const service = boot();
    store.set.mockRejectedValueOnce(new Error('osError'));
    service.login('a@b.cl', 'pw', 'tok').subscribe();
    http.expectOne(r => r.url.endsWith('/auth/login')).flush({ token: 'jwt', user: USER, refreshToken: 'r1' });
    flushMicrotasks();
    expect(service.token()).toBe('jwt');
  }));

  it('boot restores the session from the stored token alone (no marker) and keeps the rotated one', fakeAsync(() => {
    stored = 'r1';
    const service = boot();
    const req = refreshCall();
    expect(req.request.body).toEqual({ refreshToken: 'r1' });
    expect(req.request.withCredentials).toBe(false);
    req.flush({ token: 'jwt2', user: USER, refreshToken: 'r2' });
    flushMicrotasks();
    expect(stored).toBe('r2');
    expect(service.isLoggedIn()).toBe(true);
  }));

  it('boot without a stored token sends nothing and drops a stale marker', fakeAsync(() => {
    localStorage.setItem('tb_session_user', JSON.stringify(USER));
    const service = boot();
    http.expectNone(r => r.url.endsWith('/auth/refresh'));
    expect(service.sessionMayExist()).toBe(false);
  }));

  it('two refreshes at once send one request', fakeAsync(() => {
    const service = boot();
    stored = 'r1';
    const results: boolean[] = [];
    service.refreshAccessToken().subscribe(r => results.push(r));
    service.refreshAccessToken().subscribe(r => results.push(r));
    flushMicrotasks();
    refreshCall().flush({ token: 'jwt2', user: USER, refreshToken: 'r2' });
    flushMicrotasks();
    expect(results).toEqual([true, true]);
    expect(stored).toBe('r2');
  }));

  it.each([0, 500])('a refresh that fails with status %i keeps the 30-day session', fakeAsync((status: number) => {
    stored = 'r1';
    localStorage.setItem('tb_session_user', JSON.stringify(USER));
    const service = boot();
    const req = refreshCall();
    if (status) req.flush({}, { status, statusText: 'x' }); else req.error(new ProgressEvent('error'));
    flushMicrotasks();
    expect(stored).toBe('r1');
    expect(service.sessionMayExist()).toBe(true);
  }));

  it('a 401 on refresh ends the session and clears the store', fakeAsync(() => {
    stored = 'r1';
    localStorage.setItem('tb_session_user', JSON.stringify(USER));
    const service = boot();
    refreshCall().flush({}, { status: 401, statusText: 'Unauthorized' });
    flushMicrotasks();
    expect(stored).toBeNull();
    expect(service.sessionMayExist()).toBe(false);
  }));

  it('logout posts the stored token, then clears the store', fakeAsync(() => {
    const service = boot();
    jest.spyOn(TestBed.inject(PushService), 'disable').mockResolvedValue(undefined);
    stored = 'r1';
    service.setTokens('jwt', USER);
    service.logout();
    expect(service.token()).toBeNull();
    flushMicrotasks();
    const req = http.expectOne(r => r.url.endsWith('/auth/logout'));
    expect(req.request.body).toEqual({ refreshToken: 'r1' });
    expect(req.request.withCredentials).toBe(false);
    // The route needs the JWT, which is already cleared by the time the stored token is read.
    expect(req.request.headers.get('Authorization')).toBe('Bearer jwt');
    req.flush({});
    expect(stored).toBeNull();
  }));

  it('deleteAccount sends the stored token and clears the store', fakeAsync(() => {
    const service = boot();
    stored = 'r1';
    service.setTokens('jwt', USER);
    service.deleteAccount('pw', '123456').subscribe();
    flushMicrotasks();
    const req = http.expectOne(r => r.url.endsWith('/auth/delete-account'));
    expect(req.request.body).toEqual({ encryptedPayload: 'fake', refreshToken: 'r1' });
    req.flush(null, { status: 204, statusText: 'No Content' });
    flushMicrotasks();
    expect(stored).toBeNull();
    expect(service.token()).toBeNull();
  }));

  it('web: never sends X-Client or a body token, never stores one, and keeps the cookie', fakeAsync(() => {
    const service = boot('web');
    service.login('a@b.cl', 'pw', 'tok').subscribe();
    const login = http.expectOne(r => r.url.endsWith('/auth/login'));
    expect(login.request.withCredentials).toBe(true);
    expect(login.request.headers.has('X-Client')).toBe(false);
    login.flush({ token: 'jwt', user: USER, refreshToken: 'must-be-ignored' });
    service.refreshAccessToken().subscribe();
    const refresh = refreshCall();
    expect(refresh.request.body).toEqual({});
    expect(refresh.request.withCredentials).toBe(true);
    refresh.flush({ token: 'jwt', user: USER });
    expect(store.set).not.toHaveBeenCalled();
    expect(store.get).not.toHaveBeenCalled();
  }));
});
