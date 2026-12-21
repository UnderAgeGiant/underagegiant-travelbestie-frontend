import { Injectable, inject, signal } from '@angular/core';
import { Observable, Subject, firstValueFrom } from 'rxjs';
import { ApiService } from '../api/api.service';
import { environment } from '../../../environments/environment';

const TOKEN_KEY = 'tb_push_token';
const SW_URL = '/firebase-messaging-sw.js';

/**
 * F28 web push. The Firebase SDK is only used to get the FCM token and is imported lazily, so it
 * never lands in the initial bundle. The service worker (public/firebase-messaging-sw.js) shows every
 * push and posts `{ type: 'tb-push' }` to open tabs, which is what `received$` emits on.
 */
@Injectable({ providedIn: 'root' })
export class PushService {
  private readonly api = inject(ApiService);
  private readonly _received = new Subject<void>();
  private readonly _enabled = signal(!!localStorage.getItem(TOKEN_KEY));

  readonly supported = signal(
    !!environment.firebase.apiKey && !!environment.firebaseVapidKey &&
    typeof Notification !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window,
  ).asReadonly();
  /** A token is registered for this device. */
  readonly enabled = this._enabled.asReadonly();
  readonly received$: Observable<void> = this._received.asObservable();

  constructor() {
    if (!this.supported()) return;
    navigator.serviceWorker.addEventListener('message', (e: MessageEvent) => {
      if (e.data?.type === 'tb-push') this._received.next();
    });
  }

  /** Call from a user tap only: it may show the browser's permission prompt. 'default' = the prompt was dismissed. */
  async enable(): Promise<NotificationPermission | 'unsupported'> {
    if (!this.supported()) return 'unsupported';
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') return permission;
    await this.register();
    return 'granted';
  }

  /** At login: moves this browser's token to the current user and picks up a rotated FCM token. Never prompts. */
  async resync(): Promise<void> {
    if (!this.supported() || !this._enabled()) return;
    if (Notification.permission !== 'granted') { this.forget(); return; }
    await this.register().catch(() => undefined);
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
    const [{ getApps, initializeApp }, { getMessaging, getToken }] =
      await Promise.all([import('firebase/app'), import('firebase/messaging')]);
    const app = getApps()[0] ?? initializeApp(environment.firebase);
    const serviceWorkerRegistration = await navigator.serviceWorker.register(SW_URL);
    const token = await getToken(getMessaging(app), { vapidKey: environment.firebaseVapidKey, serviceWorkerRegistration });
    await firstValueFrom(this.api.registerPushDevice(token, 'web'));
    localStorage.setItem(TOKEN_KEY, token);
    this._enabled.set(true);
  }

  private forget(): void {
    localStorage.removeItem(TOKEN_KEY);
    this._enabled.set(false);
  }
}
