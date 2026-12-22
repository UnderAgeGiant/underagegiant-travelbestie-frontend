import { DestroyRef, Injectable, NgZone, effect, inject, signal, untracked } from '@angular/core';
import { ApiService } from '../api/api.service';
import { AuthService } from '../auth/auth.service';
import { TrophyCelebrationService } from '../trophies/trophy-celebration.service';
import { AppNotification } from '../models/notification.model';
import { PushService } from '../push/push.service';
import { PlatformService } from '../platform/platform.service';
import { App } from '@capacitor/app';

const SHAKE_MS = 900;   // matches the notif-shake CSS animation duration

@Injectable({ providedIn: 'root' })
export class NotificationService {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly celebration = inject(TrophyCelebrationService);
  private readonly push = inject(PushService);

  private readonly _notifications = signal<AppNotification[]>([]);
  private readonly _unreadCount   = signal(0);
  private readonly _muted         = signal(false);
  private readonly _shaking       = signal(false);

  readonly notifications = this._notifications.asReadonly();
  readonly unreadCount   = this._unreadCount.asReadonly();
  readonly muted         = this._muted.asReadonly();
  readonly shaking       = this._shaking.asReadonly();

  private shakeTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    // F28: no poll. The badge refreshes at login, when the tab becomes visible again, and on a foreground push.
    effect(() => {
      const loggedIn = this.auth.isLoggedIn();
      untracked(() => {
        if (!loggedIn) { this.clear(); return; }
        this.refreshStatus();
        void this.push.resync();
      });
    }, { allowSignalWrites: true });

    const refresh = () => { if (this.auth.isLoggedIn()) this.refreshStatus(); };
    const destroyRef = inject(DestroyRef);
    const sub = this.push.received$.subscribe(refresh);
    destroyRef.onDestroy(() => sub.unsubscribe());

    // The app uses its own resume event instead of visibilitychange, so one return means one call.
    if (inject(PlatformService).isNative) {
      const zone = inject(NgZone);   // plugin callbacks arrive outside the zone
      const handle = App.addListener('resume', () => zone.run(refresh));
      destroyRef.onDestroy(() => void handle.then(h => h.remove()));
      return;
    }
    const onVisibility = () => { if (!document.hidden) refresh(); };
    document.addEventListener('visibilitychange', onVisibility);
    destroyRef.onDestroy(() => document.removeEventListener('visibilitychange', onVisibility));
  }

  /** Unread count + mute flag. Shakes the bell on a count increase. */
  refreshStatus(): void {
    this.api.getNotificationStatus().subscribe({
      next: ({ count, muted }) => {
        this._muted.set(muted);
        if (!muted && count > this._unreadCount()) this.triggerShake();
        this._unreadCount.set(count);
      },
      error: () => { /* non-fatal — the next focus or push retries */ },
    });
  }

  /**
   * Called when the bell panel opens: fetch the list, THEN mark all read.
   * Sequencing keeps the fetched items' read flags as-of-fetch, so new
   * notifications render highlighted for this opening while the badge clears.
   */
  openPanel(): void {
    this.api.getNotifications().subscribe({
      next: ({ notifications }) => {
        this._notifications.set(notifications);
        if (notifications.some(n => n.type === 'trophy' && !n.read)) this.celebration.burst();
        this.markAllRead();
      },
      error: () => { /* non-fatal */ },
    });
  }

  markAllRead(): void {
    if (this._unreadCount() === 0) return;
    this._unreadCount.set(0);
    this.api.markNotificationsRead().subscribe({ error: () => { /* non-fatal */ } });
  }

  toggleMute(): void {
    const next = !this._muted();
    this._muted.set(next);   // optimistic
    this.api.setNotificationsMuted(next).subscribe({
      error: () => this._muted.set(!next),   // roll back
    });
  }

  private triggerShake(): void {
    if (this.shakeTimer) clearTimeout(this.shakeTimer);
    this._shaking.set(true);
    this.shakeTimer = setTimeout(() => this._shaking.set(false), SHAKE_MS);
  }

  private clear(): void {
    this._notifications.set([]);
    this._unreadCount.set(0);
    this._muted.set(false);
    this._shaking.set(false);
  }
}
