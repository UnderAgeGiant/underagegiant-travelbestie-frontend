import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { appCsp, buildAppShell } from './app-shell.mjs';

const vercel = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
const shell = (locale) => `<html lang="${locale}" dir="ltr"><head><base href="/${locale}/"><!--tb-app-csp-->
<link rel="icon" href="favicon.svg"><link rel="stylesheet" href="styles-A.css"></head><body><app-root></app-root>
<script src="polyfills-${locale}.js" type="module"></script><script src="main-${locale}.js" type="module"></script></body></html>`;

test('appCsp is the vercel.json policy plus the API origin, without header-only directives', () => {
  const csp = appCsp(vercel, 'http://localhost:3000/v1');
  assert.match(csp, /connect-src [^;]*http:\/\/localhost:3000(;| )/);
  assert.match(csp, /script-src 'self' https:\/\/challenges\.cloudflare\.com/);
  assert.doesNotMatch(csp, /frame-ancestors|unsafe-eval/);
});

test('appCsp does not repeat an API origin the policy already lists', () => {
  assert.equal(appCsp(vercel, 'https://api.tripilove.com').split('https://api.tripilove.com').length, 2);
});

function boot({ stored, language }) {
  const { js } = buildAppShell(shell('es-CL'), shell('en-US'), "default-src 'self'");
  const added = [];
  const document = {
    documentElement: { lang: 'es-CL' },
    createElement: () => ({}),
    body: { append: (el) => added.push(el) },
  };
  vm.runInNewContext(js, {
    document,
    navigator: { language },
    localStorage: { getItem: () => { if (stored === 'throws') throw new Error('blocked'); return stored; } },
  });
  return { lang: document.documentElement.lang, srcs: added.map((s) => s.src), types: added.map((s) => s.type) };
}

test('the shell has the CSP, root base href, prefixed assets and only the boot script', () => {
  const { html } = buildAppShell(shell('es-CL'), shell('en-US'), "default-src 'self'");
  assert.match(html, /<meta http-equiv="Content-Security-Policy" content="default-src 'self'">/);
  assert.match(html, /<base href="\/">/);
  assert.match(html, /href="es-CL\/styles-A\.css"/);
  assert.deepEqual([...html.matchAll(/<script[^>]*>/g)].map((m) => m[0]), ['<script src="app-boot.js">']);
});

test('boot loads the stored locale in order', () => {
  assert.deepEqual(boot({ stored: 'en-US', language: 'es-CL' }), {
    lang: 'en-US', srcs: ['en-US/polyfills-en-US.js', 'en-US/main-en-US.js'], types: ['module', 'module'],
  });
});

test('boot follows the phone language when nothing (or nothing valid) is stored', () => {
  assert.equal(boot({ stored: null, language: 'en-GB' }).lang, 'en-US');
  assert.equal(boot({ stored: null, language: 'pt-BR' }).lang, 'es-CL');
  assert.equal(boot({ stored: '../x', language: 'es-CL' }).lang, 'es-CL');
  assert.equal(boot({ stored: 'throws', language: 'es-CL' }).lang, 'es-CL');
});

test('a build without the CSP marker or scripts fails loudly', () => {
  assert.throws(() => buildAppShell('<html></html>', shell('en-US'), 'x'), /app-shell/);
});
