import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SessionController } from '../src/features/auth/session.ts';
import type { AuthState, AuthTransport } from '../src/features/auth/session.ts';
import { AccountController, canViewAccount, canWriteAccount, parseAccountProfile, parseAccountSessions } from '../src/features/account/account.ts';
import type { AccountProfile, AccountSession, RevokeTarget } from '../src/features/account/account.ts';

const profile: AccountProfile = {
  email: 'synthetic@example.invalid', name: '합성 회원', department: null, profileVersion: 1,
};
const current: AccountSession = {
  id: '11111111-1111-4111-8111-111111111111', current: true,
  issuedAt: '2030-01-01T00:00:00Z', lastSeenAt: '2030-01-01T00:01:00Z',
  idleExpiresAt: '2030-01-01T00:31:00Z', absoluteExpiresAt: '2030-01-01T08:00:00Z',
  authenticationMethod: 'PASSWORD',
};
const other: AccountSession = {
  ...current, id: '22222222-2222-4222-8222-222222222222', current: false, authenticationMethod: 'GOOGLE',
};
const member: AuthState = {
  user: { id: 'synthetic-member', name: profile.name, email: profile.email, status: 'ACTIVE', role: 'MEMBER' },
  session: { absoluteExpiresAt: current.absoluteExpiresAt, idleExpiresAt: current.idleExpiresAt },
  access: 'MEMBER', assurance: 'PASSWORD_ONLY', authenticationMethod: 'PASSWORD',
  loginMethods: { password: true, google: false }, passwordChangeRequired: false, passwordChangeExpiresAt: null,
  mfa: { required: false, verified: false, factorState: 'NONE', freshUntil: null, freshnessPolicy: 'RECENT' },
  csrfToken: 'synthetic-csrf',
};
const anonymous: AuthState = {
  ...member, user: null, session: null, access: 'ANONYMOUS', assurance: 'NONE',
  authenticationMethod: null, loginMethods: { password: false, google: false },
};
function session(auth: AuthState = member, transport: AuthTransport = async () => Response.json(anonymous)) {
  const value = new SessionController(transport);
  value.acceptAuth(auth);
  return value;
}
function readResponse(path: string, nextProfile = profile, items = [current, other]) {
  return Response.json(path.includes('/profile') ? { profile: nextProfile } : { items, nextCursor: null });
}

test('F16 strict profile/session decoders preserve nullable department and zero-current pages without guessing a current family', () => {
  assert.equal(parseAccountProfile({ profile }).department, null);
  for (const patch of [{ profileVersion: 0 }, { department: undefined }, { email: null }]) {
    assert.throws(() => parseAccountProfile({ profile: { ...profile, ...patch } }));
  }
  const page = parseAccountSessions({ items: [other], nextCursor: 'opaque' });
  assert.equal(page.items[0]!.current, false);
  assert.throws(() => parseAccountSessions({ items: [current, current], nextCursor: null }));
  assert.throws(() => parseAccountSessions({ items: [current, { ...other, current: true }], nextCursor: null }));
  assert.throws(() => parseAccountSessions({ items: [{ ...other, authenticationMethod: 'OTHER' }], nextCursor: null }));
});

test('F16 normal profile PATCH needs only current session/CSRF, sends GET version/null department and readonly auth refresh preserves session deadlines', async () => {
  let latest = profile;
  const authPaths: string[] = [];
  const auth = session(member, async (path, init) => {
    authPaths.push(path);
    assert.equal(init.method === undefined, true);
    return Response.json({ ...member, user: { ...member.user!, name: latest.name } });
  });
  const before = auth.getSnapshot().auth!;
  let patches = 0;
  const controller = new AccountController(auth, async (path, init) => {
    if (init.method === 'PATCH') {
      ++patches;
      const body = JSON.parse(String(init.body));
      assert.deepEqual(Object.keys(body).sort(), ['department', 'expectedVersion', 'name']);
      assert.equal(body.expectedVersion, 1);
      assert.equal(body.department, null);
      assert.equal(new Headers(init.headers).get('X-CSRF-Token') === member.csrfToken, true);
      latest = { ...profile, name: '수정 합성 회원', profileVersion: 2 };
    }
    return readResponse(path, latest);
  });
  await controller.load();
  assert.equal(await controller.saveProfile(' 수정 합성 회원 ', '   '), true);
  assert.equal(patches, 1);
  assert.deepEqual(authPaths, ['/api/auth/session']);
  assert.equal(auth.getSnapshot().auth?.user?.name === latest.name, true);
  assert.deepEqual(auth.getSnapshot().auth?.session, before.session);
  assert.deepEqual(auth.getSnapshot().auth?.mfa, before.mfa);
  assert.equal(controller.getSnapshot().profile, null);
  controller.dispose();
});

test('F16 stale no-op is still sent with expectedVersion, conflicts block resubmit until explicit reread and never replay PATCH', async () => {
  const auth = session();
  let patches = 0;
  let latest = profile;
  const controller = new AccountController(auth, async (path, init) => {
    if (init.method === 'PATCH') {
      ++patches;
      assert.equal(JSON.parse(String(init.body)).expectedVersion, 1);
      latest = { ...profile, profileVersion: 2 };
      return Response.json({ error: { code: 'ACCOUNT_PROFILE_CONFLICT' } }, { status: 409 });
    }
    return readResponse(path, latest);
  });
  await controller.load();
  assert.equal(await controller.saveProfile(profile.name, ''), false);
  assert.equal(controller.getSnapshot().profileConflict, true);
  await controller.saveProfile(profile.name, '');
  assert.equal(patches, 1);
  await controller.load();
  assert.equal(controller.getSnapshot().profile?.profileVersion, 2);
  assert.equal(controller.getSnapshot().profileConflict, false);
  controller.dispose();
});

test('F16 others revocation displays server family count, reloads only session list and preserves current auth/MFA/deadlines', async () => {
  const auth = session();
  const original = auth.getSnapshot().auth;
  let revoked = false;
  const controller = new AccountController(auth, async (path, init) => {
    if (path.endsWith('/revoke-others')) {
      assert.equal(init.method, 'POST');
      assert.equal(init.body === '{}', true);
      revoked = true;
      return Response.json({ revokedCount: 2 });
    }
    return readResponse(path, profile, revoked ? [current] : [current, other]);
  });
  await controller.load();
  assert.equal(await controller.revoke({ kind: 'others' }), 'UPDATED');
  assert.match(controller.getSnapshot().message, /2건/);
  assert.equal(controller.getSnapshot().sessions?.items.length, 1);
  assert.equal(auth.getSnapshot().auth, original);
  controller.dispose();
});

test('F16 DELETE sends no body, 204 is never parsed, and current/all revocation bootstrap to login while another family preserves current auth', async () => {
  const targets: RevokeTarget[] = [
    { kind: 'one', id: other.id }, { kind: 'one', id: current.id }, { kind: 'all' },
  ];
  for (const target of targets) {
    const auth = session();
    const original = auth.getSnapshot().auth;
    let json204 = 0;
    let writes = 0;
    const controller = new AccountController(auth, async (path, init) => {
      if (init.method === 'DELETE' || path.endsWith('/revoke-all')) {
        ++writes;
        if (init.method === 'DELETE') {
          assert.equal(Object.hasOwn(init, 'body'), false);
          assert.equal(new Headers(init.headers).has('Content-Type'), false);
        } else {
          assert.equal(init.body === '{}', true);
        }
        const response = new Response(null, { status: 204 });
        response.json = async () => { ++json204; throw new Error('204 must not be read'); };
        return response;
      }
      return readResponse(path);
    });
    await controller.load();
    const expectedLogin = target.kind === 'all' || (target.kind === 'one' && target.id === current.id);
    assert.equal(await controller.revoke(target), expectedLogin ? 'LOGIN' : 'UPDATED');
    assert.equal(json204, 0);
    assert.equal(writes, 1);
    if (expectedLogin) assert.equal(auth.getSnapshot().auth?.user, null);
    else assert.equal(auth.getSnapshot().auth, original);
    controller.dispose();
  }
});

test('F16 restricted sessions never read account endpoints; expired admin freshness allows readonly profile but prevents writes', async () => {
  const admin: AuthState = {
    ...member, user: { ...member.user!, role: 'SUPER_ADMIN' }, assurance: 'PASSWORD_TOTP',
    mfa: { ...member.mfa, required: true, verified: true, factorState: 'ACTIVE', freshUntil: '2020-01-01T00:00:00Z' },
  };
  const restricted: AuthState[] = [
    { ...member, user: { ...member.user!, status: 'PENDING' }, access: 'SELF_ONLY' },
    { ...member, access: 'PASSWORD_CHANGE_ONLY', passwordChangeRequired: true, passwordChangeExpiresAt: current.absoluteExpiresAt },
    { ...admin, assurance: 'RECOVERY_ONLY', mfa: { ...admin.mfa, verified: false, freshUntil: null, factorState: 'RECOVERY_REQUIRED' } },
  ];
  for (const value of restricted) {
    assert.equal(canViewAccount(value), false);
    let calls = 0;
    const controller = new AccountController(session(value), async () => { ++calls; throw new Error('unexpected call'); });
    await controller.load();
    assert.equal(calls, 0);
    controller.dispose();
  }
  assert.equal(canViewAccount(admin), true);
  assert.equal(canWriteAccount(admin), false);
  let writes = 0;
  const controller = new AccountController(session(admin), async (path, init) => {
    if (init.method !== 'GET') ++writes;
    return readResponse(path);
  });
  await controller.load();
  assert.equal(await controller.saveProfile('합성 수정', ''), false);
  assert.equal(await controller.revoke({ kind: 'all' }), null);
  assert.equal(writes, 0);
  controller.dispose();
});

test('F16 account replacement aborts late private data and lost mutation never automatically retries', async () => {
  const auth = session();
  const releases: ((value: Response) => void)[] = [];
  const signals: AbortSignal[] = [];
  const controller = new AccountController(auth, async (_path, init) => {
    signals.push(init.signal as AbortSignal);
    return new Promise<Response>((resolve) => { releases.push(resolve); });
  });
  const pending = controller.load();
  auth.acceptAuth({ ...member, user: { ...member.user!, id: 'another-synthetic' } });
  releases[0]!(Response.json({ profile }));
  releases[1]!(Response.json({ items: [current], nextCursor: null }));
  await pending;
  assert.equal(signals.every((signal) => signal.aborted), true);
  assert.equal(controller.getSnapshot().profile, null);
  assert.equal(controller.getSnapshot().sessions, null);
  controller.dispose();
  let writes = 0;
  const uncertain = new AccountController(auth, async (path, init) => {
    if (init.method === 'PATCH') { ++writes; throw new Error('synthetic response loss'); }
    return readResponse(path);
  });
  await uncertain.load();
  await uncertain.saveProfile('합성 수정', '');
  assert.equal(uncertain.getSnapshot().uncertain, true);
  await uncertain.saveProfile('합성 수정', '');
  assert.equal(writes, 1);
  uncertain.dispose();
});
