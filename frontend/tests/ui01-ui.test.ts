import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { createServer } from 'vite';

test('workspace shell exposes a labelled collapsible navigation and home links only to implemented actions', async () => {
  const vite = await createServer({
    configFile: false,
    appType: 'custom',
    server: { middlewareMode: true, ws: false, watch: null },
  });
  try {
    const { App } = await vite.ssrLoadModule('/src/app/App.tsx') as typeof import('../src/app/App.tsx');
    const markup = renderToStaticMarkup(createElement(MemoryRouter, {
      initialEntries: ['/'],
    }, createElement(App)));
    assert.match(markup, /href="#main-content">본문 바로가기/);
    assert.match(markup, /<main[^>]*id="main-content"[^>]*tabindex="-1"/);
    assert.match(markup, /aria-label="메뉴 열기"[^>]*aria-expanded="false"[^>]*aria-controls="workspace-navigation"/);
    assert.match(markup, /id="workspace-navigation"/);
    for (const path of ['/login', '/signup', '/status']) {
      assert.ok(markup.includes(`href="${path}"`));
    }
    assert.doesNotMatch(markup, /예약 기능 준비 중/);
    assert.doesNotMatch(markup, /href="\/(reservations|spaces|buildings|admin)|총 예약|floor-plan/);
    assert.match(markup, /<svg[^>]*aria-hidden="true"[^>]*focusable="false"/);
  } finally {
    await vite.close();
  }
});
