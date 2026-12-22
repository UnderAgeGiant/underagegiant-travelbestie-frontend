import { Component, HostListener, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { NotificationService } from '../../../core/notifications/notification.service';
import { PushService } from '../../../core/push/push.service';
import { AppNotification } from '../../../core/models/notification.model';
import { openAppPath } from '../../../core/routing/open-app-path.util';
import { PlatformService } from '../../../core/platform/platform.service';

/**
 * Nav bell with unread badge + floating notification panel (mirrors the
 * .user-panel dropdown pattern). Rendered by both NavDesktop and NavMobile,
 * only for logged-in users.
 */
@Component({
  selector: 'app-notification-bell',
  standalone: true,
  template: `
    <div class="notif-wrap">
      <button class="notif-bell" data-testid="notif-bell" type="button"
              [class.notif-bell-shake]="notif.shaking()"
              [class.notif-bell-active]="panelOpen()"
              (click)="togglePanel()"
              aria-label="Notificaciones" i18n-aria-label="@@notif.bellAria">
        <svg class="notif-bell-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
             stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/>
          <path d="M13.7 21a2 2 0 0 1-3.4 0"/>
        </svg>
        @if (notif.unreadCount() > 0) {
          <span class="notif-badge" data-testid="notif-badge">{{ notif.unreadCount() > 9 ? '9+' : notif.unreadCount() }}</span>
        }
      </button>

      @if (panelOpen()) {
        <div class="notif-panel">
          <div class="notif-panel-head">
            <div class="up-title" i18n="@@notif.panelTitle">Notificaciones</div>
            <button class="notif-mute-btn" data-testid="notif-mute" type="button" (click)="notif.toggleMute()">
              @if (notif.muted()) {
                <span i18n="@@notif.unmute">Silenciadas — reactivar</span>
              } @else {
                <span i18n="@@notif.mute">Silenciar todas</span>
              }
            </button>
          </div>
          @if (push.supported()) {
            <div class="notif-push-row">
              <button type="button" role="switch" class="ai-flow-switch" data-testid="notif-push-switch"
                      [attr.aria-checked]="push.enabled()" [attr.aria-disabled]="pushLoading() || null"
                      (click)="togglePush()">
                <span class="ai-flow-switch-label" i18n="@@notif.pushSwitch">Recibir avisos en este dispositivo</span>
                <span class="ai-flow-switch-track" aria-hidden="true"><span class="ai-flow-switch-knob"></span></span>
              </button>
              @if (pushDenied()) {
                @if (isNative) {
                  <div class="notif-push-hint" i18n="@@notif.pushDeniedApp">Los avisos están bloqueados. Permítelos en los ajustes de tu teléfono.</div>
                } @else {
                  <div class="notif-push-hint" i18n="@@notif.pushDenied">Tu navegador bloqueó los avisos. Permítelos en la configuración del sitio.</div>
                }
              }
            </div>
          }
          <div class="notif-list">
            @if (notif.notifications().length === 0) {
              <div class="notif-empty" i18n="@@notif.empty">Sin notificaciones aún</div>
            }
            @for (n of notif.notifications(); track n.notificationId) {
              <button class="notif-item" data-testid="notif-item" [class.unread]="!n.read" type="button" (click)="open(n)">
                <div class="notif-item-title">{{ n.title }}</div>
                <div class="notif-item-body">{{ n.body }}</div>
                <div class="notif-item-date">{{ relativeDate(n.createdAt) }}</div>
              </button>
            }
          </div>
        </div>
      }
    </div>
  `,
})
export class NotificationBellComponent {
  readonly notif = inject(NotificationService);
  readonly push = inject(PushService);
  readonly isNative = inject(PlatformService).isNative;
  readonly pushLoading = signal(false);
  readonly pushDenied = signal(false);
  private readonly router = inject(Router);
  readonly panelOpen = signal(false);

  /** A tap is the only place the browser's permission prompt may appear (never on load). */
  async togglePush(): Promise<void> {
    if (this.pushLoading()) return;
    this.pushLoading.set(true);
    try {
      if (this.push.enabled()) await this.push.turnOff();
      else this.pushDenied.set(await this.push.enable() === 'denied');
    } catch { /* token or POST failed: the switch stays off */ }
    this.pushLoading.set(false);
  }

  togglePanel(): void {
    const opening = !this.panelOpen();
    this.panelOpen.set(opening);
    if (opening) this.notif.openPanel();
  }

  open(n: AppNotification): void {
    this.panelOpen.set(false);
    openAppPath(this.router, n.url);
  }

  relativeDate(iso: string): string {
    const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
    if (mins < 1) return $localize`:@@notif.now:ahora`;
    if (mins < 60) return $localize`:@@notif.minsAgo:hace ${mins}:count: min`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return $localize`:@@notif.hoursAgo:hace ${hours}:count: h`;
    return new Date(iso).toLocaleDateString();
  }

  @HostListener('document:keydown.escape')
  closeOnEscape(): void {
    this.panelOpen.set(false);
  }
}
