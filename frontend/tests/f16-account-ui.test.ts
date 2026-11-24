import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { createServer } from 'vite';
import type { AccountSession } from '../src/features/account/account.ts';

test('F16 profile form never edits email or requests password proof; family rows label recent issuance and hide identifiers; privacy stays public', async () => {
  const vite = await createServer({
    configFile: false,
    appType: 'custom',
    cacheDir: '.cache/f16/ssr',
    server: { middlewareMode: true, ws: false, watch: null },
  });
  try {
    const pages = await vite.ssrLoadModule('/src/features/account/AccountPages.tsx') as
      typeof import('../src/features/account/AccountPages.tsx');
    const profile = renderToStaticMarkup(createElement(pages.AccountProfileForm, {
      profile: { email: 'synthetic@example.invalid', name: '합성 회원', department: null, profileVersion: 1 },
      busy: false, onSave: async () => {}, onCancel: () => {},
    }));
    const inputs = profile.match(/<input\b[^>]*>/g) || [];
    assert.equal(inputs.length, 2);
    assert.match(inputs.find((item) => item.includes('name="name"'))!, /required=""/);
    assert.doesNotMatch(inputs.find((item) => item.includes('name="department"'))!, /required/);
    assert.doesNotMatch(profile, /name="email"|type="password"|name="expectedVersion"/);
    const item: AccountSession = {
      id: '11111111-1111-4111-8111-111111111111', current: false,
      issuedAt: '2030-01-01T00:00:00Z', lastSeenAt: '2030-01-01T00:01:00Z',
      idleExpiresAt: '2030-01-01T00:31:00Z', absoluteExpiresAt: '2030-01-01T08:00:00Z',
      authenticationMethod: 'GOOGLE',
    };
    const row = renderToStaticMarkup(createElement(pages.AccountLoginItem, { item, disabled: false, onRevoke: () => {} }));
    assert.match(row, /최근 세션 발급/);
    assert.match(row, /다른 로그인/);
    assert.equal(row.includes(item.id), false);
    assert.doesNotMatch(row, /최초 로그인|IP|기기명|token/);
    const { App } = await vite.ssrLoadModule('/src/app/App.tsx') as typeof import('../src/app/App.tsx');
    const render = (path: string) => renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [path] }, createElement(App)));
    assert.match(render('/account'), /로그인 상태 확인 중/);
    assert.doesNotMatch(render('/account'), /name="name"|이 로그인 종료/);
    const privacy = render('/privacy');
    assert.match(privacy, /<h1>개인정보 안내<\/h1>/);
    assert.match(privacy, /해시로 저장/);
    assert.match(privacy, /보존·파기 기간은 확정 전/);
    assert.doesNotMatch(privacy, /문의|mailto:|tel:|name="name"|type="password"/);
  } finally {
    await vite.close();
  }
});
