import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

test(
  'shared input labels and descriptions and reusable empty-state content render',
  async () => {
    const vite = await createServer({
      configFile: false,
      appType: 'custom',
      server: { middlewareMode: true, ws: false, watch: null },
    });
    try {
      const { Input } = await vite.ssrLoadModule('/src/shared/ui/Input.tsx') as typeof import('../src/shared/ui/Input.tsx');
      const { Feedback } = await vite.ssrLoadModule('/src/shared/ui/Feedback.tsx') as typeof import('../src/shared/ui/Feedback.tsx');
      const input = renderToStaticMarkup(createElement(Input, { id: 'sample', label: '이름', error: '이름을 입력하세요', 'aria-describedby': 'help' }));
      const empty = renderToStaticMarkup(createElement(Feedback, { title: '등록된 항목 없음', description: '등록하면 여기에 표시됩니다.' }));

      assert.match(input, /<label for="sample">이름<\/label>/);
      assert.match(input, /<input[^>]*aria-invalid="true"/);
      assert.match(input, /<input[^>]*aria-describedby="help sample-error"/);
      assert.match(input, /id="sample-error"[^>]*>이름을 입력하세요/);
      assert.match(empty, /등록된 항목 없음/);
      assert.match(empty, /등록하면 여기에 표시됩니다/);
    } finally {
      await vite.close();
    }
  }
);
