import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { createServer } from 'vite';

test(
  'MFA OTP preserves leading zero, accessible one-time-code input and anonymous security routes reveal no secret',
  async () => {
    const vite = await createServer({ configFile: false, appType: 'custom', server: { middlewareMode: true, ws: false, watch: null } });
    try {
      const { Otp } = await vite.ssrLoadModule('/src/features/auth/MfaPages.tsx') as typeof import('../src/features/auth/MfaPages.tsx');
      const markup = renderToStaticMarkup(createElement(Otp, { value: '012345', onChange: () => {}, disabled: false }));
      assert.match(markup, /<label[^>]*>인증 앱의 6자리 번호<\/label>/);
      assert.match(markup, /<input[^>]*type="text"/);
      assert.match(markup, /<input[^>]*inputMode="numeric"/);
      assert.match(markup, /<input[^>]*autoComplete="one-time-code"/);
      assert.match(markup, /<input[^>]*pattern="\[0-9\]\{6\}"/);
      assert.match(markup, /<input[^>]*value="012345"/);
      const { App } = await vite.ssrLoadModule('/src/app/App.tsx') as typeof import('../src/app/App.tsx');
      for (const path of ['/security/mfa', '/security/mfa/recover', '/security/recovery-codes']) {
        const page = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [path] }, createElement(App)));
        assert.match(page, /로그인 상태 확인 중/);
        assert.doesNotMatch(page, /otpauth:|data:image|<ol|name="grant"|name="recoveryCode"/);
      }
    } finally {
      await vite.close();
    }
  }
);
