/**
 * index.html + app-boot.js for the bundled Capacitor app (F28). On the web, middleware.ts picks the
 * locale shell; the app has no edge, so app-boot.js picks the bundle: the stored choice, else the phone language.
 */
const RELATIVE_REF = /((?:href|src)=")(?!https?:|\/\/|\/|data:)([^"]+)(")/g;
const MODULE_SCRIPT = /<script src="([^"]+)" type="module"><\/script>/g;
const CSP_MARKER = '<!--tb-app-csp-->';

/** The web's CSP (vercel.json, single source) as a <meta> value: plus the API origin, minus what only works as a header. */
export function appCsp(vercelConfig, apiUrl) {
  const policy = vercelConfig.headers.flatMap((h) => h.headers).find((h) => h.key === 'Content-Security-Policy').value;
  const origin = new URL(apiUrl).origin;
  return policy.split(';').map((d) => d.trim())
    .filter((d) => d && !d.startsWith('frame-ancestors'))
    .map((d) => (d.startsWith('connect-src ') && !d.split(' ').includes(origin) ? `${d} ${origin}` : d))
    .join('; ');
}

const scriptsOf = (html, locale) => [...html.matchAll(MODULE_SCRIPT)].map((m) => `${locale}/${m[1]}`);

export function buildAppShell(esHtml, enHtml, csp) {
  const bundles = { 'es-CL': scriptsOf(esHtml, 'es-CL'), 'en-US': scriptsOf(enHtml, 'en-US') };
  if (!esHtml.includes(CSP_MARKER) || !bundles['es-CL'].length || !bundles['en-US'].length) {
    throw new Error('app-shell: the app build has no CSP marker or no module scripts; did index.app.html or the Angular output change?');
  }
  // Both locales emit the same stylesheet, so the es-CL link stays static.
  const html = esHtml
    .replace(MODULE_SCRIPT, '')
    .replace(RELATIVE_REF, '$1es-CL/$2$3')
    .replace('<base href="/es-CL/">', '<base href="/">')
    .replace(CSP_MARKER, `<meta http-equiv="Content-Security-Policy" content="${csp}">`)
    .replace('</body>', '<script src="app-boot.js"></script></body>');
  const js = `(function () {
  var bundles = ${JSON.stringify(bundles)};
  var locale = null;
  try { locale = localStorage.getItem('tb_locale'); } catch (e) {}
  if (locale !== 'es-CL' && locale !== 'en-US') locale = /^en/i.test(navigator.language) ? 'en-US' : 'es-CL';
  document.documentElement.lang = locale;
  bundles[locale].forEach(function (src) {
    var s = document.createElement('script');
    s.type = 'module';
    s.async = false;
    s.src = src;
    document.body.append(s);
  });
})();
`;
  return { html, js };
}
