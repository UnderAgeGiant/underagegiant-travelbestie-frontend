import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { Router } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import { AppVersionService } from './app-version.service';

jest.mock('@capacitor/app', () => ({ App: { getInfo: () => Promise.resolve({ version: '1.0.0' }) } }));

describe('AppVersionService', () => {
  let http: HttpTestingController;
  const navigateByUrl = jest.fn();
  const settle = () => new Promise(r => setTimeout(r, 0));

  async function check(platform: string, respond?: (h: HttpTestingController) => void): Promise<void> {
    jest.spyOn(Capacitor, 'getPlatform').mockReturnValue(platform);
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), { provide: Router, useValue: { navigateByUrl } }] });
    http = TestBed.inject(HttpTestingController);
    const done = TestBed.inject(AppVersionService).check();
    await settle();
    respond?.(http);
    await done;
  }
  const minVersion = (body: unknown) => (h: HttpTestingController) => h.expectOne(r => r.url.endsWith('/app/min-version') && r.params.get('platform') === 'android').flush(body as object);

  beforeEach(() => { navigateByUrl.mockReset().mockResolvedValue(true); });
  afterEach(() => { http.verify(); jest.restoreAllMocks(); });

  it('an app below the minimum goes to /update-required', async () => {
    await check('android', minVersion({ minVersion: '1.1.0' }));
    expect(navigateByUrl).toHaveBeenCalledTimes(1);
    expect(navigateByUrl).toHaveBeenCalledWith('/update-required', { replaceUrl: true });
  });

  it('tries again when another navigation (a cold-start link) superseded it', async () => {
    navigateByUrl.mockResolvedValueOnce(false);
    await check('android', minVersion({ minVersion: '1.1.0' }));
    expect(navigateByUrl).toHaveBeenCalledTimes(2);
  });

  it.each([{ minVersion: '1.0.0' }, { minVersion: '0.0.0' }, { minVersion: 'junk' }, {}, null])('%j does not block', async (body) => {
    await check('android', minVersion(body));
    expect(navigateByUrl).not.toHaveBeenCalled();
  });

  it('a failed request does not block', async () => {
    await check('android', h => h.expectOne(r => r.url.endsWith('/app/min-version')).error(new ProgressEvent('error')));
    expect(navigateByUrl).not.toHaveBeenCalled();
  });

  it('web: asks nothing', () => check('web'));
});
