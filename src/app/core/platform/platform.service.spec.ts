import { TestBed } from '@angular/core/testing';
import { Capacitor } from '@capacitor/core';
import { PlatformService } from './platform.service';

describe('PlatformService', () => {
  afterEach(() => jest.restoreAllMocks());

  function on(platform: string): PlatformService {
    jest.spyOn(Capacitor, 'getPlatform').mockReturnValue(platform);
    return TestBed.inject(PlatformService);
  }

  it.each(['android', 'ios'] as const)('is native on %s', (platform) => {
    const svc = on(platform);
    expect(svc.isNative).toBe(true);
    expect(svc.platform).toBe(platform);
  });

  it('is not native in a browser', () => {
    const svc = on('web');
    expect(svc.isNative).toBe(false);
    expect(svc.platform).toBe('web');
  });
});
