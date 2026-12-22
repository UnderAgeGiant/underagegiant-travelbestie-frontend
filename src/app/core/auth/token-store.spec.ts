import { TestBed } from '@angular/core/testing';
import { Capacitor } from '@capacitor/core';
import { TokenStore } from './token-store';

const vault = new Map<string, string>();
const plugin = {
  get: jest.fn(async (k: string) => vault.get(k) ?? null),
  set: jest.fn(async (k: string, v: string) => { vault.set(k, v); }),
  remove: jest.fn(async (k: string) => vault.delete(k)),
};
jest.mock('@aparajita/capacitor-secure-storage', () => ({
  get SecureStorage() { return plugin; },
  KeychainAccess: { whenUnlockedThisDeviceOnly: 1 },
}));

describe('TokenStore', () => {
  beforeEach(() => { vault.clear(); jest.clearAllMocks(); });
  afterEach(() => jest.restoreAllMocks());

  function on(platform: string): TokenStore {
    jest.spyOn(Capacitor, 'getPlatform').mockReturnValue(platform);
    return TestBed.inject(TokenStore);
  }

  it('native: keeps the token in secure storage until cleared', async () => {
    const store = on('android');
    expect(await store.get()).toBeNull();
    await store.set('r1');
    expect(await store.get()).toBe('r1');
    expect(JSON.stringify({ ...localStorage })).not.toContain('r1');
    await store.clear();
    expect(await store.get()).toBeNull();
  });

  it('native: an unreadable keystore counts as no token', async () => {
    const store = on('ios');
    plugin.get.mockRejectedValueOnce(new Error('osError'));
    expect(await store.get()).toBeNull();
  });

  it('web: a no-op that never touches the plugin', async () => {
    const store = on('web');
    await store.set('r1');
    expect(await store.get()).toBeNull();
    await store.clear();
    expect(plugin.get).not.toHaveBeenCalled();
    expect(plugin.set).not.toHaveBeenCalled();
    expect(plugin.remove).not.toHaveBeenCalled();
  });
});
