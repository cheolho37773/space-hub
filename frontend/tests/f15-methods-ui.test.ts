import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { createServer } from 'vite';

test('F15 method forms preserve private native fields, explicit confirmation and nullable Google email without exposing operation internals', async () => {
  const vite = await createServer({
    configFile: false,
    appType: 'custom',
    cacheDir: '.cache/f15/ssr',
    server: { middlewareMode: true, ws: false, watch: null },
  });
  try {
    const pages = await vite.ssrLoadModule('/src/features/login-methods/MethodPages.tsx') as
      typeof import('../src/features/login-methods/MethodPages.tsx');
    const password = renderToStaticMarkup(createElement(pages.MethodPasswordForm, {
      busy: false, onSubmit: async () => {},
    }));
    const input = password.match(/<input\b[^>]*>/)?.[0];
    assert.ok(input);
    assert.match(input, /type="password"/);
    assert.match(input, /name="currentPassword"/);
    assert.match(input, /autoComplete="current-password"/);
    const confirmation = renderToStaticMarkup(createElement(pages.MethodConfirmation, {
      operation: 'PASSWORD_ADD',
      proof: { purpose: 'REAUTH', googleEmail: null, expiresAt: '2030-01-01T00:10:00Z' },
      busy: false, onSubmit: async () => {},
    }));
    assert.match(confirmation, /Google 이메일 정보 없음/);
    assert.match(confirmation, /서비스 가입 이메일은 바뀌지 않습니다/);
    for (const name of ['newPassword', 'newPasswordConfirmation']) {
      const field = confirmation.match(/<input\b[^>]*>/g)?.find((tag) => tag.includes(`name="${name}"`));
      assert.ok(field);
      assert.match(field, /type="password"/);
      assert.match(field, /autoComplete="new-password"/);
    }
    assert.match(confirmation, /name="methodConfirmed"/);
    assert.match(confirmation, /<button[^>]*type="submit"[^>]*disabled/);
    assert.doesNotMatch(confirmation, /PASSWORD_ADD|name="userId"|name="subject"|name="proof"/);
    const { App } = await vite.ssrLoadModule('/src/app/App.tsx') as typeof import('../src/app/App.tsx');
    for (const path of ['/security/login-methods', '/security/login-methods/complete']) {
      const page = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [path] }, createElement(App)));
      assert.match(page, /로그인 상태 확인 중/);
      assert.doesNotMatch(page, /name="currentPassword"|name="newPassword"|name="methodConfirmed"/);
    }
  } finally {
    await vite.close();
  }
});
