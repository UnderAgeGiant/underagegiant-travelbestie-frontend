import { Injectable, Injector, signal, computed, inject } from '@angular/core';
import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { Observable, of, throwError, from } from 'rxjs';
import { tap, switchMap, catchError, map, finalize, shareReplay } from 'rxjs/operators';
import { environment } from '../../../environments/environment';
import { AnonymousIdService } from '../anonymous-id/anonymous-id.service';
import { markGiftSession } from '../first-plan/first-plan-session';
import { clearPendingReferral, readPendingReferral } from '../referral/pending-referral';
import type { Place } from '../models/trip.model';
import { PushService } from '../push/push.service';
import { PlatformService } from '../platform/platform.service';
import { TokenStore } from './token-store';

export interface AuthUser {
  name: string;
  email: string;
  countryOfResidence?: string | null;
  /** Home city (Feature 74). null = cleared; undefined = not sent by the backend yet. */
  homePlace?: Place | null;
  username?: string | null;
  /** F79 free first plan. undefined = backend predates F79 → treated as false (no first-run mode). */
  firstPlanAvailable?: boolean;
}

const SESSION_KEY = 'tb_session_user';

/** `refreshToken` is in the body only for app requests (`X-Client: app`, contract §1.2/1.3/1.6). */
interface SessionResponse { token: string; user: AuthUser; refreshToken?: string }

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly anonymousId = inject(AnonymousIdService);
  private readonly injector = inject(Injector);
  private readonly tokenStore = inject(TokenStore);
  /** The app has no refresh cookie: it keeps a 30-day token in TokenStore and sends it in the body. */
  private readonly native = inject(PlatformService).isNative;

  // Access token lives in memory only — XSS cannot steal it.
  private _token = signal<string | null>(null);
  private _user  = signal<AuthUser | null>(null);

  readonly token       = this._token.asReadonly();
  readonly currentUser = this._user.asReadonly();
  readonly isLoggedIn  = computed(() => this._token() !== null);
  /** Display state only — the backend decides every waiver and refreshes this on the next auth response. */
  readonly firstPlanAvailable = computed(() => this._user()?.firstPlanAvailable === true);
  /** F90: the register response said this email belonged to a deleted account (no welcome Token). */
  readonly returningUserWelcome = signal(false);

  private _proactiveTimer: ReturnType<typeof setTimeout> | null = null;
  private _refreshInFlight: Observable<boolean> | null = null;

  constructor() {
    // Purge legacy sessionStorage keys from the old implementation.
    sessionStorage.removeItem('tb_token');
    sessionStorage.removeItem('tb_session_user');
    localStorage.removeItem('tb_token');

    // Restore user display info from localStorage (not sensitive).
    const raw = localStorage.getItem(SESSION_KEY);
    if (raw) {
      try { this._user.set(JSON.parse(raw)); } catch { /* ignore */ }
    }

    // Silent refresh: the refresh token now lives in an HttpOnly cookie we cannot read.
    // Use the non-sensitive session marker to decide whether a session may exist, then
    // let the backend confirm via the cookie. A 401 simply leaves us logged out.
    //
    // Deferred via queueMicrotask: subscribing synchronously here would dispatch the
    // HTTP call (and re-enter authInterceptor's inject(AuthService)) while this very
    // constructor is still on the call stack — Angular's DI throws NG0200 (circular
    // dependency) because the singleton isn't finished constructing yet. Deferring past
    // the current tick lets construction finish first, so the interceptor's inject()
    // resolves against the now-fully-registered instance.
    // In the app the stored token decides, not the marker (refreshAccessToken() stops when there is none).
    if (this.native || localStorage.getItem(SESSION_KEY)) {
      queueMicrotask(() => this.refreshAccessToken().subscribe());
    }
    if (this.native) {
      // An offline launch keeps the session but has no JWT: get one when the phone is back online or the app is reopened.
      const recover = () => { if (!document.hidden && this.sessionMayExist()) this.refreshAccessToken().subscribe(); };
      window.addEventListener('online', recover);
      document.addEventListener('visibilitychange', recover);
    }
  }

  /** `turnstileToken` rides next to the ciphertext, not inside it: RSA-4096 OAEP holds ≤ 446 bytes (contract §1.3). */
  login(email: string, password: string, turnstileToken: string): Observable<{ token: string; user: AuthUser }> {
    if (environment.useMocks) {
      return of(this.mockSession(email.split('@')[0], email));
    }
    return from(this.encryptPayload({ email, password })).pipe(
      switchMap(body => this.http.post<SessionResponse>(
        `${environment.apiUrl}/auth/login`, { ...body, turnstileToken },
        { withCredentials: !this.native, headers: this.anonymousIdHeaders() },
      )),
      switchMap(res => this.keepRefreshToken(res)),
      tap(res => this.setTokens(res.token, res.user)),
      catchError((err: unknown) => {
        const code = err instanceof HttpErrorResponse ? (err.error?.code ?? 'UNKNOWN') : 'UNKNOWN';
        return throwError(() => Object.assign(new Error(code), { code }));
      }),
    );
  }

  register(name: string, email: string, password: string, otp: string): Observable<{ token: string; user: AuthUser; returningUser?: boolean }> {
    if (environment.useMocks) {
      clearPendingReferral();
      return of(this.mockSession(name, email));
    }
    // F81: the referral travels next to the ciphertext, not inside it (contract §1.2).
    const ref = readPendingReferral();
    const referral = ref ? { referralCode: ref.code, referralChannel: ref.channel } : {};
    return from(this.encryptPayload({ name, email, password, otp })).pipe(
      switchMap(body => this.http.post<SessionResponse & { returningUser?: boolean }>(
        `${environment.apiUrl}/auth/register`, { ...body, ...referral },
        { withCredentials: !this.native, headers: this.anonymousIdHeaders() },
      )),
      switchMap(res => this.keepRefreshToken(res)),
      tap(res => {
        this.setTokens(res.token, res.user);
        clearPendingReferral();
        if (res.returningUser === true) this.returningUserWelcome.set(true);
      }),
      catchError((err: unknown) => {
        const code = this.classifyHttpStatus(err);
        return throwError(() => Object.assign(new Error(code), { code }));
      }),
    );
  }

  requestOtp(email: string, turnstileToken: string): Observable<void> {
    if (environment.useMocks) return of(undefined);
    return this.http.post<void>(`${environment.apiUrl}/auth/request-otp`, { email, turnstileToken }).pipe(
      catchError((err: unknown) => throwError(() => Object.assign(new Error(this.classifyHttpStatus(err)), { code: this.classifyHttpStatus(err) }))),
    );
  }

  requestProfileOtp(newEmail: string): Observable<void> {
    if (environment.useMocks) return of(undefined);
    return this.http.post<void>(`${environment.apiUrl}/auth/request-profile-otp`, { newEmail }).pipe(
      catchError((err: unknown) => throwError(() => Object.assign(new Error(this.classifyHttpStatus(err)), { code: this.classifyHttpStatus(err) }))),
    );
  }

  updateProfile(fields: {
    name?: string; newEmail?: string; otp?: string;
    currentPassword?: string; newPassword?: string; countryOfResidence?: string | null; homePlace?: Place | null; username?: string;
  }): Observable<{ user: AuthUser }> {
    if (environment.useMocks) {
      const current = this._user();
      if (!current) return throwError(() => Object.assign(new Error('UNAUTHORIZED'), { code: 'UNAUTHORIZED' }));
      const updated: AuthUser = {
        ...current,
        name:               fields.name ?? current.name,
        email:              fields.newEmail ?? current.email,
        countryOfResidence: fields.countryOfResidence !== undefined ? fields.countryOfResidence : (current.countryOfResidence ?? null),
        homePlace:          fields.homePlace !== undefined ? fields.homePlace : (current.homePlace ?? null),
        username:           fields.username ?? current.username ?? null,
      };
      localStorage.setItem(SESSION_KEY, JSON.stringify(updated));
      this._user.set(updated);
      return of({ user: updated });
    }
    return from(this.encryptPayload(fields)).pipe(
      switchMap(body => this.http.put<{ user: AuthUser }>(`${environment.apiUrl}/auth/profile`, body)),
      tap(res => { localStorage.setItem(SESSION_KEY, JSON.stringify(res.user)); this._user.set(res.user); }),
      catchError((err: unknown) => throwError(() => Object.assign(new Error(this.classifyHttpStatus(err)), { code: this.classifyHttpStatus(err) }))),
    );
  }

  dismissReturningUserWelcome(): void {
    this.returningUserWelcome.set(false);
  }

  /** F90 §1.10. Errors carry the backend's user-facing Spanish copy as `message`. */
  requestDeleteOtp(currentPassword: string): Observable<{ message: string }> {
    if (environment.useMocks) return of({ message: 'Te enviamos un código a tu correo para confirmar la eliminación.' });
    return from(this.encryptPayload({ currentPassword })).pipe(
      switchMap(body => this.http.post<{ message: string }>(`${environment.apiUrl}/auth/request-delete-otp`, body)),
      catchError((err: unknown) => throwError(() => this.serverError(err))),
    );
  }

  /** F90 §1.11. On 204 the session is gone server-side; clear it here (callers run the rest of the logout cleanup). */
  deleteAccount(currentPassword: string, otp: string): Observable<void> {
    if (environment.useMocks) {
      if (otp !== '123456') return throwError(() => this.serverError(null, 'Código incorrecto. Se ha enviado un nuevo código a tu correo.'));
      this.clearTokens();
      return of(undefined);
    }
    return from(this.encryptPayload({ currentPassword, otp })).pipe(
      switchMap(body => this.withStoredToken(body)),
      switchMap(body => this.http.post<void>(`${environment.apiUrl}/auth/delete-account`, body, { withCredentials: !this.native })),
      map(() => { this.clearTokens(); this.forgetStoredToken(); }),
      catchError((err: unknown) => throwError(() => this.serverError(err))),
    );
  }

  requestPasswordReset(email: string): Observable<void> {
    if (environment.useMocks) return of(undefined);
    return this.http.post<void>(`${environment.apiUrl}/auth/request-password-reset`, { email }).pipe(
      catchError((err: unknown) => throwError(() => Object.assign(new Error(this.classifyHttpStatus(err)), { code: this.classifyHttpStatus(err) }))),
    );
  }

  resetPassword(email: string, otp: string, newPassword: string): Observable<void> {
    if (environment.useMocks) {
      return of(undefined);
    }
    return from(this.encryptPayload({ email, otp, newPassword })).pipe(
      switchMap(body => this.http.post<void>(`${environment.apiUrl}/auth/reset-password`, body)),
      map(() => undefined),
      catchError((err: unknown) => throwError(() => Object.assign(new Error(this.classifyHttpStatus(err)), { code: this.classifyHttpStatus(err) }))),
    );
  }

  /** Silently rotate the refresh token (HttpOnly cookie; TokenStore in the app) and restore the in-memory access token. */
  refreshAccessToken(): Observable<boolean> {
    if (this._refreshInFlight) return this._refreshInFlight;

    if (environment.useMocks) {
      // Mock mode has no cookie — treat a present session marker as "still logged in".
      if (!localStorage.getItem(SESSION_KEY)) { this.clearTokens(); return of(false); }
      this._token.set(`mock_refreshed_${Date.now()}`);
      return of(true);
    }

    this._refreshInFlight = this.withStoredToken({}).pipe(
      switchMap(body => this.native && !body.refreshToken
        ? throwError(() => new Error('NO_STORED_TOKEN'))
        : this.http.post<SessionResponse>(
            `${environment.apiUrl}/auth/refresh`, body, { withCredentials: !this.native, headers: this.anonymousIdHeaders() },
          )),
      switchMap(res => this.keepRefreshToken(res)),
      tap(res => this.setTokens(res.token, res.user)),
      map(() => true),
      catchError((err: unknown) => {
        // In the app only the server's 401 ends a 30-day session; offline or a 5xx keeps it for the next try.
        if (this.native && err instanceof HttpErrorResponse && err.status !== 401) return of(false);
        this.clearTokens();
        if (err instanceof HttpErrorResponse) this.forgetStoredToken();
        return of(false);
      }),
      finalize(() => { this._refreshInFlight = null; }),
      shareReplay(1),
    );
    return this._refreshInFlight;
  }

  /**
   * True when a session marker exists but the in-memory token hasn't been
   * restored yet (e.g. right after a page reload). Callers should wait for
   * refreshAccessToken() before sending authenticated requests.
   */
  sessionMayExist(): boolean {
    return this._token() === null && localStorage.getItem(SESSION_KEY) !== null;
  }

  logout(): void {
    // F28: unregister this device first (its DELETE needs the JWT), so the next user here gets no pushes of ours.
    // Looked up lazily: PushService → ApiService must never be built during AuthService's construction (NG0200).
    void this.injector.get(PushService).disable();
    if (!environment.useMocks && localStorage.getItem(SESSION_KEY)) {
      // The app reads the stored token asynchronously, after clearTokens() below: keep the JWT the route requires.
      const headers: Record<string, string> = this.native && this._token() ? { Authorization: `Bearer ${this._token()}` } : {};
      // Fire-and-forget — the backend revokes the cookie's (app: the body's) token; we don't block the UI.
      this.withStoredToken({}).pipe(
        tap(() => this.forgetStoredToken()),
        switchMap(body => this.http.post(`${environment.apiUrl}/auth/logout`, body, { withCredentials: !this.native, headers })),
      ).subscribe();
    }
    this.clearTokens();
  }

  setTokens(token: string, user: AuthUser): void {
    if (user.firstPlanAvailable) markGiftSession();
    this._token.set(token);
    this._user.set(user);
    localStorage.setItem(SESSION_KEY, JSON.stringify(user));
    this.scheduleProactiveRefresh(token);
  }

  /** Patches the gift flag after a path used it (or a failed first run returned it). */
  setFirstPlanAvailable(value: boolean): void {
    const user = this._user();
    if (!user) return;
    if (value) markGiftSession();
    const updated = { ...user, firstPlanAvailable: value };
    this._user.set(updated);
    try { localStorage.setItem(SESSION_KEY, JSON.stringify(updated)); } catch { /* storage unavailable */ }
  }

  clearTokens(): void {
    this._token.set(null);
    this._user.set(null);
    localStorage.removeItem(SESSION_KEY);
    if (this._proactiveTimer !== null) {
      clearTimeout(this._proactiveTimer);
      this._proactiveTimer = null;
    }
  }

  // ── Private helpers ──────────────────────────────────────────────────────

  /** App: adds the stored refresh token to a request body. Web: the body as is (the cookie carries it). */
  private withStoredToken<T extends object>(body: T): Observable<T & { refreshToken?: string }> {
    if (!this.native) return of(body);
    return from(this.tokenStore.get()).pipe(map(refreshToken => (refreshToken ? { ...body, refreshToken } : body)));
  }

  /** App: waits until the new refresh token is stored. A failed write only costs the next launch's auto-login. */
  private keepRefreshToken<T extends SessionResponse>(res: T): Observable<T> {
    if (!this.native || !res.refreshToken) return of(res);
    return from(this.tokenStore.set(res.refreshToken).catch(() => undefined)).pipe(map(() => res));
  }

  private forgetStoredToken(): void {
    if (this.native) void this.tokenStore.clear().catch(() => undefined);
  }

  /** Schedule a silent refresh 60 s before the JWT's exp claim. */
  private scheduleProactiveRefresh(token: string): void {
    if (this._proactiveTimer !== null) clearTimeout(this._proactiveTimer);
    const exp = this.getTokenExp(token);
    if (!exp) return;
    const msUntilRefresh = (exp * 1000) - Date.now() - 60_000;
    if (msUntilRefresh <= 0) { this.refreshAccessToken().subscribe(); return; }
    this._proactiveTimer = setTimeout(() => this.refreshAccessToken().subscribe(), msUntilRefresh);
  }

  private getTokenExp(token: string): number | null {
    try {
      const payload = JSON.parse(atob(token.split('.')[1]));
      return typeof payload.exp === 'number' ? payload.exp : null;
    } catch { return null; }
  }

  private mockSession(name: string, email: string): { token: string; user: AuthUser } {
    const token = `mock_${Date.now()}`;
    const user: AuthUser = { name, email, countryOfResidence: null, firstPlanAvailable: true };
    this.setTokens(token, user);
    return { token, user };
  }

  // Lets the backend fold a visitor's anonymous "seen" state (highlights, etc.) onto their
  // new/returning account on login/register — see AnonymousIdService and the backend's
  // migrateAnonymousHighlights middleware.
  private anonymousIdHeaders(): HttpHeaders {
    return new HttpHeaders({ 'X-Anonymous-Id': this.anonymousId.get() });
  }

  /** Error whose `message` is the backend's `{ error }` copy when it sent one (F90 shows it inline as-is). */
  private serverError(err: unknown, fallback = $localize`:@@account.delete.genericError:No pudimos completar la solicitud. Inténtalo de nuevo.`): Error & { code: string } {
    const body = err instanceof HttpErrorResponse ? err.error?.error : undefined;
    return Object.assign(new Error(typeof body === 'string' ? body : fallback), { code: this.classifyHttpStatus(err) });
  }

  private classifyHttpStatus(err: unknown): string {
    if (err instanceof HttpErrorResponse) {
      const code: unknown = err.error?.code;
      if (typeof code === 'string' && code.startsWith('CAPTCHA_')) return code;   // F88: shown with its own copy
      if (err.status === 429) return 'RATE_LIMITED';
      if (err.status === 401) return 'UNAUTHORIZED';
      if (err.status === 400) return 'BAD_REQUEST';
      if (err.status === 409) return 'CONFLICT';
    }
    return 'UNKNOWN';
  }

  private async encryptPayload(plaintext: object): Promise<{ encryptedPayload: string }> {
    if (!environment.rsaPublicKey) throw new Error('La clave pública RSA no está configurada. Contacta al administrador.');
    let spkiDer: Uint8Array<ArrayBuffer>;
    try {
      const bin = atob(environment.rsaPublicKey);
      spkiDer = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) spkiDer[i] = bin.charCodeAt(i);
    }
    catch { throw new Error('La clave pública RSA tiene un formato inválido.'); }
    let key: CryptoKey;
    try { key = await crypto.subtle.importKey('spki', spkiDer, { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt']); }
    catch { throw new Error('No se pudo importar la clave pública RSA. Verifica que sea SPKI/base64.'); }
    try {
      const buf = await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, key, new TextEncoder().encode(JSON.stringify(plaintext)));
      return { encryptedPayload: btoa(String.fromCharCode(...new Uint8Array(buf))) };
    } catch { throw new Error('Error al cifrar las credenciales. Intenta de nuevo.'); }
  }

}
