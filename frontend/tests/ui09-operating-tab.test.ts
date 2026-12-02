import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'vite';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Building } from '../src/features/buildings/buildings.ts';

test('UI09 shared panel defaults to public viewing labels and explicitly retains admin labels', async () => {
  const vite = await createServer({ configFile: false, appType: 'custom', cacheDir: '.cache/UI09/ssr', server: { middlewareMode: true, ws: false, watch: null } });
  try {
    const { OperatingPolicyPanel } = await vite.ssrLoadModule('/src/features/buildings/OperatingPolicyPanel.tsx') as typeof import('../src/features/buildings/OperatingPolicyPanel.tsx');
    const { AuthProvider } = await vite.ssrLoadModule('/src/features/auth/AuthProvider.tsx') as typeof import('../src/features/auth/AuthProvider.tsx');
    const building: Building = { id: '11111111-1111-4111-8111-111111111111', name: '합성 건물', address: null, locationGuide: null, timeZone: 'Asia/Seoul' };
    const render = (admin?: boolean) => renderToStaticMarkup(createElement(AuthProvider, null, createElement(OperatingPolicyPanel, { building, initialSpace: null, admin })));
    const publicPanel = render();
    for (const label of ['운영 시간·휴무 조회', '조회 대상', '>건물</option>', '>층</option>', '>공간</option>']) assert.ok(publicPanel.includes(label));
    assert.doesNotMatch(publicPanel, /관리 대상|예외를 지정|층별 예외|휴무로 지정|운영 시간 수정|계정 보안/);
    const adminPanel = render(true);
    for (const label of ['운영 시간·휴무 관리', '관리 대상', '건물 기본 설정', '층별 예외', '공간별 예외']) assert.ok(adminPanel.includes(label));
  } finally { await vite.close(); }
});
