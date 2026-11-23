import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { createServer } from 'vite';

test(
  'login route preserves accessible password-manager fields and excludes unimplemented sign-in flows',
  async () => {
    const vite = await createServer({ configFile: false, appType: 'custom', server: { middlewareMode: true, ws: false, watch: null } });
    try {
      const { App } = await vite.ssrLoadModule('/src/app/App.tsx') as typeof import('../src/app/App.tsx');
      const markup = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ['/login'] }, createElement(App)));
      assert.match(markup, /<h1>로그인<\/h1>/);
      assert.match(markup, /<label[^>]*>이메일<\/label>/);
      assert.match(markup, /<label[^>]*>비밀번호<\/label>/);
      assert.match(markup, /<input[^>]*type="email"/);
      assert.match(markup, /<input[^>]*autoComplete="username"/);
      assert.match(markup, /<input[^>]*type="password"/);
      assert.match(markup, /<input[^>]*autoComplete="current-password"/);
      assert.match(markup, /Google로 계속하기/);
      assert.doesNotMatch(markup, /href="\/(register|reset|reservations)/);
      assert.match(markup, /href="\/status"/);
    } finally {
      await vite.close();
    }
  }
);
