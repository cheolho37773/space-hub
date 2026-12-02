import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SessionController } from '../src/features/auth/session.ts';
import type { AuthState } from '../src/features/auth/session.ts';
import { OperatingController } from '../src/features/buildings/operating.ts';

function member(): AuthState {
  const now = Date.now();
  return {
    user: { id: 'synthetic', email: 'focus@example.invalid', name: '합성 회원', role: 'MEMBER', status: 'ACTIVE' },
    session: { absoluteExpiresAt: new Date(now + 28800000).toISOString(), idleExpiresAt: new Date(now + 1800000).toISOString() },
    access: 'MEMBER', authenticationMethod: 'PASSWORD', loginMethods: { password: true, google: false },
    assurance: 'PASSWORD_ONLY', passwordChangeRequired: false, passwordChangeExpiresAt: null,
    mfa: { required: false, verified: false, factorState: 'NONE', freshUntil: null, freshnessPolicy: 'RECENT' },
    csrfToken: 'synthetic-focus-token',
  };
}
function deferred() {
  let resolve!: (value: Response) => void;
  const promise = new Promise<Response>(done => { resolve = done; });
  return { promise, resolve };
}

test('UI05 same auth preserves immutable snapshots/subscribers and deduplicates pending focus checks', async () => {
  const old = member(), pending = deferred();
  let calls = 0, notifications = 0, deadlines = 0;
  const controller = new SessionController(async () => { calls++; return pending.promise; });
  controller.acceptAuth(old);
  const view = controller.getSnapshot(), auth = view.auth;
  controller.subscribe(() => notifications++);
  controller.subscribeDeadline(() => deadlines++);
  const first = controller.revalidateInBackground();
  const second = controller.revalidateInBackground();
  assert.equal(first, second);
  assert.equal(controller.getSnapshot(), view);
  assert.equal(calls, 1);
  const later = structuredClone(old);
  later.session!.idleExpiresAt = new Date(Date.now() + 2400000).toISOString();
  pending.resolve(Response.json(later));
  await first;
  assert.equal(controller.getSnapshot(), view);
  assert.equal(controller.getSnapshot().auth, auth);
  assert.equal(auth!.session!.idleExpiresAt, old.session!.idleExpiresAt);
  assert.equal(controller.getSessionDeadline(), Date.parse(later.session!.idleExpiresAt));
  assert.equal(notifications, 0);
  assert.equal(deadlines, 1);
  controller.dispose();
});

test('UI05 shortened idle metadata re-arms deadline without extending absolute lifetime', async () => {
  const before = member(), after = structuredClone(before);
  after.session!.idleExpiresAt = new Date(Date.now() + 60000).toISOString();
  const controller = new SessionController(async () => Response.json(after));
  controller.acceptAuth(before);
  let observed: number | null = null;
  controller.subscribeDeadline(() => { observed = controller.getSessionDeadline(); });
  await controller.revalidateInBackground();
  assert.equal(observed, Date.parse(after.session!.idleExpiresAt));
  after.session!.idleExpiresAt = new Date(Date.parse(after.session!.absoluteExpiresAt) + 1).toISOString();
  await controller.revalidateInBackground();
  assert.equal(controller.getSnapshot().auth, null);
  assert.equal(controller.getSnapshot().ready, false);
  controller.dispose();
});

test('UI05 identity/permission/CSRF/absolute deadline changes invalidate resource state', async () => {
  const before = member();
  for (const changed of [
    { ...before, user: { ...before.user!, id: 'other' } },
    { ...before, user: { ...before.user!, status: 'PENDING' as const }, access: 'SELF_ONLY' as const },
    { ...before, csrfToken: 'different-synthetic-token' },
    { ...before, session: { ...before.session!, absoluteExpiresAt: new Date(Date.now() + 27000000).toISOString() } },
    { ...before, user: { ...before.user!, role: 'SUPER_ADMIN' as const },
      assurance: 'PASSWORD_TOTP' as const,
      mfa: { required: true, verified: true, factorState: 'ACTIVE' as const, freshnessPolicy: 'RECENT' as const,
        freshUntil: new Date(Date.now() + 300000).toISOString() } },
  ]) {
    const controller = new SessionController(async () => Response.json(changed));
    controller.acceptAuth(before);
    const view = controller.getSnapshot();
    let notifications = 0;
    controller.subscribe(() => notifications++);
    await controller.revalidateInBackground();
    assert.notEqual(controller.getSnapshot(), view);
    assert.equal(notifications, 1);
    assert.deepEqual(controller.getSnapshot().auth!.user, changed.user);
    controller.dispose();
  }
});

test('UI05 anonymous, invalid response and transport failure retain fail-closed behavior', async () => {
  const anonymous: AuthState = { ...member(), user: null, session: null, access: 'ANONYMOUS', authenticationMethod: null,
    assurance: 'NONE', loginMethods: { password: false, google: false } };
  for (const transport of [
    async () => Response.json(anonymous),
    async () => Response.json({ user: 'invalid' }),
    async () => Response.json({ error: { code: 'SESSION_INVALID' } }, { status: 401 }),
    async () => { throw new Error('synthetic transport failure'); },
  ]) {
    const controller = new SessionController(transport);
    controller.acceptAuth(member());
    await controller.revalidateInBackground();
    assert.equal(controller.getSnapshot().auth?.user ?? null, null);
    controller.dispose();
  }
});

test('UI05 late background replies cannot undo explicit auth/logout/forced-refresh/dispose', async () => {
  for (const action of ['auth', 'logout', 'refresh', 'dispose']) {
    const old = member(), pending = deferred();
    let signal: AbortSignal | null | undefined;
    let first = true;
    const anonymous: AuthState = { ...old, user: null, session: null, access: 'ANONYMOUS', authenticationMethod: null,
      assurance: 'NONE', loginMethods: { password: false, google: false } };
    const controller = new SessionController(async (_path, init) => {
      if (first) { first = false; signal = init.signal; return pending.promise; }
      return init.method === 'POST' ? new Response(null, { status: 204 }) : Response.json(anonymous);
    });
    controller.acceptAuth(old);
    const check = controller.revalidateInBackground();
    if (action === 'auth') controller.acceptAuth({ ...old, user: { ...old.user!, id: 'new' } });
    if (action === 'logout') await controller.logout();
    if (action === 'refresh') await controller.refresh(true);
    if (action === 'dispose') controller.dispose();
    const expected = controller.getSnapshot();
    assert.equal(signal?.aborted, true);
    pending.resolve(Response.json(old));
    await check;
    assert.equal(controller.getSnapshot(), expected);
    controller.dispose();
  }
});

test('UI05 valid background response does not dispose F22 selection/draft subscribers', async () => {
  const auth = member();
  auth.user!.role = 'SUPER_ADMIN';
  auth.assurance = 'PASSWORD_TOTP';
  auth.mfa = { required: true, verified: true, factorState: 'ACTIVE', freshnessPolicy: 'RECENT', freshUntil: new Date(Date.now() + 300000).toISOString() };
  const session = new SessionController(async () => Response.json(auth));
  session.acceptAuth(auth);
  const id = '11111111-1111-4111-8111-111111111111';
  const policy = { scope: 'BUILDING', targetId: id, timeZone: 'Asia/Seoul', version: 1, mode: 'WEEKLY', windows: [], buildingPolicy: { version: 1, windows: [] } };
  const operating = new OperatingController(session, { scope: 'BUILDING', buildingId: id, targetId: id }, true, () => {}, async path => {
    const date = new URL(path, 'http://synthetic.invalid').searchParams.get('from');
    return Response.json(path.endsWith('/operating-policy') ? policy : path.includes('/closures?')
      ? { version: 1, from: date, to: date, dates: [] }
      : { timeZone: 'Asia/Seoul', buildingVersion: 1, policyVersion: 1, days: [{ date, intervals: [], reason: 'OUTSIDE_HOURS' }] });
  });
  await operating.load();
  operating.edit();
  const view = operating.getSnapshot();
  assert.ok(view.draft);
  await session.revalidateInBackground();
  assert.equal(operating.getSnapshot(), view);
  await session.refresh(true);
  assert.equal(operating.getSnapshot().draft, null);
  operating.dispose();
  session.dispose();
});
