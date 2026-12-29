import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { createServer } from 'vite';

test('F11 password fields retain native managers/paste and one-time secret stays absent until explicit display', async () => {
  const vite = await createServer({
    configFile: false, appType: 'custom', cacheDir: '.cache/f11/ssr',
    server: { middlewareMode: true, ws: false, watch: null },
  });
  try {
    const pages = await vite.ssrLoadModule('/src/features/password/PasswordPages.tsx') as
      typeof import('../src/features/password/PasswordPages.tsx');
    const reset = await vite.ssrLoadModule('/src/features/password/ResetPages.tsx') as
      typeof import('../src/features/password/ResetPages.tsx');
    const form = renderToStaticMarkup(createElement(pages.PasswordChangeForm, {
      busy: false, temporary: true, onSubmit: async () => {},
    }));
    for (const name of ['currentPassword', 'newPassword', 'newPasswordConfirmation']) {
      const input = form.match(/<input\b[^>]*>/g)?.find((tag) => tag.includes(`name="${name}"`));
      assert.ok(input);
      assert.match(input, /type="password"/);
    }
    assert.match(form, /autoComplete="current-password"/);
    assert.equal((form.match(/autoComplete="new-password"/g) || []).length, 2);
    assert.match(form, /현재 비밀번호 \(임시 비밀번호\)/);
    assert.doesNotMatch(form, /onPaste|readonly/);
    const secret = 'V'.repeat(32);
    const hidden = renderToStaticMarkup(createElement(reset.TemporaryPassword, { password: secret, onClose: () => {} }));
    assert.equal(hidden.includes(secret), false);
    assert.match(hidden, /임시 비밀번호 표시/);
    assert.match(hidden, /임시 비밀번호 닫기/);
    const { App } = await vite.ssrLoadModule('/src/app/App.tsx') as typeof import('../src/app/App.tsx');
    const render = (path: string) => renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [path] }, createElement(App)));
    assert.match(render('/forgot-password'), /비밀번호 초기화 요청/);
    for (const path of ['/account/password', '/password-change-required', '/admin/password-reset-requests']) {
      const page = render(path);
      assert.match(page, /로그인 상태 확인 중/);
      assert.doesNotMatch(page, /name="currentPassword"|임시 비밀번호 표시|name="reason"/);
    }
    assert.match(render('/login'), /href="\/forgot-password"/);
  } finally {
    await vite.close();
  }
});
