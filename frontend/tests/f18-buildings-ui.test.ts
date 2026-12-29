import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { createServer } from 'vite';
import { BuildingsController } from '../src/features/buildings/buildings.ts';
import { SessionController } from '../src/features/auth/session.ts';
import type { ManagedBuilding, BuildingEvent } from '../src/features/buildings/buildings.ts';

const building: ManagedBuilding = {
  id: '11111111-1111-4111-8111-111111111111', name: '<합성 건물>', address: null,
  locationGuide: '<img src=x>\n안내', timeZone: 'Asia/Seoul', status: 'ACTIVE', version: 1,
  createdAt: '2030-01-01T00:00:00Z', updatedAt: '2030-01-01T00:00:00Z',
};

test('F18 forms omit server-owned fields/UTF16 maxlength, APG initial tab exposes no action form, histories hide internal names', async () => {
  const vite = await createServer({
    configFile: false, appType: 'custom', cacheDir: '.cache/f18/ssr',
    server: { middlewareMode: true, ws: false, watch: null },
  });
  const controller = new BuildingsController(new SessionController(), true);
  const previousTimeZone = process.env.TZ;
  process.env.TZ = 'UTC';
  try {
    const pages = await vite.ssrLoadModule('/src/features/buildings/BuildingPages.tsx') as
      typeof import('../src/features/buildings/BuildingPages.tsx');
    const form = renderToStaticMarkup(createElement(pages.BuildingForm, {
      busy: false, onSubmit: async () => {}, onCancel: () => {},
    }));
    assert.match(form, /name="name"/);
    assert.match(form, /name="address"/);
    assert.match(form, /name="locationGuide"/);
    assert.doesNotMatch(form, /name="(?:status|timeZone|id|expectedVersion)"|maxLength|maxlength/);
    const detail = renderToStaticMarkup(createElement(pages.ManagedBuildingDetail, {
      building, controller, writable: true, view: { ...controller.getSnapshot(), selected: building },
    }));
    assert.match(detail, /role="tablist"[^>]*aria-label="건물 상세 영역"/);
    const tabs = detail.match(/<button\b[^>]*role="tab"[^>]*>/g)!;
    assert.equal(tabs.length, 5);
    assert.deepEqual(
      [...detail.matchAll(/<button\b[^>]*role="tab"[^>]*>(.*?)<\/button>/g)].map((match) => match[1].replace(/<[^>]*>/g, '')),
      ['기본 정보', '층', '공간', '운영 시간·휴무', '변경 이력'],
    );
    assert.equal(tabs.filter((tab) => tab.includes('aria-selected="true"')).length, 1);
    assert.equal((detail.match(/role="tabpanel"/g) || []).length, 5);
    for (const tab of tabs) {
      const id = tab.match(/id="([^"]+)"/)![1];
      const panel = tab.match(/aria-controls="([^"]+)"/)![1];
      assert.ok(detail.includes(`id="${panel}"`));
      assert.ok(detail.includes(`aria-labelledby="${id}"`));
    }
    assert.doesNotMatch(detail, /<form|name="reason"|name="expectedVersion"/);
    assert.ok(detail.includes(new Date(building.createdAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })));
    assert.match(detail, /class="building-fields"/);
    assert.doesNotMatch(detail, /application-fields/);
    assert.equal(pages.buildingTabIndex(0, 'ArrowLeft'), 4);
    assert.equal(pages.buildingTabIndex(4, 'ArrowRight'), 0);
    assert.equal(pages.buildingTabIndex(1, 'Home'), 0);
    assert.equal(pages.buildingTabIndex(1, 'End'), 4);
    assert.equal(pages.buildingTabIndex(1, 'Tab'), null);
    const event: BuildingEvent = {
      id: building.id, action: 'UPDATED', previousVersion: 1, nextVersion: 2,
      changedFields: ['name', 'nameKey'], reason: '<img src=x>\n사유',
      actor: { id: building.id, name: '합성 운영자' }, createdAt: building.createdAt,
    };
    const history = renderToStaticMarkup(createElement(pages.BuildingEventRecord, { event }));
    assert.match(history, /건물명/);
    assert.doesNotMatch(history, /nameKey|<img|11111111/);
    assert.match(history, /&lt;img/);
    const { App } = await vite.ssrLoadModule('/src/app/App.tsx') as typeof import('../src/app/App.tsx');
    for (const path of ['/buildings', '/admin/buildings']) {
      const initial = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [path] }, createElement(App)));
      assert.match(initial, /로그인 상태 확인 중/);
      assert.doesNotMatch(initial, /name="q"|새 건물 등록/);
    }
  } finally {
    if (previousTimeZone === undefined) delete process.env.TZ;
    else process.env.TZ = previousTimeZone;
    controller.dispose();
    await vite.close();
  }
});
