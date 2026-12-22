import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import { environment } from '../../../../environments/environment';
import { of, throwError } from 'rxjs';
import { ApiService } from '../../../core/api/api.service';
import type { Inviter } from '../../../core/models/referral.model';
import { AuthModalComponent, loadTurnstileScript } from './auth-modal.component';
import { AuthModalService } from '../../../core/auth/auth-modal.service';
import { AuthService } from '../../../core/auth/auth.service';
import { FirstPlanService } from '../../../core/first-plan/first-plan.service';

describe('AuthModalComponent — sign-in button loading state', () => {
  let fixture: ComponentFixture<AuthModalComponent>;
  let authModal: AuthModalService;
  let auth: AuthService;
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    // jsdom has no window.turnstile — stub it so the component's renderTurnstile() polling
    // resolves immediately instead of retrying for up to 15 * 200ms.
    (window as any).turnstile = {
      render: () => 'widget-1',
      remove: () => {},
      reset: () => {},
    };
    TestBed.configureTestingModule({
      imports: [AuthModalComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting(), provideRouter([])],
    });
    auth = TestBed.inject(AuthService);
    // jsdom does not implement crypto.subtle — mock it so login()'s from(encryptPayload(...))
    // emits synchronously and the HTTP call is available right after doAuth() is called.
    jest.spyOn(auth as any, 'encryptPayload').mockReturnValue(of({ encryptedPayload: 'fake' }));

    authModal = TestBed.inject(AuthModalService);
    http = TestBed.inject(HttpTestingController);

    fixture = TestBed.createComponent(AuthModalComponent);
    authModal.openLogin();
    fixture.componentInstance.loginEmail.set('test@test.com');
    fixture.componentInstance.loginPassword.set('secret123');
    fixture.componentInstance.captchaToken.set('captcha-token');
    fixture.detectChanges();
  });

  afterEach(() => {
    delete (window as any).turnstile;
    http.verify();
  });

  function submitBtn(): HTMLButtonElement {
    return fixture.nativeElement.querySelector('.modal-foot .btn-primary') as HTMLButtonElement;
  }

  it.each(['/terms', '/privacy'])('%s opens in a tab on the web and in the browser from the app, keeping the form', (path) => {
    fixture.componentInstance.loginMode.set('register');
    fixture.detectChanges();
    const open = jest.spyOn(window, 'open').mockReturnValue(null);
    const click = () => {
      const e = new MouseEvent('click', { cancelable: true, bubbles: true });
      (fixture.nativeElement as HTMLElement).querySelector(`a[href="${path}"]`)!.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(click()).toBe(false);
    expect(open).not.toHaveBeenCalled();
    const native = jest.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    const site = jest.replaceProperty(environment, 'siteUrl', 'https://tripilove.com');
    expect(click()).toBe(true);
    expect(open).toHaveBeenCalledWith(`https://tripilove.com${path}`, '_blank', 'noopener,noreferrer');
    native.mockRestore(); site.restore(); open.mockRestore();
  });

  // A successful login kicks off several independent post-login HTTP calls (trip/karma/saved
  // plans/visited/favorites/companion status) — drain all of them so http.verify() is clean.
  function flushPostLoginRequests(): void {
    http.match(() => true).forEach(req => req.flush(req.request.method === 'GET' ? [] : null));
  }

  it('disables the submit button and shows the spinner immediately on click, before the request resolves', () => {
    expect(submitBtn().disabled).toBe(false);

    submitBtn().click();
    fixture.detectChanges();

    expect(submitBtn().disabled).toBe(true);
    expect(fixture.nativeElement.querySelector('.btn-spinner')).toBeTruthy();

    http.expectOne(r => r.url.includes('/auth/login')).flush({ token: 'fake.jwt', user: { name: 'Test', email: 'test@test.com' } });
    flushPostLoginRequests();
  });

  it('only sends one login request even if the (disabled) button is clicked again while pending', () => {
    submitBtn().click();
    fixture.detectChanges();

    // A disabled DOM button does not dispatch click — this mirrors what a real double-click
    // does in the browser, rather than calling doAuth() directly a second time.
    submitBtn().click();
    fixture.detectChanges();

    http.expectOne(r => r.url.includes('/auth/login')).flush({ token: 'fake.jwt', user: { name: 'Test', email: 'test@test.com' } });
    flushPostLoginRequests();
  });

  it('re-enables the button and hides the spinner once login succeeds', () => {
    submitBtn().click();
    fixture.detectChanges();

    http.expectOne(r => r.url.includes('/auth/login')).flush({ token: 'fake.jwt', user: { name: 'Test', email: 'test@test.com' } });
    fixture.detectChanges();

    expect(fixture.componentInstance.loginLoading()).toBe(false);
    flushPostLoginRequests();
  });

  it('clears loginLoading after a failed login, so the button is no longer stuck on the spinner', () => {
    submitBtn().click();
    fixture.detectChanges();
    expect(submitBtn().disabled).toBe(true);

    http.expectOne(r => r.url.includes('/auth/login')).flush(
      { code: 'WRONG_PASSWORD' },
      { status: 401, statusText: 'Unauthorized' },
    );
    fixture.detectChanges();

    // Loading itself is cleared — this is the double-click-prevention state under test.
    // The button may still be disabled separately because a failed attempt also resets
    // Turnstile (a real security control, unrelated to this fix) — re-solving it re-enables it.
    expect(fixture.componentInstance.loginLoading()).toBe(false);
    expect(fixture.nativeElement.querySelector('.btn-spinner')).toBeNull();

    fixture.componentInstance.captchaToken.set('captcha-token-2');
    fixture.detectChanges();
    expect(submitBtn().disabled).toBe(false);
  });

  it('fully re-mounts the Turnstile widget after a failed login instead of relying on ts.reset() (2026-09-08 feedback #2 — reset() can leave a stuck widget that never re-arms, permanently disabling the register submit button)', async () => {
    const renderSpy = jest.fn(() => 'widget-2');
    const removeSpy = jest.fn();
    const resetSpy = jest.fn();
    (window as any).turnstile = { render: renderSpy, remove: removeSpy, reset: resetSpy };
    // Re-open so this test's fresh spies are the ones renderTurnstile() actually calls.
    authModal.close();
    fixture.detectChanges();
    authModal.openLogin();
    fixture.componentInstance.loginEmail.set('test@test.com');
    fixture.componentInstance.loginPassword.set('secret123');
    fixture.componentInstance.captchaToken.set('captcha-token');
    fixture.detectChanges();
    // Flush the effect's pending setTimeout so it renders before we clear spies.
    await new Promise(resolve => setTimeout(resolve, 10));
    renderSpy.mockClear();

    submitBtn().click();
    fixture.detectChanges();
    http.expectOne(r => r.url.includes('/auth/login')).flush(
      { code: 'WRONG_PASSWORD' },
      { status: 401, statusText: 'Unauthorized' },
    );
    fixture.detectChanges();

    // The old bug: resetTurnstile() only called ts.reset(id), which can leave the widget stuck.
    expect(resetSpy).not.toHaveBeenCalled();
    expect(removeSpy).toHaveBeenCalledWith('widget-2');

    // resetTurnstile() scheduled renderTurnstile() via setTimeout(0) — let that macrotask run.
    await new Promise(resolve => setTimeout(resolve, 10));
    fixture.detectChanges();

    expect(renderSpy).toHaveBeenCalledTimes(1);
  });
});

describe('AuthModalComponent — OTP input digit filtering', () => {
  let fixture: ComponentFixture<AuthModalComponent>;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    (window as any).turnstile = {
      render: () => 'widget-1',
      remove: () => {},
      reset: () => {},
    };
    TestBed.configureTestingModule({
      imports: [AuthModalComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting(), provideRouter([])],
    });
    const authModal = TestBed.inject(AuthModalService);
    fixture = TestBed.createComponent(AuthModalComponent);
    authModal.openLogin();
  });

  afterEach(() => {
    delete (window as any).turnstile;
  });

  function otpField(): HTMLInputElement {
    return fixture.nativeElement.querySelector('input[maxlength="6"]') as HTMLInputElement;
  }

  it('strips a rejected non-digit character from the DOM value, not just the model — register OTP step', () => {
    fixture.componentInstance.loginMode.set('register');
    fixture.componentInstance.loginMode.set('register');
    fixture.componentInstance.otpStep.set(true);
    fixture.detectChanges();

    const input = otpField();
    input.value = 'a'; // simulates the browser inserting the typed character
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(fixture.componentInstance.otpCode()).toBe('');
    expect(input.value).toBe('');
  });

  it('strips non-digit characters from typed input and keeps at most 6 digits — register OTP step', () => {
    fixture.componentInstance.loginMode.set('register');
    fixture.componentInstance.loginMode.set('register');
    fixture.componentInstance.otpStep.set(true);
    fixture.detectChanges();

    const input = otpField();
    input.value = 'a1b2c3d4';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(fixture.componentInstance.otpCode()).toBe('1234');
    expect(input.value).toBe('1234');
  });

  it('strips a rejected non-digit character from the DOM value, not just the model — password reset OTP step', () => {
    fixture.componentInstance.loginMode.set('reset');
    fixture.componentInstance.resetStep.set('verify');
    fixture.detectChanges();

    const input = otpField();
    input.value = '#';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(fixture.componentInstance.resetOtp()).toBe('');
    expect(input.value).toBe('');
  });
});

describe('AuthModalComponent — accept Terms of Service before registering (2026-09-09 feedback round 2, item 1)', () => {
  let fixture: ComponentFixture<AuthModalComponent>;
  let authModal: AuthModalService;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    (window as any).turnstile = {
      render: () => 'widget-1',
      remove: () => {},
      reset: () => {},
    };
    TestBed.configureTestingModule({
      imports: [AuthModalComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting(), provideRouter([])],
    });
    authModal = TestBed.inject(AuthModalService);
    fixture = TestBed.createComponent(AuthModalComponent);
    authModal.openLogin();
    fixture.componentInstance.switchToRegister();
    fixture.componentInstance.loginName.set('Sofía García');
    fixture.componentInstance.loginEmail.set('sofia@test.com');
    fixture.componentInstance.loginPassword.set('secret123');
    fixture.componentInstance.loginConfirmPassword.set('secret123');
    fixture.componentInstance.captchaToken.set('captcha-token');
    fixture.detectChanges();
  });

  afterEach(() => {
    delete (window as any).turnstile;
  });

  function sendOtpBtn(): HTMLButtonElement {
    return fixture.nativeElement.querySelector('.modal-foot .btn-primary') as HTMLButtonElement;
  }

  function termsCheckbox(): HTMLInputElement {
    return fixture.nativeElement.querySelector('input[type="checkbox"]') as HTMLInputElement;
  }

  it('renders an unchecked "accept Terms of Service" checkbox on the register form step', () => {
    expect(termsCheckbox()).toBeTruthy();
    expect(termsCheckbox().checked).toBe(false);
  });

  it('keeps "Enviar código →" disabled even with every other field valid until the checkbox is checked', () => {
    expect(sendOtpBtn().disabled).toBe(true);

    termsCheckbox().click();
    fixture.detectChanges();

    expect(sendOtpBtn().disabled).toBe(false);
  });

  it('re-disables the button if the checkbox is unchecked again', () => {
    termsCheckbox().click();
    fixture.detectChanges();
    expect(sendOtpBtn().disabled).toBe(false);

    termsCheckbox().click();
    fixture.detectChanges();
    expect(sendOtpBtn().disabled).toBe(true);
  });
});

describe('AuthModalComponent — F79 sign-up intent', () => {
  it('Cancelar drops a stored sign-up intent so a later login never acts on it', () => {
    sessionStorage.clear();
    (window as any).turnstile = { render: () => 'widget-1', remove: () => {}, reset: () => {} };
    TestBed.configureTestingModule({
      imports: [AuthModalComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting(), provideRouter([])],
    });
    sessionStorage.setItem('tb_signup_intent', JSON.stringify({ kind: 'shared', shareId: 's1' }));
    const authModal = TestBed.inject(AuthModalService);
    const fixture = TestBed.createComponent(AuthModalComponent);
    authModal.openLogin();
    fixture.detectChanges();
    fixture.componentInstance.cancel();
    expect(authModal.isOpen()).toBe(false);
    expect(sessionStorage.getItem('tb_signup_intent')).toBeNull();
  });
});

describe('AuthModalComponent — register link', () => {
  it('shows a star right before "Regístrate gratis", inside the clickable element', () => {
    (window as any).turnstile = { render: () => 'widget-1', remove: () => {}, reset: () => {} };
    TestBed.configureTestingModule({
      imports: [AuthModalComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting(), provideRouter([])],
    });
    TestBed.inject(AuthModalService).openLogin();
    const fixture = TestBed.createComponent(AuthModalComponent);
    fixture.detectChanges();
    const link = fixture.nativeElement.querySelector('.auth-toggle > span') as HTMLElement;
    expect(link.textContent!.trim()).toBe('¿Sin cuenta? ⭐ Regístrate gratis');
    expect(link.querySelector('span')!.textContent).toBe('⭐ Regístrate gratis');
  });
});

describe('AuthModalComponent — F79 shared-plan clone popup', () => {
  it('renders a non-dismissable dialog with the copy while FirstPlanService.cloningShared is true', () => {
    (window as any).turnstile = { render: () => 'widget-1', remove: () => {}, reset: () => {} };
    TestBed.configureTestingModule({
      imports: [AuthModalComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting(), provideRouter([])],
    });
    const firstPlan = TestBed.inject(FirstPlanService);
    const fixture = TestBed.createComponent(AuthModalComponent);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.fp-cloning')).toBeNull();
    firstPlan.cloningShared.set(true);
    fixture.detectChanges();
    const dialog = fixture.nativeElement.querySelector('.fp-cloning') as HTMLElement;
    expect(dialog.getAttribute('role')).toBe('dialog');
    expect(dialog.textContent).toContain('Estamos copiando este plan para ti');
    expect(dialog.querySelector('button')).toBeNull();
    firstPlan.cloningShared.set(false);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.fp-cloning')).toBeNull();
  });
});

describe('AuthModalComponent — "te invitó" line (F81)', () => {
  let fixture: ComponentFixture<AuthModalComponent>;
  let getInviter: jest.SpyInstance;

  function open(inviter: unknown, pending = true): HTMLElement {
    localStorage.clear();
    if (pending) localStorage.setItem('tb_referral', JSON.stringify({ code: 'ana7k2xq', channel: 'link', at: Date.now() }));
    (window as any).turnstile = { render: () => 'w', remove: () => {}, reset: () => {} };
    TestBed.configureTestingModule({
      imports: [AuthModalComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting(), provideRouter([])],
    });
    getInviter = jest.spyOn(TestBed.inject(ApiService), 'getInviter').mockReturnValue(
      inviter instanceof Error ? throwError(() => inviter) : of(inviter as Inviter));
    fixture = TestBed.createComponent(AuthModalComponent);
    TestBed.inject(AuthModalService).openLogin();
    fixture.detectChanges();
    fixture.componentInstance.switchToRegister();
    fixture.detectChanges();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }
  afterEach(() => { delete (window as any).turnstile; localStorage.clear(); });

  it('shows "@ana te invitó a Tripilove" with the username', () => {
    const el = open({ username: 'ana', firstName: 'Ana' });
    expect(getInviter).toHaveBeenCalledWith('ana7k2xq');
    expect(el.querySelector('.ref-av')?.textContent).toBe('A');
    expect(el.querySelector('.ref-invited-by > div:last-child')?.textContent?.trim()).toBe('@ana te invitó a Tripilove');
  });

  it('falls back to the first name when the inviter has no username', () => {
    const el = open({ username: null, firstName: 'Ana' });
    expect(el.querySelector('.ref-invited-by')?.textContent).toContain('Ana te invitó a Tripilove');
    expect(el.querySelector('.ref-invited-by')?.textContent).not.toContain('@');
  });

  it('shows no line when the lookup fails', () => {
    const el = open(new Error('404'));
    expect(el.querySelector('.ref-invited-by')).toBeNull();
  });

  it('does not look anything up without a pending referral', () => {
    const el = open({ username: 'ana', firstName: 'Ana' }, false);
    expect(getInviter).not.toHaveBeenCalled();
    expect(el.querySelector('.ref-invited-by')).toBeNull();
  });

  it('is not shown in login mode', () => {
    const el = open({ username: 'ana', firstName: 'Ana' });
    fixture.componentInstance.switchToLogin();
    fixture.detectChanges();
    expect(el.querySelector('.ref-invited-by')).toBeNull();
  });

  it('opens on the register form when opened with openRegister', () => {
    localStorage.clear();
    localStorage.setItem('tb_referral', JSON.stringify({ code: 'ana7k2xq', channel: 'link', at: Date.now() }));
    (window as any).turnstile = { render: () => 'w', remove: () => {}, reset: () => {} };
    TestBed.configureTestingModule({
      imports: [AuthModalComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting(), provideRouter([])],
    });
    getInviter = jest.spyOn(TestBed.inject(ApiService), 'getInviter').mockReturnValue(of({ username: 'ana', firstName: 'Ana' } as Inviter));
    fixture = TestBed.createComponent(AuthModalComponent);
    TestBed.inject(AuthModalService).openRegister();
    fixture.detectChanges();
    fixture.detectChanges();
    expect(fixture.componentInstance.loginMode()).toBe('register');
    expect(getInviter).toHaveBeenCalledWith('ana7k2xq');
  });
});

describe('AuthModalComponent — Turnstile tokens are single-use (F88)', () => {
  let fixture: ComponentFixture<AuthModalComponent>;
  let auth: AuthService;
  let render: jest.Mock;
  let remove: jest.Mock;
  const el = () => fixture.nativeElement as HTMLElement;
  const tick = () => new Promise(resolve => setTimeout(resolve, 10));
  const errText = () => el().querySelector('.modal-foot')!.textContent ?? '';

  beforeEach(async () => {
    localStorage.clear();
    render = jest.fn(() => 'w');
    remove = jest.fn();
    (window as any).turnstile = { render, remove, reset: () => {} };
    TestBed.configureTestingModule({
      imports: [AuthModalComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting(), provideRouter([])],
    });
    auth = TestBed.inject(AuthService);
    fixture = TestBed.createComponent(AuthModalComponent);
    TestBed.inject(AuthModalService).openLogin();
    fixture.detectChanges();
    await tick();
    const c = fixture.componentInstance;
    c.loginEmail.set('a@b.cl');
    c.loginPassword.set('secret123');
    c.captchaToken.set('tok-1');
  });
  afterEach(() => { delete (window as any).turnstile; });

  it.each([
    ['success', () => of({ token: 't', user: { name: 'A', email: 'a@b.cl' } } as any)],
    ['error', () => throwError(() => ({ code: 'WRONG_PASSWORD' }))],
  ])('login passes the token, then clears and re-renders the widget (%s)', async (_, result) => {
    const login = jest.spyOn(auth, 'login').mockReturnValue(result());
    render.mockClear();
    fixture.componentInstance.doAuth();
    expect(login).toHaveBeenCalledWith('a@b.cl', 'secret123', 'tok-1');
    expect(fixture.componentInstance.captchaToken()).toBe('');
    expect(remove).toHaveBeenCalledWith('w');
  });

  it('a failed login retries with a fresh token, not the used one', async () => {
    const login = jest.spyOn(auth, 'login').mockReturnValue(throwError(() => ({ code: 'WRONG_PASSWORD' })));
    fixture.componentInstance.doAuth();
    await tick();
    fixture.componentInstance.captchaToken.set('tok-2');   // widget callback after re-render
    fixture.componentInstance.doAuth();
    expect(login.mock.calls.map(c => c[2])).toEqual(['tok-1', 'tok-2']);
  });

  it('request-otp passes the token and clears it; the code step keeps a widget and resend needs a new token', async () => {
    const c = fixture.componentInstance;
    c.switchToRegister();
    c.loginName.set('Ana');
    c.captchaToken.set('tok-1');
    const req = jest.spyOn(auth, 'requestOtp').mockReturnValue(of(undefined));
    c.sendOtp();
    expect(req).toHaveBeenLastCalledWith('a@b.cl', 'tok-1');
    expect(c.captchaToken()).toBe('');
    fixture.detectChanges();
    await tick();
    fixture.detectChanges();
    expect(c.otpStep()).toBe(true);
    expect(el().querySelector('#tb-turnstile')).not.toBeNull();
    const resend = el().querySelector('[data-testid="otp-resend"]') as HTMLButtonElement;
    expect(resend.disabled).toBe(true);
    resend.click();
    expect(req).toHaveBeenCalledTimes(1);

    c.captchaToken.set('tok-2');
    fixture.detectChanges();
    expect(resend.disabled).toBe(false);
    resend.click();
    expect(req).toHaveBeenLastCalledWith('a@b.cl', 'tok-2');
    expect(c.captchaToken()).toBe('');
  });

  it.each([
    ['CAPTCHA_UNAVAILABLE', 'No pudimos verificar la seguridad. Inténtalo en unos minutos.'],
    ['CAPTCHA_FAILED', 'La verificación de seguridad falló. Inténtalo de nuevo.'],
    ['CAPTCHA_REQUIRED', 'La verificación de seguridad falló. Inténtalo de nuevo.'],
  ])('%s shows its own message on login and on request-otp', (code, text) => {
    const c = fixture.componentInstance;
    jest.spyOn(auth, 'login').mockReturnValue(throwError(() => ({ code })));
    c.doAuth();
    fixture.detectChanges();
    expect(errText()).toContain(text);
    expect(auth.currentUser()).toBeNull();

    c.switchToRegister();
    c.captchaToken.set('tok-3');
    jest.spyOn(auth, 'requestOtp').mockReturnValue(throwError(() => ({ code })));
    c.sendOtp();
    fixture.detectChanges();
    expect(errText()).toContain(text);
  });
});

describe('AuthModalComponent — Turnstile loads on demand (F87)', () => {
  const scripts = () => document.querySelectorAll('script[src*="turnstile"]');
  const tick = () => new Promise(resolve => setTimeout(resolve, 10));

  beforeEach(() => {
    delete (window as any).turnstile;
    TestBed.configureTestingModule({
      imports: [AuthModalComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting(), provideRouter([])],
    });
  });
  afterEach(() => {
    scripts().forEach(s => s.remove());
    delete (window as any).turnstile;
  });

  it('index.html no longer loads Turnstile on every page', () => {
    const { readFileSync } = require('fs') as typeof import('fs');
    expect(readFileSync('src/index.html', 'utf8')).not.toMatch(/turnstile/i);
  });

  it('appends the script once, however often it is called', async () => {
    const a = loadTurnstileScript();
    const b = loadTurnstileScript();
    expect(scripts()).toHaveLength(1);
    expect((scripts()[0] as HTMLScriptElement).src).toBe('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit');
    scripts()[0].dispatchEvent(new Event('load'));
    await expect(Promise.all([a, b])).resolves.toBeDefined();
  });

  it('opening the modal loads the script, and the widget renders once after load even if reopened meanwhile', async () => {
    const authModal = TestBed.inject(AuthModalService);
    const fixture = TestBed.createComponent(AuthModalComponent);
    fixture.detectChanges();
    expect(scripts()).toHaveLength(0);

    authModal.openLogin(); fixture.detectChanges();
    expect(scripts()).toHaveLength(1);
    authModal.close(); fixture.detectChanges();
    authModal.openLogin(); fixture.detectChanges();
    expect(scripts()).toHaveLength(1);

    const render = jest.fn((_el: HTMLElement) => 'widget-1');
    (window as any).turnstile = { render, remove: () => {}, reset: () => {} };
    scripts()[0].dispatchEvent(new Event('load'));
    await tick();
    fixture.detectChanges();
    // Earlier tests' destroyed instances may still retry into their own detached DOM; count this modal only.
    expect(render.mock.calls.filter(([el]) => fixture.nativeElement.contains(el))).toHaveLength(1);
  });

  it('shows an inline error when the script fails to load, keeps submit disabled, and retries on reopen', async () => {
    const authModal = TestBed.inject(AuthModalService);
    const fixture = TestBed.createComponent(AuthModalComponent);
    fixture.detectChanges();
    authModal.openLogin(); fixture.detectChanges();
    scripts()[0].dispatchEvent(new Event('error'));
    await tick();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.auth-turnstile-error')?.textContent).toContain('No pudimos cargar la verificación');
    const submit = Array.from(el.querySelectorAll('.modal-foot button.btn-primary')) as HTMLButtonElement[];
    expect(submit.length).toBe(1);
    expect(submit[0].disabled).toBe(true);

    authModal.close(); fixture.detectChanges();
    authModal.openLogin(); fixture.detectChanges();
    expect(scripts()).toHaveLength(1);   // the failed tag was dropped; reopening appended a new one
    expect(el.querySelector('.auth-turnstile-error')).toBeNull();
  });
});

describe('AuthModalComponent — returning user (F90)', () => {
  function registerWith(returningUser: boolean | undefined) {
    (window as any).turnstile = { render: () => 'widget-1', remove: () => {}, reset: () => {} };
    TestBed.configureTestingModule({
      imports: [AuthModalComponent],
      providers: [provideHttpClient(withXhr()), provideHttpClientTesting(), provideRouter([])],
    });
    const auth = TestBed.inject(AuthService);
    jest.spyOn(auth, 'register').mockReturnValue(of({ token: 't', user: { name: 'Ana', email: 'a@b.c' } as any, returningUser }));
    const afterLogin = jest.spyOn(TestBed.inject(FirstPlanService), 'afterLogin').mockImplementation(() => {});
    const fixture = TestBed.createComponent(AuthModalComponent);
    TestBed.inject(AuthModalService).openRegister();
    fixture.componentInstance.loginMode.set('register');
    fixture.componentInstance.otpStep.set(true);
    fixture.componentInstance.doAuth();
    delete (window as any).turnstile;
    return { c: fixture.componentInstance, afterLogin };
  }

  it('a returning user skips the "cuenta creada" dialog (the welcome-back modal replaces it) and runs afterLogin at once', () => {
    const { c, afterLogin } = registerWith(true);
    expect(c.registerSuccessOpen()).toBe(false);
    expect(afterLogin).toHaveBeenCalled();
  });

  it('a new user still gets the "cuenta creada" dialog; afterLogin waits for it', () => {
    const { c, afterLogin } = registerWith(undefined);
    expect(c.registerSuccessOpen()).toBe(true);
    expect(afterLogin).not.toHaveBeenCalled();
  });
});
