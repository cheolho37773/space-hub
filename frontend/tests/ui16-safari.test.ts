import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const files = ['app/styles.css', 'app/shell.css', 'app/operator.css', 'features/booking/booking.css', 'features/home/home.css', 'features/guide/guide.css'];
const css = files.map(file => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8'));

test('hover looks are limited to screens with a pointer, because a tap would leave them on', () => {
  css.forEach((text, index) => {
    const outside = text.replace(/@media \(hover: hover\) \{(?:[^{}]|\{[^{}]*\})*\}/g, '');
    assert.doesNotMatch(outside, /:hover/, files[index]);
  });
});

test('the phone header gives the account button a fixed width and selects one look', () => {
  const shell = css[1]!;
  assert.match(shell, /max-width: 768px[\s\S]*\.top-account-actions \{ flex: none; width: 44px; \}/);
  assert.match(shell, /\.theme-switch \{ flex: none; width: 44px;/);
  assert.match(shell, /:root select:not\(\[multiple\]\):not\(\[size\]\) \{[^}]*appearance: none;/);
  // The page policy blocks inline images.
  assert.doesNotMatch(css.join('\n'), /url\(["']?data:/);
});
