import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { createServer } from 'vite';
import { allowedReturnTo } from '../src/features/auth/session.ts';
import type { Application } from '../src/features/membership/review.ts';

test('membership route guards anonymous users and only exact internal return path is accepted', async () => {
  const vite = await createServer({ configFile: false, appType: 'custom', server: { middlewareMode: true, ws: false, watch: null } });
  try {
    const { App } = await vite.ssrLoadModule('/src/app/App.tsx') as typeof import('../src/app/App.tsx');
    const markup = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ['/admin/membership-applications'] }, createElement(App)));
    assert.match(markup, /<h1>가입 신청 심사<\/h1>/);
    assert.match(markup, /운영자 추가 인증이 필요합니다/);
    assert.doesNotMatch(markup, /반려 확정|신청 차수 이력/);
    assert.equal(allowedReturnTo('/admin/membership-applications'), '/admin/membership-applications');
    assert.equal(allowedReturnTo('//external.invalid/admin/membership-applications'), '/');
    assert.equal(allowedReturnTo('/admin/membership-applications?email=private'), '/');
  } finally {
    await vite.close();
  }
});

test('legacy unknown and rejection plain text render without invented decisions or HTML', async () => {
  const vite = await createServer({ configFile: false, appType: 'custom', server: { middlewareMode: true, ws: false, watch: null } });
  try {
    const { ApplicationRecord } = await vite.ssrLoadModule('/src/features/membership/ReviewPages.tsx') as typeof import('../src/features/membership/ReviewPages.tsx');
    const application: Application = {
      id: 'synthetic',
      round: 1,
      version: 1,
      status: 'REJECTED',
      source: 'LEGACY_IMPORT',
      snapshot: { name: '합성', department: null },
      submittedAt: null,
      importedAt: '2026-11-19T00:00:00Z',
      sortAt: '2026-11-19T00:00:00Z',
      reviewedAt: null,
      rejectionReason: null,
      legacyDecisionUnknown: true,
    };
    const legacy = renderToStaticMarkup(createElement(ApplicationRecord, { application }));
    assert.match(legacy, /이관 전 심사 기록 없음/);
    assert.match(legacy, /원래 신청 시각은 기록이 없습니다/);
    const plain = renderToStaticMarkup(createElement(ApplicationRecord, {
      application: { ...application, rejectionReason: '<script>synthetic</script>\n합성 사유', legacyDecisionUnknown: false },
    }));
    assert.match(plain, /&lt;script&gt;synthetic&lt;\/script&gt;/);
    assert.doesNotMatch(plain, /<script>/);
  } finally {
    await vite.close();
  }
});
