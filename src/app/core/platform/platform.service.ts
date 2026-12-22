import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';

export type AppPlatform = 'web' | 'android' | 'ios';

/** Where the app runs. Native-only code goes behind `isNative`. */
@Injectable({ providedIn: 'root' })
export class PlatformService {
  readonly platform = Capacitor.getPlatform() as AppPlatform;
  readonly isNative = this.platform !== 'web';
}
