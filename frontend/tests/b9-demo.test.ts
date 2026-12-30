import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AuthError, SessionController, authMessage, parseAuth } from '../src/features/auth/session.ts';
import type { AuthState } from '../src/features/auth/session.ts';
import { demoPathClosed, resetText } from '../src/features/demo/demo.ts';

const demo = { nextResetAt: '2026-12-30T06:00:00.000Z' };
const visitor = {
  user: null, session: null, access: 'ANONYMOUS', authenticationMethod: null, loginMethods: { password: false, google: false },
  passwordChangeRequired: false, passwordChangeExpiresAt: null, assurance: 'NONE',
  mfa: { required: false, factorState: 'NONE', verified: false, freshUntil: null, freshnessPolicy: 'DEMO_SESSION' }, csrfToken: 'visitor-csrf', demo
} as AuthState;
const end = '2030-01-01T08:00:00.000Z';
const operator = {
  ...visitor, user: { id: 'guest', email: 'guest-1@guest.example.invalid', name: '게스트 1234', status: 'ACTIVE', role: 'SUPER_ADMIN' },
  session: { absoluteExpiresAt: end, idleExpiresAt: '2030-01-01T00:30:00.000Z' }, access: 'MEMBER', authenticationMethod: 'PASSWORD',
  loginMethods: { password: true, google: false }, assurance: 'PASSWORD_TOTP',
  mfa: { required: true, factorState: 'ACTIVE', verified: true, freshUntil: end, freshnessPolicy: 'DEMO_SESSION' }, csrfToken: 'guest-csrf'
} as AuthState;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('B9 parse: demo marker and session-long confirmation are accepted, malformed ones are not', () => {
  assert.equal(parseAuth(visitor).demo?.nextResetAt, demo.nextResetAt);
  assert.equal(parseAuth(operator).mfa.freshnessPolicy, 'DEMO_SESSION');
  const { demo: _removed, ...live } = visitor;
  assert.equal('demo' in parseAuth(live), false);
  for (const bad of [null, {}, { nextResetAt: 1 }, { nextResetAt: 'soon' }]) assert.throws(() => parseAuth({ ...visitor, demo: bad }));
  assert.throws(() => parseAuth({ ...operator, mfa: { ...operator.mfa, freshUntil: '2030-01-01T07:00:00.000Z' } }));
});

test('B9 enter: one POST with the CSRF token; the guest appears only after the answer', async () => {
  const calls: { path: string; init: RequestInit }[] = [];
  // Like the browser's fetch, this transport fails when it is called as a method.
  const controller = new SessionController(async function (this: unknown, path, init) {
    assert.equal(this, undefined);
    calls.push({ path, init });
    return json(path === '/api/demo/enter' ? operator : visitor);
  });
  assert.equal(await controller.enterDemo('OPERATOR'), false);
  await controller.refresh();
  const entering = controller.enterDemo('OPERATOR');
  assert.deepEqual([controller.getSnapshot().busy, controller.getSnapshot().auth?.user, controller.getSnapshot().auth?.demo], [true, null, demo]);
  assert.equal(await controller.enterDemo('MEMBER'), false);
  assert.equal(await entering, true);
  assert.equal(controller.getSnapshot().auth?.user?.name, '게스트 1234');
  const posts = calls.filter(call => call.init.method === 'POST');
  assert.equal(posts.length, 1);
  assert.equal(posts[0]!.path, '/api/demo/enter');
  assert.equal((posts[0]!.init.headers as Record<string, string>)['X-CSRF-Token'], 'visitor-csrf');
  assert.equal(posts[0]!.init.body, '{"role":"OPERATOR"}');
});

test('B9 enter: limits and a running reset are explained and never retried', async () => {
  for (const [status, code, text] of [[429, 'AUTH_RATE_LIMITED', /잠시 후/], [503, 'SERVICE_NOT_READY', /초기화하고 있습니다/]] as const) {
    let posts = 0;
    const controller = new SessionController(async (path) => {
      if (path !== '/api/demo/enter') return json(visitor);
      posts++;
      return json({ error: { code } }, status);
    });
    await controller.refresh();
    assert.equal(await controller.enterDemo('MEMBER'), false);
    assert.equal(posts, 1);
    assert.match(controller.getSnapshot().message, text);
    assert.equal(controller.getSnapshot().ready, true);
  }
  const live = new SessionController(async () => { const { demo: _removed, ...state } = visitor; return json(state); });
  await live.refresh();
  assert.equal(await live.enterDemo('MEMBER'), false);
  assert.equal(authMessage(new AuthError(403, 'DEMO_DISABLED')), '체험판에서는 사용할 수 없습니다.');
});

test('B9 paths: closed screens exist only on the demo', () => {
  const { demo: _removed, ...live } = operator;
  for (const path of ['/login', '/security/mfa', '/admin/slack', '/account/password', '/auth/google/failed']) {
    assert.equal(demoPathClosed(operator, path), true, path);
    assert.equal(demoPathClosed(live, path), false, path);
    assert.equal(demoPathClosed(null, path), false, path);
  }
  for (const path of ['/', '/timetable', '/admin/buildings', '/admin/members', '/account', '/privacy']) assert.equal(demoPathClosed(operator, path), false, path);
  assert.equal(demoPathClosed(visitor, '/timetable'), true);
  assert.equal(demoPathClosed(visitor, '/'), false);
});

test('B9 reset text: planned time in Seoul, no claim once it has passed', () => {
  assert.equal(resetText(demo.nextResetAt, Date.parse('2026-12-30T05:10:00Z')), '다음 초기화 15:00');
  assert.equal(resetText(demo.nextResetAt, Date.parse('2026-12-30T06:00:00Z')), '곧 초기화됩니다');
});
