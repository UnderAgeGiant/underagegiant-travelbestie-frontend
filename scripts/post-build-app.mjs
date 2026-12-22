import { cpSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { appCsp, buildAppShell } from './app-shell.mjs';

const DIST = join('dist', 'app', 'browser');
const apiUrl = /apiUrl: '([^']+)'/.exec(readFileSync('src/environments/environment.app.ts', 'utf8'))[1];
const read = (locale) => readFileSync(join(DIST, locale, 'index.html'), 'utf8');

const { html, js } = buildAppShell(read('es-CL'), read('en-US'), appCsp(JSON.parse(readFileSync('vercel.json', 'utf8')), apiUrl));

// public/ is locale-independent and referenced from the root: ship one copy, not three. The favicon link is relative, so it stays.
cpSync('public', DIST, { recursive: true });
for (const locale of ['es-CL', 'en-US']) {
  for (const entry of readdirSync('public')) if (entry !== 'favicon.svg') rmSync(join(DIST, locale, entry), { recursive: true, force: true });
  rmSync(join(DIST, locale, 'index.html'));
}
writeFileSync(join(DIST, 'index.html'), html, 'utf8');
writeFileSync(join(DIST, 'app-boot.js'), js, 'utf8');
console.log(`post-build-app: wrote ${DIST} (API ${apiUrl})`);
