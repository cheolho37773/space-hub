import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { createServer } from 'vite';

test('B5 slack admin and account sections render a loading state without timezone labels', async () => {
  const vite = await createServer({ configFile: false, appType: 'custom', server: { middlewareMode: true, ws: false, watch: null } });
  try {
    const admin = await vite.ssrLoadModule('/src/features/slack/SlackAdminPage.tsx') as typeof import('../src/features/slack/SlackAdminPage.tsx');
    const account = await vite.ssrLoadModule('/src/features/slack/SlackAccountSection.tsx') as typeof import('../src/features/slack/SlackAccountSection.tsx');
    const auth = await vite.ssrLoadModule('/src/features/auth/AuthProvider.tsx') as typeof import('../src/features/auth/AuthProvider.tsx');
    const wrap = (child: ReturnType<typeof createElement>) => createElement(MemoryRouter, null, createElement(auth.AuthProvider, null, child));
    const adminMarkup = renderToStaticMarkup(wrap(createElement(admin.SlackAdminPage)));
    assert.match(adminMarkup, /<h1>Slack 알림 설정<\/h1>/);
    assert.match(adminMarkup, /Slack 연결 상태를 확인하고 있습니다/);
    assert.match(adminMarkup, /알림 설정을 불러오고 있습니다/);
    const accountMarkup = renderToStaticMarkup(wrap(createElement(account.SlackAccountSection)));
    assert.match(accountMarkup, /Slack 알림/);
    assert.match(accountMarkup, /aria-busy="true"/);
    assert.doesNotMatch(adminMarkup + accountMarkup, /KST|UTC|GMT|Asia\/Seoul/);
  } finally {
    await vite.close();
  }
});

test('B5 admin navigation lists Slack settings only in the operator menu source', async () => {
  const { readFileSync } = await import('node:fs');
  const nav = readFileSync(new URL('../src/features/auth/AuthPages.tsx', import.meta.url), 'utf8');
  assert.match(nav, /to="\/admin\/slack"[\s\S]*Slack 알림 설정/);
  const app = readFileSync(new URL('../src/app/App.tsx', import.meta.url), 'utf8');
  assert.match(app, /path="admin\/slack"/);
});
