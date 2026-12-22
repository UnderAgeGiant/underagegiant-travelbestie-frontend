import { Injectable, NgZone, inject } from '@angular/core';
import { Router } from '@angular/router';
import { App } from '@capacitor/app';
import { PlatformService } from './platform.service';

/** Everything that covers the page. A new overlay with none of these classes must be added here. */
const OVERLAYS = '.modal-backdrop, .trip-map-modal-backdrop, .welcome-karma-modal-backdrop, .nav-m-backdrop, .ks-backdrop, .att-preview-backdrop, '
  + '.lb-overlay, .csc-overlay, .ps-overlay-root, .att-sheet, .tour-scene, .notif-panel, .register-success';
const CLOSE = '[aria-label^="Cerrar"], [aria-label^="Close"], [class*="-close"], [data-back-close]';
/** Longer than one coalesced change-detection pass (a frame). */
const SETTLE_MS = 100;

const zIndex = (el: Element) => Number.parseInt(getComputedStyle(el).zIndex, 10) || 0;

/**
 * F28, Android's back button. An open overlay closes first. Most overlays are signals local to their component, so
 * this closes the top one the way a person does (backdrop, then its close button, then Escape) instead of every
 * overlay registering itself somewhere.
 */
@Injectable({ providedIn: 'root' })
export class BackButtonService {
  private readonly platform = inject(PlatformService);
  private readonly router = inject(Router);
  private readonly zone = inject(NgZone);

  start(): void {
    if (!this.platform.isNative) return;
    void App.addListener('backButton', ({ canGoBack }) => this.zone.run(() => this.back(canGoBack)));
  }

  private back(canGoBack: boolean): void {
    if (this.closeTopOverlay()) return;
    const path = this.router.url.split(/[?#]/)[0];
    if (path === '/' || path === '/update-required' || !canGoBack) void App.exitApp();
    else history.back();
  }

  private closeTopOverlay(): boolean {
    const open = [...document.querySelectorAll<HTMLElement>(OVERLAYS)].filter(el => el.getClientRects().length > 0);
    if (!open.length) return false;
    const top = open.reduce((a, b) => (zIndex(b) >= zIndex(a) ? b : a));
    top.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); // the add-stop modal wants press and release on the backdrop
    top.click();
    setTimeout(() => {
      if (!top.isConnected) return;
      const button = top.querySelector<HTMLElement>(CLOSE);
      if (button) button.click();
      else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    }, SETTLE_MS);
    return true;
  }
}
