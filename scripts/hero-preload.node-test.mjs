import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heroPreloadTag, injectHeroPreload } from './hero-preload.mjs';

const HERO = { url: 'https://img.test/p?a=1&w=1920', srcset: 'https://img.test/p?a=1&w=640 640w, https://img.test/p?a=1&w=1920 1920w', sizes: '100vw' };

test('heroPreloadTag builds a high-priority image preload with & escaped', () => {
  assert.equal(heroPreloadTag(HERO),
    '<link rel="preload" as="image" href="https://img.test/p?a=1&amp;w=1920" ' +
    'imagesrcset="https://img.test/p?a=1&amp;w=640 640w, https://img.test/p?a=1&amp;w=1920 1920w" imagesizes="100vw" fetchpriority="high">');
});

test('injectHeroPreload puts the tag right before </head>, once, and changes nothing else', () => {
  const html = '<html><head><title>x</title></head><body>&amp; </head></body></html>';
  const out = injectHeroPreload(html, '<link X>');
  assert.equal(out, '<html><head><title>x</title><link X></head><body>&amp; </head></body></html>');
});

test('injectHeroPreload throws when the html has no </head>', () => {
  assert.throws(() => injectHeroPreload('<html><body></body></html>', '<link X>'), /<\/head>/);
});
