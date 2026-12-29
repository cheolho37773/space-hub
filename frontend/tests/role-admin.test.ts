import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SessionController } from '../src/features/auth/session.ts';
import type { AuthState, AuthTransport } from '../src/features/auth/session.ts';
import { MembersController } from '../src/features/member-admin/members.ts';
import type { MemberDetail, RoleEvent } from '../src/features/member-admin/members.ts';

const id = '55555555-5555-4555-8555-555555555555';
const detail: MemberDetail = {
  id,
  name: '합성 권한 대상',
  email: 'synthetic-role@example.invalid',
  department: null,
  status: 'ACTIVE',
  role: 'MEMBER',
  createdAt: '2026-11-19T00:00:00Z',
  statusVersion: 4,
  allowedActions: ['SUSPEND'],
  restrictionCode: null,
  suspensionOrigin: 'NOT_SUSPENDED',
  allowedRoleChanges: ['SUPER_ADMIN'],
  roleRestrictionCode: null,
};
const admin: AuthState = {
  user: {
    id: '66666666-6666-4666-8666-666666666666',
    name: '합성 운영자',
    email: 'synthetic-admin@example.invalid',
    role: 'SUPER_ADMIN',
    status: 'ACTIVE',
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
  csrfToken: 'synthetic-role-csrf',
};
const roleEvent: RoleEvent = {
  id,
  action: 'GRANTED',
  previousRole: 'MEMBER',
  nextRole: 'SUPER_ADMIN',
  memberStatusAtChange: 'ACTIVE',
  previousVersion: 4,
  nextVersion: 5,
  reason: '합성 권한 사유',
  actor: { id: admin.user!.id, name: '합성 운영자' },
  createdAt: '2026-11-19T00:00:00Z',
};

async function setup(transport: AuthTransport, auth = admin) {
  const session = new SessionController(async () => Response.json(auth));
  await session.refresh();
  assert.ok(session.getSnapshot().auth?.mfa.verified, 'valid ACTIVE admin MFA fixture required');
  return { session, controller: new MembersController(session, transport) };
}

function response(path: string, member = detail) {
  return Response.json(path.includes('/status-history')
    ? { items: [], nextCursor: null, originKnown: true }
    : { member });
}

test('role history is explicitly loaded, paginated and discarded on another selection', async () => {
  const paths: string[] = [];
  const { controller } = await setup(async function (this: unknown, path, init) {
    assert.equal(this, undefined);
    assert.equal(init.credentials, 'same-origin');
    assert.equal(init.cache, 'no-store');
    assert.ok(init.signal);
    paths.push(path);
    if (path.includes('/role-history')) {
      assert.equal(init.method, undefined);
      return Response.json({ items: [roleEvent], nextCursor: paths.length === 3 ? 'opaque-role-cursor' : null });
    }
    return response(path);
  });
  await controller.select(id);
  assert.equal(paths.length, 2);
  assert.equal(controller.getSnapshot().roleHistory, null);
  await controller.loadRoleHistory();
  assert.equal(controller.getSnapshot().roleHistory?.items.length, 1);
  await controller.loadRoleHistory(true);
  assert.match(paths.at(-1)!, /role-history\?limit=20&cursor=opaque-role-cursor$/);
  assert.equal(controller.getSnapshot().roleHistory?.items.length, 2);
  await controller.select(id);
  assert.equal(controller.getSnapshot().roleHistory, null);
  controller.dispose();
});

test('grant and revoke submit exact role/version/normalized reason with single POST and no eager role history', async () => {
  for (const role of ['SUPER_ADMIN', 'MEMBER'] as const) {
    let posts = 0;
    let roleReads = 0;
    let complete!: (value: Response) => void;
    const initial: MemberDetail = {
      ...detail,
      role: role === 'SUPER_ADMIN' ? 'MEMBER' : 'SUPER_ADMIN',
      allowedRoleChanges: [role],
    };
    const changed: MemberDetail = {
      ...initial, role, statusVersion: 5,
      allowedRoleChanges: [role === 'SUPER_ADMIN' ? 'MEMBER' : 'SUPER_ADMIN'],
    };
    const { controller } = await setup(async (path, init) => {
      if (path.includes('/role-history')) ++roleReads;
      if (init.method !== 'POST') return response(path, posts ? changed : initial);
      ++posts;
      assert.equal(path, `/api/admin/members/${id}/role`);
      assert.equal((init.headers as Record<string, string>)['X-CSRF-Token'], 'synthetic-role-csrf');
      assert.deepEqual(JSON.parse(String(init.body)), {
        expectedVersion: 4, role, reason: '합성\n권한 사유',
      });
      return new Promise<Response>((resolve) => { complete = resolve; });
    });
    await controller.select(id);
    const pending = controller.changeRole(role, ' 합성\r\n권한 사유 ');
    assert.equal(await controller.changeRole(role, '중복'), false);
    complete(Response.json({ member: changed }));
    assert.equal(await pending, true);
    assert.equal(posts, 1);
    assert.equal(roleReads, 0);
    assert.equal(controller.getSnapshot().selected?.statusVersion, 5);
    assert.equal(controller.getSnapshot().selected?.role, role);
    assert.match(controller.getSnapshot().message, role === 'SUPER_ADMIN' ? /새 로그인 후 인증 앱/ : /기존 관리 세션은 종료/);
    controller.dispose();
  }
});

test('already opened role history is refreshed after successful change', async () => {
  let posts = 0;
  let roleReads = 0;
  const changed: MemberDetail = { ...detail, role: 'SUPER_ADMIN', statusVersion: 5, allowedRoleChanges: ['MEMBER'] };
  const { controller } = await setup(async (path, init) => {
    if (path.includes('/role-history')) {
      ++roleReads;
      return Response.json({ items: posts ? [roleEvent] : [], nextCursor: null });
    }
    if (init.method === 'POST') {
      ++posts;
      return Response.json({ member: changed });
    }
    return response(path, posts ? changed : detail);
  });
  await controller.select(id);
  await controller.loadRoleHistory();
  assert.equal(await controller.changeRole('SUPER_ADMIN', '합성 사유'), true);
  assert.equal(roleReads, 2);
  assert.equal(controller.getSnapshot().roleHistory?.items.length, 1);
  controller.dispose();
});

test('role conflict and uncertain delivery read latest detail without replaying the POST', async () => {
  for (const conflict of [true, false]) {
    let posts = 0;
    let reads = 0;
    const { controller } = await setup(async (path, init) => {
      if (init.method !== 'POST') {
        ++reads;
        return response(path);
      }
      ++posts;
      if (conflict) return Response.json({ error: { code: 'MEMBER_ROLE_CONFLICT' } }, { status: 409 });
      throw new Error('private role failure');
    });
    await controller.select(id);
    assert.equal(await controller.changeRole('SUPER_ADMIN', '합성 사유'), false);
    assert.equal(posts, 1);
    assert.equal(reads, 4);
    assert.match(controller.getSnapshot().message, /최신/);
    assert.doesNotMatch(controller.getSnapshot().message, /private role failure/);
    controller.dispose();
  }
});

test('self, inactive, unsupported and stale-fresh role actions cannot send a POST', async () => {
  for (const restricted of [
    { ...detail, id: admin.user!.id },
    { ...detail, status: 'SUSPENDED' as const, allowedRoleChanges: [], roleRestrictionCode: 'MEMBER_STATE_INVALID' },
    { ...detail, allowedRoleChanges: [], roleRestrictionCode: 'ADMIN_LOGIN_METHOD_UNSUPPORTED' },
    { ...detail, role: 'SUPER_ADMIN' as const, allowedRoleChanges: [], roleRestrictionCode: 'LAST_ADMIN_PROTECTED' },
  ]) {
    let posts = 0;
    const { controller } = await setup(async (path, init) => {
      if (init.method === 'POST') ++posts;
      return response(path, restricted);
    });
    await controller.select(restricted.id);
    assert.equal(await controller.changeRole('SUPER_ADMIN', '합성 사유'), false);
    assert.equal(posts, 0);
    controller.dispose();
  }
  const { controller } = await setup(async (path) => response(path), {
    ...admin, mfa: { ...admin.mfa, freshUntil: '2020-01-01T00:00:00Z' },
  });
  await controller.select(id);
  assert.equal(await controller.changeRole('SUPER_ADMIN', '합성 사유'), false);
  assert.match(controller.getSnapshot().message, /추가 인증의 유효 상태/);
  controller.dispose();
});

test('account change aborts in-flight role mutation and discards late success', async () => {
  let complete!: (value: Response) => void;
  let signal: AbortSignal | null | undefined;
  const { controller, session } = await setup(async (path, init) => {
    if (init.method !== 'POST') return response(path);
    signal = init.signal;
    return new Promise<Response>((resolve) => { complete = resolve; });
  });
  await controller.select(id);
  const pending = controller.changeRole('SUPER_ADMIN', '합성 사유');
  session.acceptAuth({ ...admin, user: { ...admin.user!, id } });
  assert.equal(signal?.aborted, true);
  complete(Response.json({ member: { ...detail, role: 'SUPER_ADMIN', statusVersion: 5 } }));
  assert.equal(await pending, false);
  assert.equal(controller.getSnapshot().selected, null);
  assert.equal(controller.getSnapshot().roleHistory, null);
  controller.dispose();
});
