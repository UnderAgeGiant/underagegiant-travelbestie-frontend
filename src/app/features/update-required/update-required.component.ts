import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { PlatformService } from '../../core/platform/platform.service';

export const STORE_URLS = {
  android: 'https://play.google.com/store/apps/details?id=com.tripilove.app',
  // Keep APP_MIN_VERSION_IOS at 0.0.0 until this is a real URL.
  ios: '<App Store URL, the owner fills it in after the listing exists>',
};

/** F28: shown when the installed app is older than the backend's minimum. The route's guard blocks every way out. */
@Component({
  selector: 'tb-update-required',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="upd">
      <img src="/Dog-waiting-1.png" alt="" width="174" height="317" />
      <h1 i18n="@@updateRequired.title">Actualiza la app</h1>
      <p i18n="@@updateRequired.body">Esta versión ya no es compatible. Descarga la última para seguir usando Tripilove.</p>
      <button type="button" class="btn-pill btn-primary" (click)="update()" i18n="@@updateRequired.cta">Actualizar</button>
    </main>
  `,
  styles: [`
    .upd { height: 100vh; box-sizing: border-box; overflow-y: auto; display: flex; flex-direction: column; align-items: center; justify-content: safe center;
      gap: 12px; padding: 24px 16px; text-align: center; background: var(--cream); color: var(--t1); }
    .upd h1 { font-family: 'Cormorant Garamond', serif; font-weight: 400; font-size: 32px; line-height: 1.1; letter-spacing: -.5px; margin: 0; }
    .upd p { color: var(--t2); margin: 0; max-width: 340px; font-size: 14px; line-height: 1.5; }
    .upd img { display: block; width: 110px; height: auto; }
    .upd .btn-pill { min-height: 44px; margin-top: 8px; }
  `],
})
export class UpdateRequiredComponent {
  private readonly platform = inject(PlatformService);

  update(): void {
    window.open(STORE_URLS[this.platform.platform === 'ios' ? 'ios' : 'android'], '_blank', 'noopener,noreferrer');
  }
}
