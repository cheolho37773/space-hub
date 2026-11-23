import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { parseAuth } from '../src/features/auth/session.ts';
import { parseMfaSecurity, needsMfa } from '../src/features/auth/mfa.ts';
import { isFresh } from '../src/features/membership/review.ts';

const absolute = '2030-01-01T08:00:00Z';
const recent = '2030-01-01T00:05:00Z';
const auth = {
  user: {
    id: 'synthetic-dev01',
    email: 'dev01@example.invalid',
    name: '합성 운영자',
    status: 'ACTIVE',
    role: 'SUPER_ADMIN',
  },
  session: { absoluteExpiresAt: absolute, idleExpiresAt: '2030-01-01T00:30:00Z' },
  access: 'MEMBER', authenticationMethod: 'PASSWORD' as const, loginMethods: { password: true, google: false },
  passwordChangeRequired: false,
  passwordChangeExpiresAt: null,
  assurance: 'PASSWORD_TOTP',
  csrfToken: 'synthetic-dev01-csrf',
  mfa: { required: true, factorState: 'ACTIVE', verified: true, freshUntil: recent },
};
const summary = { factorState: 'ACTIVE', recoveryCodesRemaining: 7, freshUntil: recent };

function development(freshUntil: string | null = absolute) {
  return {
    ...auth,
    mfa: { ...auth.mfa, freshnessPolicy: 'DEV_SESSION', freshUntil },
  };
}

test('DEV01 decoders normalize only omitted policy and validate development session expiry by instant', () => {
  assert.equal(parseAuth(auth).mfa.freshnessPolicy, 'RECENT');
  assert.equal(Object.hasOwn(auth.mfa, 'freshnessPolicy'), false);
  assert.equal(parseMfaSecurity(summary).freshnessPolicy, 'RECENT');
  assert.equal(parseAuth(development()).mfa.freshnessPolicy, 'DEV_SESSION');
  assert.doesNotThrow(() => parseAuth(development('2030-01-01T17:00:00+09:00')));
  assert.throws(() => parseAuth(development(recent)));
  assert.throws(() => parseAuth(development(null)));
  for (const freshnessPolicy of [null, undefined, true, 1, 'UNKNOWN', {}]) {
    assert.throws(() => parseAuth({ ...auth, mfa: { ...auth.mfa, freshnessPolicy } }));
    assert.throws(() => parseMfaSecurity({ ...summary, freshnessPolicy }));
  }
  // A standalone security response has no session expiry to compare against.
  assert.equal(parseMfaSecurity({ ...summary, freshnessPolicy: 'DEV_SESSION' }).freshUntil, recent);
});

test('DEV01 freshness still expires at the server time and never grants verification to password/recovery sessions', () => {
  const normal = parseAuth(auth);
  const dev = parseAuth(development());
  assert.equal(isFresh(normal, Date.parse(recent) - 1), true);
  assert.equal(isFresh(normal, Date.parse(recent)), false);
  assert.equal(isFresh(dev, Date.parse(recent) + 1), true);
  assert.equal(isFresh(dev, Date.parse(absolute)), false);
  for (const assurance of ['PASSWORD_ONLY', 'RECOVERY_ONLY']) {
    const unverified = parseAuth({
      ...auth,
      assurance,
      mfa: {
        ...auth.mfa,
        freshnessPolicy: 'DEV_SESSION',
        verified: false,
        freshUntil: null,
        factorState: assurance === 'RECOVERY_ONLY' ? 'RECOVERY_REQUIRED' : 'ACTIVE',
      },
    });
    assert.equal(needsMfa(unverified), true);
    assert.equal(isFresh(unverified, Date.parse(recent)), false);
  }
});

test('DEV01 verified UI hides only repeated reauthentication and preserves recovery count and protected task disclosure', async () => {
  const vite = await createServer({
    configFile: false,
    appType: 'custom',
    cacheDir: '.cache/dev01/ssr',
    server: { middlewareMode: true, ws: false, watch: null },
  });

  try {
    const pages = await vite.ssrLoadModule('/src/features/auth/MfaPages.tsx') as
      typeof import('../src/features/auth/MfaPages.tsx');
    function render(policy: 'RECENT' | 'DEV_SESSION') {
      return renderToStaticMarkup(createElement(pages.VerifiedMfaContent, {
        policy,
        fresh: true,
        recoveryCodesRemaining: 7,
        children: createElement('form', { 'aria-label': '중요 작업 재인증' }),
      }));
    }
    const normal = render('RECENT');
    assert.match(normal, /5분/);
    assert.match(normal, /<form[^>]*aria-label="중요 작업 재인증"/);
    assert.doesNotMatch(normal, /개발용:/);
    const dev = render('DEV_SESSION');
    assert.match(dev, /개발용: 현재 로그인 세션 동안 추가 인증 유지/);
    assert.match(dev, /남은 복구 코드:.*7개/);
    assert.doesNotMatch(dev, /<form|5분/);
    const closed = renderToStaticMarkup(createElement(pages.SecurityOperation, {
      title: '인증 기기 교체',
      description: '기기 교체 증명 유지',
      children: createElement('input', { type: 'password', name: 'private-proof' }),
    }));
    assert.match(closed, /aria-expanded="false"/);
    assert.doesNotMatch(closed, /private-proof/);
  } finally {
    await vite.close();
  }
});
