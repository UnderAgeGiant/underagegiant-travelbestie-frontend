import { readFileSync, writeFileSync } from 'fs';

const filePath = 'src/environments/environment.production.ts';
// --app (F28): same template, written to the gitignored environment.app.ts, so the working tree stays clean.
const isApp = process.argv.includes('--app');
const outPath = isApp ? 'src/environments/environment.app.ts' : filePath;
if (isApp && !process.env.BACKEND_API_URL) throw new Error('patch-env: BACKEND_API_URL must be set for app builds');
let content = readFileSync(filePath, 'utf8');

const apiUrl           = process.env.BACKEND_API_URL        ?? 'https://your-backend.vercel.app';
const useMocks         = process.env.BACKEND_USE_MOCKS      === 'true';
const rsaPublicKey     = process.env.BACKEND_RSA_PUBLIC_KEY ?? '';
const turnstileSiteKey = process.env.TURNSTILE_SITE_KEY     ?? '';
const paypalClientId   = process.env.PAYPAL_CLIENT_ID       ?? '';
const siteUrlRaw = process.env.SITE_URL ?? (isApp ? 'https://tripilove.com' : '');
if (!siteUrlRaw && process.env.VERCEL_ENV === 'production') {
  throw new Error('patch-env: SITE_URL must be set for production builds (e.g. https://tripilove.com) — canonical URLs, sitemap and OG tags depend on it');
}
const siteUrl = (siteUrlRaw || 'http://localhost:4200').replace(/\/+$/, '');

function replace(src, placeholder, value) {
  if (!src.includes(placeholder)) {
    throw new Error(`patch-env: placeholder "${placeholder}" not found in ${filePath}`);
  }
  return src.replace(placeholder, value);
}

content = replace(content, 'BACKEND_API_URL_PLACEHOLDER',   apiUrl);
content = replace(content, 'RSA_PUBLIC_KEY_PLACEHOLDER',     rsaPublicKey);
content = replace(content, 'TURNSTILE_SITE_KEY_PLACEHOLDER', turnstileSiteKey);
content = replace(content, 'PAYPAL_CLIENT_ID_PLACEHOLDER',   paypalClientId);
content = replace(content, 'SITE_URL_PLACEHOLDER',            siteUrl);
// F28 web push (public web config, not secrets). Unset -> empty -> PushService.supported is false, the switch hides.
for (const k of ['FIREBASE_API_KEY', 'FIREBASE_PROJECT_ID', 'FIREBASE_APP_ID', 'FIREBASE_MESSAGING_SENDER_ID', 'FIREBASE_VAPID_KEY']) {
  content = replace(content, `${k}_PLACEHOLDER`, process.env[k] ?? '');
}
content = replace(content, 'useMocks: false',                `useMocks: ${useMocks}`);

writeFileSync(outPath, content, 'utf8');
console.log(`patch-env: apiUrl=${apiUrl}, useMocks=${useMocks}, rsaPublicKey=${rsaPublicKey ? '[set]' : '[EMPTY]'}, turnstileSiteKey=${turnstileSiteKey ? '[set]' : '[EMPTY — set TURNSTILE_SITE_KEY in Vercel]'}, paypalClientId=${paypalClientId ? '[set]' : '[EMPTY — set PAYPAL_CLIENT_ID in Vercel]'}, siteUrl=${siteUrl}, firebase=${process.env.FIREBASE_VAPID_KEY ? '[set]' : '[EMPTY: web push off]'}`);
