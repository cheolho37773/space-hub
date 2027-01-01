import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import { applyTheme, normalizeTheme, readTheme, saveTheme, themeColors, themeKey } from '../src/app/theme.ts';

const bootstrap = await readFile(new URL('../public/theme-init.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const css = (await Promise.all(['app/styles.css', 'app/shell.css', 'features/booking/booking.css', 'features/home/home.css', 'features/guide/guide.css', 'app/operator.css']
  .map(file => readFile(new URL(`../src/${file}`, import.meta.url), 'utf8')))).join('\n');

function documentStub() {
  const meta = { content: '', setAttribute(_key: string, value: string) { this.content = value; } };
  const documentElement = { dataset: {} as Record<string, string>, style: {} as Record<string, string> };
  return { documentElement, querySelector: () => meta, meta };
}

test('UI02 저장 테마는 두 enum만 허용하며 저장소 차단/손상은 라이트로 복귀한다', () => {
  for (const value of [null, undefined, '', 'DARK', 'system', '{}', 1]) {
    assert.equal(normalizeTheme(value), 'light');
  }
  assert.equal(normalizeTheme('dark'), 'dark');
  assert.equal(readTheme({ getItem: () => 'dark' }), 'dark');
  assert.equal(readTheme({ getItem: () => { throw new Error('blocked'); } }), 'light');
  const writes: [string, string][] = [];
  saveTheme({ setItem: (key, value) => { writes.push([key, value]); } }, 'dark');
  saveTheme({ setItem: () => { throw new Error('blocked'); } }, 'light');
  assert.deepEqual(writes, [[themeKey, 'dark']]);
});

test('UI02 외부 blocking 초기화는 앱보다 먼저 저장 선택을 적용하고 OS 다크에 의존하지 않는다', () => {
  const script = html.match(/<script\b[^>]*src="\/theme-init.js"[^>]*>/)![0];
  assert.doesNotMatch(script, /type="module"|async|defer/);
  assert.ok(html.indexOf(script) < html.indexOf('/src/main.tsx'));
  for (const stored of [null, 'light', 'dark', 'corrupt']) {
    const document = documentStub();
    let reads = 0;
    const window = {
      localStorage: { getItem(key: string) { assert.equal(key, themeKey); ++reads; return stored; } },
      matchMedia: () => { throw new Error('OS theme must not be queried'); },
    };
    runInNewContext(bootstrap, { window, document });
    const expected = normalizeTheme(stored);
    assert.equal(reads, 1);
    assert.equal(document.documentElement.dataset.theme, expected);
    assert.equal(document.documentElement.style.colorScheme, expected);
    assert.equal(document.documentElement.style.backgroundColor, themeColors[expected]);
    assert.equal(document.meta.content, themeColors[expected]);
    const runtime = documentStub();
    applyTheme(expected, runtime as unknown as Document);
    assert.deepEqual(runtime.documentElement, document.documentElement);
    assert.equal(runtime.meta.content, document.meta.content);
  }
});

test('UI02 localStorage getter 차단도 초기 화면을 중단하지 않고 라이트를 적용한다', () => {
  const document = documentStub();
  const window = { get localStorage() { throw new Error('blocked'); } };
  assert.doesNotThrow(() => runInNewContext(bootstrap, { window, document }));
  assert.equal(document.documentElement.dataset.theme, 'light');
  assert.equal(document.meta.content, themeColors.light);
});

function tokens(selector: RegExp): Record<string, string> {
  const body = css.match(selector)![1]!;
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*(#[\da-f]+);/gi)].map((match) => [match[1]!, match[2]!]));
}
function luminance(color: string): number {
  const values = color.slice(1).match(/../g)!.map((part) => {
    const s = parseInt(part, 16) / 255;
    return s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4;
  });
  return .2126 * values[0]! + .7152 * values[1]! + .0722 * values[2]!;
}
function contrast(a: string, b: string): number {
  const values = [luminance(a), luminance(b)].sort((left, right) => right - left);
  return (values[0]! + .05) / (values[1]! + .05);
}

test('UI02 두 테마 대표 본문/보조/선택/작업/상태 조합은 4.5 대비·입력 경계는 3 대비다', () => {
  const light = tokens(/:root\s*\{([^}]+)\}/);
  const dark = tokens(/:root\[data-theme="dark"\]\s*\{([^}]+)\}/);
  assert.deepEqual(Object.keys(dark).sort(), Object.keys(light).sort());
  for (const palette of [light, dark]) {
    for (const [foreground, background] of [
      ['ink', 'canvas'], ['ink', 'surface'], ['muted', 'canvas'], ['muted', 'surface'],
      ['muted', 'raised-surface'], ['text-secondary', 'surface'], ['accent', 'accent-soft'],
      ['accent', 'selected-surface'], ['on-action', 'action'], ['on-action', 'action-hover'],
      ['selection-ink', 'selection'], ['success-text', 'success-bg'], ['warning-text', 'warning-bg'],
      ['entry-ink', 'entry'], ['muted', 'neutral-soft'], ['muted', 'subtle-surface'], ['error-text', 'error-bg'], ['error-text', 'surface'], ['placeholder', 'surface'],
    ]) {
      assert.ok(contrast(palette[foreground!]!, palette[background!]!) >= 4.5, `${foreground}/${background}`);
    }
    assert.ok(contrast(palette['input-border']!, palette.surface!) >= 3);
  }
});

test('UI02 나머지 화면의 색은 semantic 토큰을 사용하고 공식 Google/QR 예외만 고정색을 유지한다', () => {
  let remaining = css.replace(/:root(?:\[data-theme="dark"\])?\s*\{[^}]+\}/g, '');
  assert.match(remaining, /\.mfa-qr\s*\{[^}]*background: white/);
  assert.match(remaining, /\.google-button\s*\{[^}]*background: #fff; color: #1F1F1F/);
  remaining = remaining.replace(/\.mfa-qr\s*\{[^}]+\}/g, '')
    .replace(/\.google-button[^{}]*\{[^}]+\}/g, '');
  assert.doesNotMatch(remaining, /#[\da-f]{3,8}\b|background:\s*white\b|color:\s*white\b/i);
  assert.doesNotMatch(css, /filter:\s*invert/);
  for (const selector of ['.feedback--error', '.field input', '.member-detail-panel', '.membership-toolbar',
    '.security-operation', '.temporary-password', '.method-google-target', '.account-login', '.building-toolbar']) {
    assert.ok(css.includes(selector));
  }
});
