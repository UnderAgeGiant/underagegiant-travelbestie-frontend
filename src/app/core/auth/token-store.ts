import { Injectable, inject } from '@angular/core';
import { PlatformService } from '../platform/platform.service';

const KEY = 'tb_refresh_token';

/**
 * The app's 30-day refresh token, in the Keychain / Android Keystore (F28). On the web it's a no-op:
 * the token lives in an HttpOnly cookie script can't read.
 */
@Injectable({ providedIn: 'root' })
export class TokenStore {
  private readonly native = inject(PlatformService).isNative;

  /** null when there is none or the keystore can't be read. */
  async get(): Promise<string | null> {
    if (!this.native) return null;
    try {
      const { SecureStorage } = await this.plugin();
      const token = await SecureStorage.get(KEY);
      return typeof token === 'string' ? token : null;
    } catch { return null; }
  }

  async set(token: string): Promise<void> {
    if (!this.native) return;
    const { SecureStorage, KeychainAccess } = await this.plugin();
    // This device only: a phone restored from a backup logs in again instead of sharing the token.
    await SecureStorage.set(KEY, token, false, false, KeychainAccess.whenUnlockedThisDeviceOnly);
  }

  async clear(): Promise<void> {
    if (!this.native) return;
    const { SecureStorage } = await this.plugin();
    await SecureStorage.remove(KEY);
  }

  // Lazy: the web bundle never loads it.
  private plugin() { return import('@aparajita/capacitor-secure-storage'); }
}
