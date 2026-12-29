import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { createServer } from 'vite';

test(
  'signup route exposes optional department, linked labels and new-password autocomplete with local notice',
  async () => {
    const vite = await createServer({ configFile: false, appType: 'custom', server: { middlewareMode: true, ws: false, watch: null } });
    try {
      const { App } = await vite.ssrLoadModule('/src/app/App.tsx') as typeof import('../src/app/App.tsx');
      function render(path: string) {
        return renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [path] }, createElement(App)));
      }
      const markup = render('/signup');
      assert.match(markup, /<h1>회원가입<\/h1>/);
      for (const label of ['이메일', '이름', '비밀번호', '비밀번호 확인']) assert.match(markup, new RegExp(`<label[^>]*>${label}<\\/label>`));
      assert.match(markup, /<label[^>]*>부서 \(선택\)<\/label>/);
      assert.match(markup, /<input[^>]*autoComplete="username"/);
      assert.match(markup, /<input[^>]*autoComplete="name"/);
      assert.match(markup, /<input[^>]*autoComplete="organization"/);
      assert.match(markup, /<input[^>]*autoComplete="new-password"/);
      const department = markup.match(/<input[^>]*name="department"[^>]*>/)?.[0];
      assert.ok(department);
      assert.doesNotMatch(department, /required/);
      assert.match(markup, /합성 정보만 입력/);
      assert.match(markup, /local-signup-v1/);
      assert.match(markup, /승인은 이메일 소유 인증을 대신하지 않습니다/);
      assert.doesNotMatch(markup, /type="checkbox"|메일을 발송했습니다/);
      assert.match(markup, /Google로 계속하기/);
      const direct = render('/signup-complete');
      assert.match(direct, /계정 생성이나 신청 완료가 확인되지는 않습니다/);
      assert.doesNotMatch(direct, /가입 신청이 접수되었습니다/);
      assert.match(render('/login'), /href="\/signup"/);
    } finally {
      await vite.close();
    }
  }
);
