/** @jest-environment node */
import middleware from '../../middleware';

const CRAWLER = 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)';
const HUMAN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

const req = (path: string, ua: string) =>
  new Request(`https://tripilove.com${path}`, { headers: { 'user-agent': ua } });
const rewriteTarget = (res: Response) => res.headers.get('x-middleware-rewrite');
const shellPath = (res: Response) => new URL(rewriteTarget(res)!).pathname;

describe('middleware crawler gate (SEO_SHARED_HEAD)', () => {
  const original = process.env['SEO_SHARED_HEAD'];
  afterEach(() => {
    if (original === undefined) delete process.env['SEO_SHARED_HEAD'];
    else process.env['SEO_SHARED_HEAD'] = original;
  });

  it('flag unset (default OFF): a crawler on /shared/:id gets the normal static shell, not the function', async () => {
    delete process.env['SEO_SHARED_HEAD'];
    const res = await middleware(req('/shared/abc', CRAWLER));
    expect(rewriteTarget(res)).toContain('/index.html');
    expect(rewriteTarget(res)).not.toContain('/api/shared-page');
  });

  it('flag = anything but "on": still OFF', async () => {
    process.env['SEO_SHARED_HEAD'] = 'true';
    const res = await middleware(req('/shared/abc', CRAWLER));
    expect(rewriteTarget(res)).not.toContain('/api/shared-page');
  });

  it('flag = on: a crawler on /shared/:id is rewritten to the function', async () => {
    process.env['SEO_SHARED_HEAD'] = 'on';
    const res = await middleware(req('/shared/abc', CRAWLER));
    expect(rewriteTarget(res)).toContain('/api/shared-page?id=abc');
  });

  it('flag = on: a human still gets the static shell', async () => {
    process.env['SEO_SHARED_HEAD'] = 'on';
    const res = await middleware(req('/shared/abc', HUMAN));
    expect(rewriteTarget(res)).toContain('/index.html');
  });
});

describe('middleware — /.well-known (F87)', () => {
  it.each(['/.well-known/ard.json', '/.well-known/anything'])('%s is a plain 404, not the SPA shell', async path => {
    const res = await middleware(req(path, HUMAN));
    expect(res.status).toBe(404);
    expect(rewriteTarget(res)).toBeNull();
    expect(await res.text()).toBe('Not found');
  });

  it('/ still gets a shell', async () => {
    const res = await middleware(req('/', HUMAN));
    expect(shellPath(res)).toBe('/index.landing.html');
  });
});

describe('middleware — landing shell on / (F87 round 3)', () => {
  const withHeaders = (path: string, headers: Record<string, string>) =>
    new Request(`https://tripilove.com${path}`, { headers: { 'user-agent': HUMAN, ...headers } });

  it('/ with no cookie gets index.landing.html, uncached', async () => {
    const res = await middleware(req('/', HUMAN));
    expect(shellPath(res)).toBe('/index.landing.html');
    expect(res.headers.get('cache-control')).toBe('private, no-store');
  });

  it.each([
    ['cookie tb_locale=en-US', { cookie: 'tb_locale=en-US' }],
    ['accept-language en-US, no cookie', { 'accept-language': 'en-US,en;q=0.9' }],
  ])('/ with %s gets index.landing.en-US.html', async (_, headers) => {
    const res = await middleware(withHeaders('/', headers));
    expect(shellPath(res)).toBe('/index.landing.en-US.html');
  });

  it.each(['/about', '/plan'])('%s keeps the normal shell', async path => {
    const res = await middleware(req(path, HUMAN));
    expect(shellPath(res)).toBe('/index.html');
  });

  it('/?share=abc still 301s to /shared/abc', async () => {
    const res = await middleware(req('/?share=abc', HUMAN));
    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe('https://tripilove.com/shared/abc');
  });
});

describe('public/llms.txt (F87)', () => {
  it('starts with an H1 and links at least 3 site pages', () => {
    const { readFileSync } = require('fs') as typeof import('fs');
    const txt = readFileSync('public/llms.txt', 'utf8');
    expect(txt.startsWith('# ')).toBe(true);
    expect((txt.match(/\]\(https:\/\/tripilove\.com\//g) ?? []).length).toBeGreaterThanOrEqual(3);
  });
});

describe('middleware — app-link verification files (F28)', () => {
  const saved = { apple: process.env['APPLE_APP_ID'], android: process.env['ANDROID_SHA256_CERT'] };
  const restore = (k: string, v: string | undefined) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; };
  afterEach(() => { restore('APPLE_APP_ID', saved.apple); restore('ANDROID_SHA256_CERT', saved.android); });

  it('apple-app-site-association: JSON for /shared/* and ?ref= links', async () => {
    process.env['APPLE_APP_ID'] = 'ABCDE12345.com.tripilove.app';
    const res = await middleware(req('/.well-known/apple-app-site-association', HUMAN));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/json');
    expect(await res.json()).toEqual({ applinks: { details: [{ appIDs: ['ABCDE12345.com.tripilove.app'], components: [{ '/': '/shared/*' }, { '?': { ref: '*' } }] }] } });
  });

  it('assetlinks.json: the Play signing certificate for com.tripilove.app', async () => {
    process.env['ANDROID_SHA256_CERT'] = 'AA:BB:CC';
    const res = await middleware(req('/.well-known/assetlinks.json', HUMAN));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/json');
    expect(await res.json()).toEqual([{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: 'com.tripilove.app', sha256_cert_fingerprints: ['AA:BB:CC'] } }]);
  });

  it.each(['/.well-known/apple-app-site-association', '/.well-known/assetlinks.json'])('%s with its env unset is a 404', async path => {
    delete process.env['APPLE_APP_ID'];
    delete process.env['ANDROID_SHA256_CERT'];
    const res = await middleware(req(path, HUMAN));
    expect(res.status).toBe(404);
  });

  it('any other /.well-known path is still a 404 with both envs set', async () => {
    process.env['APPLE_APP_ID'] = 'X.com.tripilove.app';
    process.env['ANDROID_SHA256_CERT'] = 'AA';
    expect((await middleware(req('/.well-known/other', HUMAN))).status).toBe(404);
  });
});
