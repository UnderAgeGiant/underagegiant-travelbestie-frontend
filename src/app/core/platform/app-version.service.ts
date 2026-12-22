import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { App } from '@capacitor/app';
import { ApiService } from '../api/api.service';
import { PlatformService } from './platform.service';
import { compareVersions } from './version-compare';

/** F28: an app older than the backend's minimum is sent to the update screen. Any failure leaves the app usable. */
@Injectable({ providedIn: 'root' })
export class AppVersionService {
  private readonly platform = inject(PlatformService);
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);

  async check(): Promise<void> {
    if (!this.platform.isNative) return;
    try {
      const { minVersion } = await firstValueFrom(this.api.getMinAppVersion(this.platform.platform));
      const { version } = await App.getInfo();
      if (compareVersions(version, minVersion) >= 0) return;
      const block = () => this.router.navigateByUrl('/update-required', { replaceUrl: true });
      // A link that opened the app can supersede this navigation; the route's guard holds once we are there.
      if (!(await block())) await block();
    } catch { /* offline, or a bad response */ }
  }
}
