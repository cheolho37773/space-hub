import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SessionController, parseAuth } from '../src/features/auth/session.ts';
import { MfaController, needsMfa } from '../src/features/auth/mfa.ts';
import { canManage, isFresh } from '../src/features/membership/review.ts';
import { MethodsController, canUseMethods, parseMethods, parseMethodProof, restoreOperation } from '../src/features/login-methods/methods.ts';
import type { MethodOperation, MethodSummary, MethodProof } from '../src/features/login-methods/methods.ts';

const absolute = '2030-01-01T08:00:00Z';
const admin = {
  user: { id: 'synthetic-admin', name: '합성 운영자', email: 'admin@example.invalid', role: 'SUPER_ADMIN', status: 'ACTIVE' },
  session: { absoluteExpiresAt: absolute, idleExpiresAt: '2030-01-01T00:30:00Z' },
  access: 'MEMBER', authenticationMethod: 'GOOGLE', loginMethods: { password: true, google: true },
  assurance: 'GOOGLE_TOTP', csrfToken: 'synthetic-csrf',
  mfa: { required: true, verified: true, factorState: 'ACTIVE', freshUntil: absolute, freshnessPolicy: 'DEV_SESSION' },
};
const member = {
  ...admin,
  user: { ...admin.user, id: 'synthetic-member', role: 'MEMBER' },
  authenticationMethod: 'PASSWORD', assurance: 'PASSWORD_ONLY',
  mfa: { ...admin.mfa, required: false, verified: false, factorState: 'NONE', freshUntil: null },
};
const anonymous = {
  ...member, user: null, session: null, access: 'ANONYMOUS', assurance: 'NONE',
  authenticationMethod: null, loginMethods: { password: false, google: false },
};
const both: MethodSummary = {
  methods: { password: true, google: true }, canAddPassword: false, canRemovePassword: true,
  canLinkGoogle: false, canUnlinkGoogle: true,
};
const passwordOnly: MethodSummary = {
  methods: { password: true, google: false }, canAddPassword: false, canRemovePassword: false,
  canLinkGoogle: true, canUnlinkGoogle: false,
};
const googleOnly: MethodSummary = {
  methods: { password: false, google: true }, canAddPassword: true, canRemovePassword: false,
  canLinkGoogle: false, canUnlinkGoogle: false,
};
const proof: MethodProof = { purpose: 'REAUTH', googleEmail: null, expiresAt: '2030-01-01T00:10:00Z' };

async function session(value: unknown = member) {
  const auth = new SessionController(async () => Response.json(anonymous));
  auth.acceptAuth(value);
  return auth;
}

test('F15 strict Google admin primary supports pre-MFA, Google TOTP and recovery while enforcing password/freshness pairing', async () => {
  const verified = parseAuth(admin);
  assert.equal(canManage(verified), true);
  assert.equal(isFresh(verified, Date.parse(absolute) - 1), true);
  assert.equal(isFresh(verified, Date.parse(absolute)), false);
  assert.equal(needsMfa(verified), false);
  const before = parseAuth({ ...admin, assurance: 'GOOGLE_ONLY', mfa: { ...admin.mfa, verified: false, freshUntil: null } });
  assert.equal(needsMfa(before), true);
  assert.equal(canUseMethods(before), false);
  const recovery = parseAuth({
    ...admin, assurance: 'RECOVERY_ONLY',
    mfa: { ...admin.mfa, verified: false, freshUntil: null, factorState: 'RECOVERY_REQUIRED' },
  });
  assert.equal(canUseMethods(recovery), false);
  for (const patch of [
    { loginMethods: { password: false, google: true } }, { assurance: 'PASSWORD_TOTP' },
    { authenticationMethod: 'PASSWORD' }, { mfa: { ...admin.mfa, freshUntil: null } },
    { mfa: { ...admin.mfa, freshUntil: '2030-01-01T00:05:00Z' } },
  ]) assert.throws(() => parseAuth({ ...admin, ...patch }));
  const auth = await session(admin);
  let security = 0;
  const mfa = new MfaController(auth, async (path) => {
    if (path.endsWith('/status')) return Response.json({ factorState: 'ACTIVE', enrollmentRequired: false, recoveryExpiresAt: null });
    ++security;
    return Response.json({ factorState: 'ACTIVE', recoveryCodesRemaining: 4, freshUntil: absolute, freshnessPolicy: 'DEV_SESSION' });
  });
  await mfa.read();
  assert.equal(security, 1);
  assert.equal(mfa.getSnapshot().security?.recoveryCodesRemaining, 4);
  mfa.dispose();
});

test('F15 metadata/proof decoder and callback operation restoration use only valid current methods and preserve null email', () => {
  assert.equal(parseMethods(both).methods.password, true);
  assert.equal(parseMethodProof(proof).googleEmail, null);
  assert.equal(restoreOperation({ ...proof, purpose: 'LINK' }, passwordOnly), 'GOOGLE_LINK');
  assert.equal(restoreOperation(proof, googleOnly), 'PASSWORD_ADD');
  assert.equal(restoreOperation(proof, both), 'PASSWORD_REMOVE');
  assert.throws(() => restoreOperation(proof, passwordOnly));
  assert.throws(() => restoreOperation(proof, { ...both, canRemovePassword: false }));
  assert.throws(() => parseMethods({ ...both, methods: { password: false, google: false } }));
  assert.throws(() => parseMethodProof({ ...proof, purpose: 'OTHER' }));
  assert.throws(() => parseMethodProof({ ...proof, googleEmail: undefined }));
});

test('F15 current-password confirmation preserves session on INVALID_CREDENTIALS, never stores password, and Google unlink needs no Google redirect', async () => {
  const auth = await session();
  const original = auth.getSnapshot().auth;
  let attempts = 0;
  const controller = new MethodsController(auth, async (path, init) => {
    if (path.endsWith('/events?limit=20')) return Response.json({ items: [], nextCursor: null });
    if (path.endsWith('/login-methods')) return Response.json(both);
    if (path.endsWith('/reauthenticate')) {
      ++attempts;
      const body = JSON.parse(String(init.body));
      assert.deepEqual(Object.keys(body).sort(), ['currentPassword', 'operation']);
      assert.equal(body.operation, 'GOOGLE_UNLINK');
      if (attempts === 1) return Response.json({ error: { code: 'INVALID_CREDENTIALS' } }, { status: 401 });
      return Response.json({ expiresAt: proof.expiresAt });
    }
    assert.equal(path.endsWith('/google/unlink'), true);
    assert.equal(init.body === '{}', true);
    return Response.json({ reauthenticationRequired: true });
  });
  await controller.load();
  controller.prepare('GOOGLE_UNLINK');
  const password = 'synthetic-private-password';
  await controller.reauthenticate(password);
  assert.equal(auth.getSnapshot().auth, original);
  assert.match(controller.getSnapshot().message, /현재 비밀번호/);
  assert.equal(JSON.stringify(controller.getSnapshot()).includes(password), false);
  await controller.reauthenticate(password);
  assert.equal(controller.getSnapshot().stage, 'CONFIRM');
  assert.equal(await controller.apply(), true);
  assert.equal(auth.getSnapshot().auth?.user, null);
  assert.match(auth.getSnapshot().message, /로그인 방법을 변경했습니다/);
  controller.dispose();
});

test('F15 link/add/remove restore after callback and send only the contract operation bodies before forced logout', async () => {
  for (const operation of ['GOOGLE_LINK', 'PASSWORD_ADD', 'PASSWORD_REMOVE'] as MethodOperation[]) {
    const summary = operation === 'GOOGLE_LINK' ? passwordOnly : operation === 'PASSWORD_ADD' ? googleOnly : both;
    const auth = await session(operation === 'PASSWORD_ADD' ? {
      ...member, authenticationMethod: 'GOOGLE', assurance: 'GOOGLE_ONLY', loginMethods: summary.methods,
    } : { ...member, loginMethods: summary.methods });
    let applied = 0;
    const controller = new MethodsController(auth, async (path, init) => {
      if (path.endsWith('/events?limit=20')) return Response.json({ items: [], nextCursor: null });
      if (path.endsWith('/login-methods')) return Response.json(summary);
      if (path.endsWith('/google/inspect')) {
        assert.equal(init.body === '{}', true);
        return Response.json({ ...proof, purpose: operation === 'GOOGLE_LINK' ? 'LINK' : 'REAUTH' });
      }
      ++applied;
      assert.equal(init.credentials, 'same-origin');
      assert.equal(new Headers(init.headers).get('X-CSRF-Token'), admin.csrfToken);
      assert.equal(init.cache, 'no-store');
      if (operation === 'PASSWORD_ADD') {
        assert.equal(path.endsWith('/password'), true);
        assert.equal(init.method, 'POST');
        assert.deepEqual(Object.keys(JSON.parse(String(init.body))).sort(), ['newPassword', 'newPasswordConfirmation']);
      } else {
        assert.equal(init.body === '{}', true);
        assert.equal(init.method, operation === 'PASSWORD_REMOVE' ? 'DELETE' : 'POST');
        assert.equal(path.endsWith(operation === 'GOOGLE_LINK' ? '/google/link' : '/password'), true);
      }
      return Response.json({ reauthenticationRequired: true });
    });
    await controller.load();
    await controller.inspect();
    assert.equal(controller.getSnapshot().operation, operation);
    assert.equal(controller.getSnapshot().proof?.googleEmail, null);
    assert.equal(await controller.apply('synthetic-new-password-value', 'synthetic-new-password-value'), true);
    assert.equal(applied, 1);
    assert.equal(auth.getSnapshot().auth?.user, null);
    controller.dispose();
  }
});

test('F15 start binds purpose and operation without client persistence; admin cannot remove password even with inconsistent capability', async () => {
  const auth = await session({ ...member, loginMethods: passwordOnly.methods });
  const bodies: unknown[] = [];
  const controller = new MethodsController(auth, async (path, init) => {
    if (path.endsWith('/events?limit=20')) return Response.json({ items: [], nextCursor: null });
    if (path.endsWith('/login-methods')) return Response.json(passwordOnly);
    if (path.endsWith('/reauthenticate')) return Response.json({ expiresAt: proof.expiresAt });
    bodies.push(JSON.parse(String(init.body)));
    return Response.json({ authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth?synthetic=1' });
  });
  await controller.load();
  controller.prepare('GOOGLE_LINK');
  await controller.reauthenticate('synthetic-private-password');
  assert.equal((await controller.startGoogle())?.startsWith('https://accounts.google.com/'), true);
  assert.deepEqual(bodies, [{ purpose: 'LINK', operation: 'GOOGLE_LINK' }]);
  controller.dispose();
  const adminSession = await session(admin);
  const denied = new MethodsController(adminSession, async (path) => Response.json(path.includes('/events') ? { items: [], nextCursor: null } : both));
  await denied.load();
  denied.prepare('PASSWORD_REMOVE');
  assert.equal(denied.getSnapshot().operation, null);
  denied.dispose();
});

test('F15 late proof cannot cross an account generation and final lost response blocks automatic or duplicate apply', async () => {
  const auth = await session();
  let release!: (value: Response) => void;
  let signal: AbortSignal | null = null;
  const controller = new MethodsController(auth, async (path, init) => {
    if (path.endsWith('/events?limit=20')) return Response.json({ items: [], nextCursor: null });
    if (path.endsWith('/login-methods')) return Response.json(both);
    signal = init.signal as AbortSignal;
    return new Promise<Response>((resolve) => { release = resolve; });
  });
  await controller.load();
  const pending = controller.inspect();
  auth.acceptAuth({ ...member, user: { ...member.user, id: 'another-synthetic' } });
  release(Response.json(proof));
  await pending;
  assert.equal((signal as AbortSignal | null)?.aborted, true);
  assert.equal(controller.getSnapshot().proof, null);
  assert.equal(controller.getSnapshot().summary, null);
  controller.dispose();
  let writes = 0;
  const uncertain = new MethodsController(auth, async (path) => {
    if (path.endsWith('/events?limit=20')) return Response.json({ items: [], nextCursor: null });
    if (path.endsWith('/login-methods')) return Response.json(both);
    if (path.endsWith('/google/inspect')) return Response.json(proof);
    ++writes;
    throw new Error('synthetic response loss');
  });
  await uncertain.load();
  await uncertain.inspect();
  await uncertain.apply();
  assert.equal(uncertain.getSnapshot().uncertain, true);
  await uncertain.apply();
  assert.equal(writes, 1);
  uncertain.dispose();
});

test('F15 expired proof cannot apply and explicit cancellation clears proof without logging out or duplicate writes', async () => {
  const auth = await session();
  const original = auth.getSnapshot().auth;
  let release!: (value: Response) => void;
  let cancels = 0;
  const controller = new MethodsController(auth, async (path) => {
    if (path.endsWith('/events?limit=20')) return Response.json({ items: [], nextCursor: null });
    if (path.endsWith('/login-methods')) return Response.json(both);
    if (path.endsWith('/google/inspect')) return Response.json({ ...proof, expiresAt: '2000-01-01T00:00:00Z' });
    assert.equal(path.endsWith('/cancel'), true);
    ++cancels;
    return new Promise<Response>((resolve) => { release = resolve; });
  });
  await controller.load();
  await controller.inspect();
  assert.equal(await controller.apply(), false);
  const pending = controller.cancel();
  assert.equal(await controller.cancel(), false);
  release(Response.json({ cancelled: true }));
  assert.equal(await pending, true);
  assert.equal(cancels, 1);
  assert.equal(controller.getSnapshot().operation, null);
  assert.equal(controller.getSnapshot().proof, null);
  assert.equal(auth.getSnapshot().auth, original);
  controller.dispose();
});
