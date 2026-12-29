import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SessionController } from '../src/features/auth/session.ts';
import type { AuthState, AuthTransport } from '../src/features/auth/session.ts';
import { canManage, isFresh, normalizedReason, profileError, reasonError, ReviewController } from '../src/features/membership/review.ts';
import type { AdminApplication } from '../src/features/membership/review.ts';

const id = '11111111-1111-4111-8111-111111111111';
const application: AdminApplication = {
  id,
  round: 1,
  version: 1,
  status: 'PENDING',
  source: 'DIRECT_SIGNUP',
  snapshot: { name: '합성 신청자', department: null },
  submittedAt: '2026-11-19T00:00:00Z',
  importedAt: null,
  sortAt: '2026-11-19T00:00:00Z',
  reviewedAt: null,
  rejectionReason: null,
  legacyDecisionUnknown: false,
  applicant: { id, email: 'synthetic@example.invalid', memberStatus: 'PENDING' },
  reviewer: null,
  canReview: true,
};
const admin: AuthState = {
  user: { id: 'synthetic-admin', email: 'admin@example.invalid', name: '합성 운영자', role: 'SUPER_ADMIN', status: 'ACTIVE' },
  session: { absoluteExpiresAt: '2030-01-01T08:00:00Z', idleExpiresAt: '2030-01-01T00:30:00Z' },
  access: 'MEMBER', authenticationMethod: 'PASSWORD' as const, loginMethods: { password: true, google: false },
  passwordChangeRequired: false,
  passwordChangeExpiresAt: null,
  assurance: 'PASSWORD_TOTP',
  mfa: { freshnessPolicy: 'RECENT' as const, required: true, factorState: 'ACTIVE', verified: true, freshUntil: '2030-01-01T00:05:00Z' },
  csrfToken: 'synthetic-csrf',
};

async function setup(transport: AuthTransport, state = admin) {
  const session = new SessionController(async () => Response.json(state));
  await session.refresh();
  const controller = new ReviewController(session, transport);
  return { controller, session };
}

function getResponse(path: string) {
  return Response.json(path.endsWith('/history?limit=20')
    ? { items: [application], nextCursor: null }
    : { application });
}

test('reason code point boundaries, LF normalization and profile policy', () => {
  assert.equal(reasonError('😀'.repeat(500)), null);
  assert.ok(reasonError('😀'.repeat(501)));
  assert.ok(reasonError('  '));
  assert.ok(reasonError('a\u0000b'));
  assert.ok(reasonError('a\tb'));
  assert.equal(reasonError('a\nb'), null);
  assert.equal(normalizedReason(' a\r\nb '), 'a\nb');
  assert.equal(profileError('합성', '  '), null);
  assert.ok(profileError('', '부서'));
});

test('admin and fresh boundaries exclude ordinary/recovery/unverified sessions', () => {
  assert.equal(canManage(admin), true);
  assert.equal(isFresh(admin, Date.parse(admin.mfa.freshUntil!)), false);
  assert.equal(isFresh(admin, Date.parse(admin.mfa.freshUntil!) - 1), true);
  assert.equal(canManage({ ...admin, assurance: 'RECOVERY_ONLY' }), false);
  assert.equal(canManage({ ...admin, mfa: { ...admin.mfa, verified: false } }), false);
  assert.equal(canManage({ ...admin, user: { ...admin.user!, role: 'MEMBER' } }), false);
});

test('decision uses exact version/CSRF, no-store, single POST and blocks duplicate submission', async () => {
  let posts = 0;
  let finish!: (value: Response) => void;
  const { controller } = await setup(async (path, init) => {
    assert.equal(init.credentials, 'same-origin');
    assert.equal(init.cache, 'no-store');
    assert.ok(init.signal);
    if (init.method !== 'POST') return getResponse(path);
    ++posts;
    assert.equal(path, `/api/admin/membership-applications/${id}/reject`);
    assert.equal((init.headers as Record<string, string>)['X-CSRF-Token'], 'synthetic-csrf');
    assert.deepEqual(JSON.parse(String(init.body)), { expectedVersion: 1, reason: '합성\n사유' });
    return new Promise<Response>((resolve) => { finish = resolve; });
  });
  await controller.select(id);
  const pending = controller.decide('reject', ' 합성\r\n사유 ');
  assert.equal(await controller.decide('reject', '중복'), false);
  finish(Response.json({ application: { ...application, status: 'REJECTED', version: 2, canReview: false }, memberStatus: 'REJECTED' }));
  assert.equal(await pending, true);
  assert.equal(posts, 1);
  assert.equal(controller.getSnapshot().selected?.version, 2);
  controller.dispose();
});

test('409 and uncertain response read latest state and never replay a mutation', async () => {
  for (const conflict of [true, false]) {
    let posts = 0;
    let reads = 0;
    const { controller } = await setup(async (path, init) => {
      if (init.method === 'POST') {
        ++posts;
        if (conflict) return Response.json({ error: { code: 'APPLICATION_CONFLICT' } }, { status: 409 });
        throw new Error('private failure');
      }
      ++reads;
      return getResponse(path);
    });
    await controller.select(id);
    assert.equal(await controller.decide('approve'), false);
    assert.equal(posts, 1);
    assert.equal(reads, 4);
    assert.match(controller.getSnapshot().message, conflict ? /최신 결과/ : /최신 상태/);
    assert.doesNotMatch(controller.getSnapshot().message, /private failure/);
    controller.dispose();
  }
});

test('account replacement aborts detail and discards ignored-abort late responses', async () => {
  const pending: Array<(value: Response) => void> = [];
  let signal: AbortSignal | null | undefined;
  const { controller, session } = await setup(async (_path, init) => {
    signal = init.signal;
    return new Promise<Response>((resolve) => { pending.push(resolve); });
  });
  const selecting = controller.select(id);
  await session.refresh(true);
  assert.equal(signal?.aborted, true);
  pending[0]!(Response.json({ application }));
  pending[1]!(Response.json({ items: [application], nextCursor: null }));
  await selecting;
  assert.equal(controller.getSnapshot().selected, null);
  assert.equal(controller.getSnapshot().history, null);
  controller.dispose();
});

test('late old selection cannot replace the next application', async () => {
  const pending: Array<(value: Response) => void> = [];
  const { controller } = await setup(async () => new Promise<Response>((resolve) => { pending.push(resolve); }));
  const first = controller.select(id);
  const secondId = '22222222-2222-4222-8222-222222222222';
  const second = controller.select(secondId);
  pending[2]!(Response.json({ application: { ...application, id: secondId } }));
  pending[3]!(Response.json({ items: [], nextCursor: null }));
  await second;
  pending[0]!(Response.json({ application }));
  pending[1]!(Response.json({ items: [application], nextCursor: null }));
  await first;
  assert.equal(controller.getSnapshot().selected?.id, secondId);
  controller.dispose();
});

test('resubmit sends only current id/version/name/department and clears session with login notice', async () => {
  let state: AuthState = {
    ...admin,
    user: { ...admin.user!, role: 'MEMBER', status: 'REJECTED' },
    access: 'SELF_ONLY', authenticationMethod: 'PASSWORD' as const, loginMethods: { password: true, google: false },
    passwordChangeRequired: false,
    passwordChangeExpiresAt: null,
    assurance: 'PASSWORD_ONLY',
    mfa: { freshnessPolicy: 'RECENT' as const, required: false, verified: false, factorState: 'NONE', freshUntil: null },
  };
  const session = new SessionController(async () => Response.json(state));
  await session.refresh();
  let posts = 0;
  const controller = new ReviewController(session, async (path, init) => {
    if (init.method === 'POST') {
      ++posts;
      assert.deepEqual(JSON.parse(String(init.body)), { applicationId: id, expectedVersion: 2, name: '새 합성 이름' });
      state = { ...state, user: null, access: 'ANONYMOUS', authenticationMethod: null, loginMethods: { password: false, google: false }, session: null, assurance: 'NONE' };
      return Response.json({ status: 'PENDING', applicationId: id, round: 2, version: 1, nextAction: 'LOGIN' });
    }
    return Response.json(path.includes('/history')
      ? { items: [], nextCursor: null }
      : { memberStatus: 'REJECTED', current: { ...application, status: 'REJECTED', version: 2 }, canResubmit: true });
  });
  await controller.loadSelf();
  assert.equal(await controller.resubmit(' 새 합성 이름 ', '  '), true);
  assert.equal(posts, 1);
  assert.equal(session.getSnapshot().auth?.user, null);
  assert.match(session.getSnapshot().message, /다시 로그인/);
  assert.equal(controller.getSnapshot().self, null);
  controller.dispose();
});

test('pending/rejected missing current fails closed; ordinary user cannot read administration', async () => {
  let reads = 0;
  const { controller } = await setup(async () => {
    ++reads;
    return Response.json(reads === 1
      ? { memberStatus: 'PENDING', current: null, canResubmit: false }
      : { items: [], nextCursor: null });
  }, {
    ...admin,
    access: 'SELF_ONLY', authenticationMethod: 'PASSWORD' as const, loginMethods: { password: true, google: false },
    passwordChangeRequired: false,
    passwordChangeExpiresAt: null,
    assurance: 'PASSWORD_ONLY',
    user: { ...admin.user!, role: 'MEMBER', status: 'PENDING' },
    mfa: { freshnessPolicy: 'RECENT' as const, required: false, factorState: 'NONE', verified: false, freshUntil: null },
  });
  await controller.list();
  assert.equal(reads, 0);
  await controller.loadSelf();
  assert.equal(controller.getSnapshot().self, null);
  assert.match(controller.getSnapshot().message, /확인하지 못했습니다/);
  controller.dispose();
});

test('membership transport invokes native-style fetch without a controller receiver', async () => {
  let reads = 0;
  const { controller } = await setup(async function (this: unknown, _path, init) {
    assert.equal(this, undefined);
    assert.equal(init.credentials, 'same-origin');
    assert.equal(init.cache, 'no-store');
    ++reads;
    return Response.json({ items: [application], nextCursor: null });
  });
  await controller.list();
  assert.equal(reads, 1);
  assert.equal(controller.getSnapshot().message, '');
  assert.equal(controller.getSnapshot().list?.items[0]?.id, id);
  controller.dispose();
});
