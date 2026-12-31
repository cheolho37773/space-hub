import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url));

test('the page links tab icons that exist in the public folder', () => {
  const html = read('index.html').toString();
  const icons = [...html.matchAll(/<link rel="(?:icon|apple-touch-icon)" href="\/([^"]+)"/g)].map(match => match[1]!);

  assert.deepEqual(icons, ['favicon.ico', 'favicon.svg', 'apple-touch-icon.png']);
  for (const icon of icons) assert.ok(read(`public/${icon}`).length > 0, icon);
});

test('the tab icon uses the same colors as the logo on the page', () => {
  const css = read('src/app/styles.css').toString();
  const svg = read('public/favicon.svg').toString();

  for (const name of ['brand', 'on-brand', 'selection']) {
    const color = new RegExp(`--${name}: (#[0-9A-F]{6});`).exec(css)?.[1];
    assert.ok(color && svg.includes(color), name);
  }
});
