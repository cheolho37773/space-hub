import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { createServer } from 'vite';
import { PAGE_TITLES } from '../src/app/page-title.ts';

test('UI16 phone tabs link to real pages and mark only the current one', async () => {
  const vite = await createServer({ configFile: false, appType: 'custom', server: { middlewareMode: true, ws: false, watch: null } });
  try {
    const { BottomTabs } = await vite.ssrLoadModule('/src/app/BottomTabs.tsx') as typeof import('../src/app/BottomTabs.tsx');
    const at = (path: string) => renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [path] }, createElement(BottomTabs)));
    const links = [...at('/').matchAll(/href="([^"]+)"/g)].map(match => match[1]!);

    assert.deepEqual(links, ['/', '/timetable', '/my-reservations', '/buildings']);
    for (const link of links) {
      assert.ok(PAGE_TITLES[link], link);
      const current = [...at(link).matchAll(/<a[^>]*aria-current="page"[^>]*>/g)];
      assert.equal(current.length, 1, link);
      assert.ok(current[0]![0].includes(`href="${link}"`), link);
    }
    assert.doesNotMatch(at('/admin/members'), /aria-current/);
  } finally {
    await vite.close();
  }
});
