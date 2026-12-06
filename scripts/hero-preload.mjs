// Landing shells (F87 round 3): copies of the published index.html files with a preload for hero slide 0,
// so the browser fetches the LCP image from the first HTML instead of after the JS chain. Served for `/` only
// (middleware.ts). The values come from src/app/shared/background-slider/hero-preload.json, which a Jest spec
// pins to the srcset the hero <img> renders (a mismatch would download the image twice).

const attr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

export function heroPreloadTag({ url, srcset, sizes }) {
  return `<link rel="preload" as="image" href="${attr(url)}" imagesrcset="${attr(srcset)}" imagesizes="${attr(sizes)}" fetchpriority="high">`;
}

export function injectHeroPreload(html, tag) {
  const i = html.indexOf('</head>');
  if (i === -1) throw new Error('hero-preload: shell has no </head>');
  return html.slice(0, i) + tag + html.slice(i);
}
