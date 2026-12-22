import { Injectable, NgZone, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, Subject, firstValueFrom } from 'rxjs';
import { ApiService } from '../api/api.service';
import { PlatformService } from '../platform/platform.service';
import { openAppPath } from '../routing/open-app-path.util';
import { environment } from '../../../environments/environment';

const TOKEN_KEY = 'tb_push_token';
/** App: the permission prompt was shown on this device (it's shown once, right after the first login). */
const ASKED_KEY = 'tb_push_asked';
/** The user switched push off on this device; unlike a logout, the next login must not turn it back on. */
const OFF_KEY = 'tb_push_off';
const SW_URL = '/firebase-messaging-sw.js';

/**
 * F28 push. Web: the Firebase SDK is only used to get the FCM token and is imported lazily, so it never
 * lands in the initial bundle; the service worker (public/firebase-messaging-sw.js) shows every push and
 * posts `{ type: 'tb-push' }` to open tabs, which is what `received$` emits on. App:
 * `@capacitor-firebase/messaging`, which returns an FCM token on both Android and iOS.
 */
@Injectable({ providedIn: 'root' })
export class PushService {
  private readonly api = inject(ApiService);
  private readonly zone = inject(NgZone);
  private readonly router = inject(Router);
  private readonly platform = inject(PlatformService);
  private readonly _received = new Subject<void>();
  private readonly _enabled = signal(!!localStorage.getItem(TOKEN_KEY));

  readonly supported = signal(
    this.platform.isNative || (
      !!environment.firebase.apiKey && !!environment.firebaseVapidKey &&
      typeof Notification !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window),
  ).asReadonly();
  /** A token is registered for this device. */
  readonly enabled = this._enabled.asReadonly();
  readonly received$: Observable<void> = this._received.asObservable();

  constructor() {
    if (this.platform.isNative) { void this.listenNative(); return; }
    if (!this.supported()) return;
    navigator.serviceWorker.addEventListener('message', (e: MessageEvent) => {
      if (e.data?.type === 'tb-push') this._received.next();
    });
  }

  /**
   * May show the permission prompt. Web: call from a user tap only. App: a tap, or once after login (`resync`).
   * 'default' = the prompt was dismissed.
   */
  async enable(): Promise<NotificationPermission | 'unsupported'> {
    if (!this.supported()) return 'unsupported';
    localStorage.removeItem(OFF_KEY);
    const permission = await this.requestPermission();
    if (permission !== 'granted') return permission;
    await this.register();
    return 'granted';
  }

  /**
   * At login: moves this device's token to the current user and picks up a rotated FCM token. The web never
   * prompts here; the app asks once per device, and re-registers after a logout unless the user switched push off.
   */
  async resync(): Promise<void> {
    if (!this.supported()) return;
    if (this.platform.isNative) { await this.resyncNative().catch(() => undefined); return; }
    if (!this._enabled()) return;
    if (Notification.permission !== 'granted') { this.forget(); return; }
    await this.register().catch(() => undefined);
  }

  /** The bell switch, off. */
  turnOff(): Promise<void> {
    localStorage.setItem(OFF_KEY, '1');
    return this.disable();
  }

  /**
   * The DELETE is issued synchronously, so `AuthService.logout()` can clear the JWT right after calling this.
   * The token is forgotten only once the DELETE succeeds: if it fails, the next login's `resync()` moves it.
   */
  disable(): Promise<void> {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token) { this.forget(); return Promise.resolve(); }
    return firstValueFrom(this.api.removePushDevice(token)).then(() => this.forget(), () => undefined);
  }

  private async register(): Promise<void> {
    const token = await (this.platform.isNative ? this.nativeToken() : this.webToken());
    await firstValueFrom(this.api.registerPushDevice(token, this.platform.platform));
    localStorage.setItem(TOKEN_KEY, token);
    this._enabled.set(true);
  }

  private async webToken(): Promise<string> {
    const [{ getApps, initializeApp }, { getMessaging, getToken }] =
      await Promise.all([import('firebase/app'), import('firebase/messaging')]);
    const app = getApps()[0] ?? initializeApp(environment.firebase);
    const serviceWorkerRegistration = await navigator.serviceWorker.register(SW_URL);
    return getToken(getMessaging(app), { vapidKey: environment.firebaseVapidKey, serviceWorkerRegistration });
  }

  private forget(): void {
    localStorage.removeItem(TOKEN_KEY);
    this._enabled.set(false);
  }

  // ── App ──────────────────────────────────────────────────────────────────

  private async listenNative(): Promise<void> {
    const { FirebaseMessaging } = await import('@capacitor-firebase/messaging');
    // Plugin callbacks arrive outside Angular's zone: without run() the page wouldn't update.
    await FirebaseMessaging.addListener('notificationReceived', () => this.zone.run(() => this._received.next()));
    await FirebaseMessaging.addListener('notificationActionPerformed', ({ notification }) =>
      this.zone.run(() => openAppPath(this.router, (notification.data as { url?: unknown } | undefined)?.url)));
  }

  private async resyncNative(): Promise<void> {
    if (localStorage.getItem(OFF_KEY)) return;
    const { FirebaseMessaging } = await import('@capacitor-firebase/messaging');
    if ((await FirebaseMessaging.checkPermissions()).receive === 'granted') { await this.register(); return; }
    this.forget();
    if (localStorage.getItem(ASKED_KEY)) return;
    await this.enable();
  }

  private async requestPermission(): Promise<NotificationPermission> {
    if (!this.platform.isNative) return Notification.requestPermission();
    localStorage.setItem(ASKED_KEY, '1');
    const { FirebaseMessaging } = await import('@capacitor-firebase/messaging');
    const { receive } = await FirebaseMessaging.requestPermissions();
    return receive === 'granted' || receive === 'denied' ? receive : 'default';
  }

  private async nativeToken(): Promise<string> {
    const { FirebaseMessaging } = await import('@capacitor-firebase/messaging');
    return (await FirebaseMessaging.getToken()).token;
  }
}
