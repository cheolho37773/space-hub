import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SessionController } from '../src/features/auth/session.ts';
import type { AuthState, AuthTransport } from '../src/features/auth/session.ts';
import { MembersController, queryError, statusReasonError } from '../src/features/member-admin/members.ts';
import type { MemberDetail } from '../src/features/member-admin/members.ts';

const id = '33333333-3333-4333-8333-333333333333';
const detail: MemberDetail = {
  id,
  name: '합성 회원',
  email: 'synthetic@example.invalid',
  department: null,
  status: 'ACTIVE',
  role: 'MEMBER',
  createdAt: '2026-11-19T00:00:00Z',
  statusVersion: 7,
  allowedActions: ['SUSPEND'],
  restrictionCode: null,
  suspensionOrigin: 'NOT_SUSPENDED',
  allowedRoleChanges: ['SUPER_ADMIN'],
  roleRestrictionCode: null,
};
const admin: AuthState = {
  user: {
    id: '44444444-4444-4444-8444-444444444444',
    email: 'admin@example.invalid',
    name: '합성 운영자',
    status: 'ACTIVE',
    role: 'SUPER_ADMIN',
  },
  session: {
    absoluteExpiresAt: '2030-01-01T08:00:00Z',
    idleExpiresAt: '2030-01-01T00:30:00Z',
  },
  access: 'MEMBER', authenticationMethod: 'PASSWORD' as const, loginMethods: { password: true, google: false },
  passwordChangeRequired: false,
  passwordChangeExpiresAt: null,
  assurance: 'PASSWORD_TOTP',
  mfa: { freshnessPolicy: 'RECENT' as const, required: true, factorState: 'ACTIVE', verified: true, freshUntil: '2030-01-01T00:05:00Z' },
  csrfToken: 'synthetic-csrf',
};

async function setup(transport: AuthTransport, auth = admin) {
  const session = new SessionController(async () => Response.json(auth));
  await session.refresh();
  assert.ok(session.getSnapshot().auth?.user, 'fixture must pass the real session decoder');
  const controller = new MembersController(session, transport);
  return { session, controller };
}

function response(path: string, member = detail) {
  return Response.json(path.includes('/status-history')
    ? { items: [], nextCursor: null, originKnown: true }
    : { member });
}

test('search and reason code point/control/surrogate boundaries preserve literal wildcard input', () => {
  assert.equal(queryError(''), null);
  assert.equal(queryError('  %_  '), null);
  assert.ok(queryError('a'));
  assert.equal(queryError('😀'.repeat(254)), null);
  assert.ok(queryError('😀'.repeat(255)));
  assert.ok(queryError('aa\n'));
  assert.ok(queryError('\uD800a'));
  assert.equal(statusReasonError('😀'.repeat(500)), null);
  assert.ok(statusReasonError('😀'.repeat(501)));
  assert.ok(statusReasonError('  '));
  assert.ok(statusReasonError('a\uD800'));
  assert.ok(statusReasonError('a\u0000'));
  assert.equal(statusReasonError('a\r\nb'), null);
});

test('search uses exact POST body/CSRF and native-style plain transport with no-store/abort', async () => {
  let calls = 0;
  const { controller } = await setup(async function (this: unknown, path, init) {
    assert.equal(this, undefined);
    ++calls;
    assert.equal(path, '/api/admin/members/search');
    assert.equal(init.method, 'POST');
    assert.equal(init.credentials, 'same-origin');
    assert.equal(init.cache, 'no-store');
    assert.ok(init.signal);
    assert.equal((init.headers as Record<string, string>)['X-CSRF-Token'], 'synthetic-csrf');
    assert.deepEqual(JSON.parse(String(init.body)), {
      q: '%_合成', status: 'ACTIVE', role: 'MEMBER', limit: 20,
      ...(calls === 2 ? { cursor: 'opaque-cursor' } : {}),
    });
    return Response.json({ items: [detail], nextCursor: calls === 1 ? 'opaque-cursor' : null });
  });
  const filters = { q: ' %_合成 ', status: 'ACTIVE', role: 'MEMBER' } as const;
  await controller.search(filters);
  await controller.search(filters, true);
  assert.equal(calls, 2);
  assert.equal(controller.getSnapshot().list?.items.length, 2);
  controller.dispose();
});

test('state mutation sends statusVersion and normalized reason once, blocks duplicate and reads latest history', async () => {
  let posts = 0;
  let complete!: (value: Response) => void;
  const changed: MemberDetail = {
    ...detail, status: 'SUSPENDED', statusVersion: 8,
    allowedActions: ['REACTIVATE'], suspensionOrigin: 'F09',
  };
  const { controller } = await setup(async (path, init) => {
    if (init.method !== 'POST') return response(path, posts ? changed : detail);
    ++posts;
    assert.equal(path, `/api/admin/members/${id}/suspend`);
    assert.deepEqual(JSON.parse(String(init.body)), { expectedVersion: 7, reason: '합성\n사유' });
    return new Promise<Response>((resolve) => { complete = resolve; });
  });
  await controller.select(id);
  const pending = controller.change('SUSPEND', ' 합성\r\n사유 ');
  assert.equal(await controller.change('SUSPEND', '중복 사유'), false);
  complete(Response.json({ member: changed }));
  assert.equal(await pending, true);
  assert.equal(posts, 1);
  assert.equal(controller.getSnapshot().selected?.statusVersion, 8);
  assert.match(controller.getSnapshot().message, /이용을 정지했습니다/);
  controller.dispose();
});

test('409 and lost responses only refresh current detail; no mutation replay or unsafe messages', async () => {
  for (const conflict of [true, false]) {
    let posts = 0;
    let reads = 0;
    const { controller } = await setup(async (path, init) => {
      if (init.method !== 'POST') {
        ++reads;
        return response(path);
      }
      ++posts;
      if (conflict) return Response.json({ error: { code: 'MEMBER_STATUS_CONFLICT' } }, { status: 409 });
      throw new Error('private failure text');
    });
    await controller.select(id);
    assert.equal(await controller.change('SUSPEND', '합성 사유'), false);
    assert.equal(posts, 1);
    assert.equal(reads, 4);
    assert.doesNotMatch(controller.getSnapshot().message, /private failure text/);
    assert.match(controller.getSnapshot().message, /최신 상태/);
    controller.dispose();
  }
});

test('fresh and allowedActions restrictions prevent outgoing mutations', async () => {
  let posts = 0;
  const { controller } = await setup(async (path, init) => {
    if (init.method === 'POST') ++posts;
    return response(path);
  }, { ...admin, mfa: { ...admin.mfa, freshUntil: '2020-01-01T00:00:00Z' } });
  await controller.select(id);
  assert.equal(await controller.change('SUSPEND', '합성'), false);
  assert.equal(posts, 0);
  assert.match(controller.getSnapshot().message, /추가 인증의 유효 상태/);
  controller.dispose();

  const restricted = await setup(async (path) => response(path, {
    ...detail, allowedActions: [], restrictionCode: 'SELF_SUSPENSION_FORBIDDEN',
  }));
  await restricted.controller.select(id);
  assert.equal(await restricted.controller.change('SUSPEND', '합성'), false);
  restricted.controller.dispose();
});

test('account replacement aborts and discards old late 401 without refreshing the newer identity', async () => {
  const pending: Array<(value: Response) => void> = [];
  let signal: AbortSignal | null | undefined;
  const { controller, session } = await setup(async (_path, init) => {
    signal = init.signal;
    return new Promise<Response>((resolve) => { pending.push(resolve); });
  });
  const selecting = controller.select(id);
  const next = {
    ...admin,
    user: { ...admin.user!, id, name: '다른 합성 운영자' },
  };
  session.acceptAuth(next);
  assert.equal(signal?.aborted, true);
  pending[0]!(Response.json({ error: { code: 'SESSION_INVALID' } }, { status: 401 }));
  pending[1]!(response('/status-history'));
  await selecting;
  assert.equal(session.getSnapshot().auth?.user?.id, id);
  assert.equal(controller.getSnapshot().selected, null);
  assert.equal(controller.getSnapshot().history, null);
  controller.dispose();
});

test('ordinary and recovery sessions never start member administration requests', async () => {
  for (const auth of [
    {
      ...admin,
      user: { ...admin.user!, role: 'MEMBER' as const },
      assurance: 'PASSWORD_ONLY' as const,
      mfa: { freshnessPolicy: 'RECENT' as const, required: false, factorState: 'NONE' as const, verified: false, freshUntil: null },
    },
    {
      ...admin,
      assurance: 'RECOVERY_ONLY' as const,
      mfa: { freshnessPolicy: 'RECENT' as const, required: true, factorState: 'RECOVERY_REQUIRED' as const, verified: false, freshUntil: null },
    },
  ]) {
    let calls = 0;
    const { controller } = await setup(async () => {
      ++calls;
      throw new Error('must not request');
    }, auth);
    await controller.search();
    await controller.select(id);
    assert.equal(calls, 0);
    controller.dispose();
  }
});
