import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { createServer } from 'vite';
import type { AuthState } from '../src/features/auth/session.ts';

const member: AuthState = {
  user: { id: 'synthetic-member', name: '긴 합성 회원 이름', email: 'synthetic@example.invalid', status: 'ACTIVE', role: 'MEMBER' },
  session: { absoluteExpiresAt: '2030-01-01T08:00:00Z', idleExpiresAt: '2030-01-01T00:30:00Z' },
  access: 'MEMBER', assurance: 'PASSWORD_ONLY', authenticationMethod: 'PASSWORD',
  loginMethods: { password: true, google: false }, passwordChangeRequired: false, passwordChangeExpiresAt: null,
  mfa: { required: false, verified: false, factorState: 'NONE', freshUntil: null, freshnessPolicy: 'RECENT' },
  csrfToken: 'synthetic-csrf',
};

test('UI02 기존 상태별 계정 링크와 경로 강조를 보존하고 직접 진입은 닫힌 disclosure만 제공한다', async () => {
  const vite = await createServer({
    configFile: false, appType: 'custom', cacheDir: '.cache/ui02/ssr',
    server: { middlewareMode: true, ws: false, watch: null },
  });
  try {
    const pages = await vite.ssrLoadModule('/src/features/navigation/AccountControls.tsx') as
      typeof import('../src/features/navigation/AccountControls.tsx');
    const labels = (auth: AuthState) => pages.accountLinks(auth).map((link) => link.label);
    assert.deepEqual(labels(member), ['내 계정', '내 계정 상태', '로그인 수단 관리', '비밀번호 변경']);
    assert.deepEqual(labels({ ...member, loginMethods: { password: false, google: true } }),
      ['내 계정', '내 계정 상태', '로그인 수단 관리']);
    for (const status of ['PENDING', 'REJECTED'] as const) {
      assert.deepEqual(labels({ ...member, user: { ...member.user!, status }, access: 'SELF_ONLY' }),
        ['내 계정', '내 계정 상태', '비밀번호 변경']);
    }
    assert.deepEqual(labels({ ...member, access: 'PASSWORD_CHANGE_ONLY', passwordChangeRequired: true }),
      ['내 계정 상태', '비밀번호 최초 변경']);
    const admin: AuthState = {
      ...member, user: { ...member.user!, role: 'SUPER_ADMIN' }, assurance: 'PASSWORD_TOTP',
      mfa: { ...member.mfa, required: true, factorState: 'ACTIVE', verified: true, freshUntil: '2030-01-01T00:05:00Z' },
    };
    assert.equal(labels(admin).length, 5);
    assert.deepEqual(labels({ ...admin, assurance: 'RECOVERY_ONLY' }),
      ['내 계정', '내 계정 상태', '비밀번호 변경', '계정 보안']);
    assert.equal(labels({ ...admin, mfa: { ...admin.mfa, verified: false } }).includes('계정 보안'), true);
    for (const path of ['/account', '/account/password', '/security/login-methods/complete', '/security/mfa/recover', '/security/recovery-codes']) {
      assert.equal(pages.accountLinks(admin).filter((link) => pages.accountLinkActive(link, path)).length, 1);
      const links = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [path] },
        createElement(pages.AccountLinks, { auth: admin, pathname: path, onNavigate: () => {}, onLogout: () => {} })));
      assert.equal((links.match(/aria-current="page"/g) || []).length, 1);
      assert.match(links, /href="\/security\/mfa"/);
      assert.equal((links.match(/class="account-menu-logout"/g) || []).length, 1);
      assert.match(links, /<button[^>]*type="button"[^>]*class="account-menu-logout"/);
      assert.ok(links.indexOf('account-logout-section') > links.lastIndexOf('</a>'));
      assert.doesNotMatch(links.slice(links.indexOf('account-menu-logout')), /<a /);

      const markup = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [path] },
        createElement(pages.AccountControls, {
          auth: admin, ready: true, busy: false, logoutUncertain: false, mobileOpen: false,
          onOpen: () => {}, onLogout: () => {},
        })));
      assert.match(markup, /aria-expanded="false"/);
      assert.match(markup, /class="account-popover"[^>]*hidden=""/);
      assert.equal((markup.match(/로그아웃<\/span>/g) || []).length, 0);
      assert.doesNotMatch(markup, /<nav|role="menu"|href=/);
      assert.ok(markup.includes(admin.user!.email));
      assert.doesNotMatch(markup, /account-popover-summary|account-menu-logout|top-logout|<small>/);
    }
    for (const restriction of [{ ready: false }, { busy: true }, { logoutUncertain: true }, { auth: null }]) {
      const hidden = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(pages.AccountControls, {
        auth: admin, ready: true, busy: false, logoutUncertain: false, mobileOpen: false,
        onOpen: () => {}, onLogout: () => {}, ...restriction,
      })));
      assert.equal(hidden, '');
    }
    const { App } = await vite.ssrLoadModule('/src/app/App.tsx') as typeof import('../src/app/App.tsx');
    const page = (path: string) => renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [path] }, createElement(App)));
    assert.match(page('/account'), /로그인 상태 확인 중/);
    assert.match(page('/account'), /현재 라이트 모드/);
    const publicPage = page('/login');
    assert.match(publicPage, /현재 라이트 모드/);
    const themeButton = publicPage.match(/<button[^>]*class="theme-switch"[^>]*>[\s\S]*?<\/button>/)![0];
    assert.match(themeButton, /title="현재 라이트 모드 · 다크 모드로 전환"/);
    assert.match(themeButton, /<svg/);
    assert.doesNotMatch(themeButton, /<span/);
    assert.doesNotMatch(publicPage, /sidebar-account|나의 계정 메뉴|top-logout/);
  } finally {
    await vite.close();
  }
});
