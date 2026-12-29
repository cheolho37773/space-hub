import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { createServer } from 'vite';

test('F12 local brand button and required profile fields avoid SDK/secrets/password creation or account linking', async () => {
  const vite = await createServer({
    configFile: false, appType: 'custom', cacheDir: '.cache/f12/ssr',
    server: { middlewareMode: true, ws: false, watch: null },
  });
  try {
    const pages = await vite.ssrLoadModule('/src/features/google/GooglePages.tsx') as
      typeof import('../src/features/google/GooglePages.tsx');
    const button = renderToStaticMarkup(createElement(pages.GoogleButton, { disabled: true, onClick: () => {} }));
    assert.match(button, /Google로 계속하기/);
    assert.match(button, /src="\/brand\/google\/g-logo.png"/);
    assert.match(button, /disabled=""/);
    assert.doesNotMatch(button, /<script|https:\/\//);
    const form = renderToStaticMarkup(createElement(pages.GoogleProfileForm, {
      profile: { email: 'synthetic@example.invalid', emailReadOnly: true, expiresAt: '2030-01-01T00:10:00Z' },
      busy: false, onSubmit: async () => {},
    }));
    const inputs = form.match(/<input\b[^>]*>/g) || [];
    for (const name of ['name', 'email']) {
      assert.match(inputs.find((tag) => tag.includes(`name="${name}"`))!, /required=""/);
    }
    assert.match(inputs.find((tag) => tag.includes('name="email"'))!, /readonly=""/i);
    assert.doesNotMatch(inputs.find((tag) => tag.includes('name="department"'))!, /required/);
    assert.doesNotMatch(form, /type="password"|name="provider"|name="sub"/);
    const { App } = await vite.ssrLoadModule('/src/app/App.tsx') as typeof import('../src/app/App.tsx');
    for (const path of ['/auth/google/complete', '/signup/google']) {
      const markup = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [path] }, createElement(App)));
      assert.match(markup, /현재 로그인 상태를 확인/);
      assert.doesNotMatch(markup, /name="name"|name="email"|name="password"/);
    }
  } finally {
    await vite.close();
  }
});
