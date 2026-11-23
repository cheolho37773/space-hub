import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SessionController, parseAuth } from '../src/features/auth/session.ts';
import { MfaController, needsMfa } from '../src/features/auth/mfa.ts';
import { canManage } from '../src/features/membership/review.ts';
import { PasswordController, passwordError } from '../src/features/password/passwords.ts';

const normal = {
  user: { id: 'synthetic', name: '합성', email: 'user@example.invalid', status: 'ACTIVE', role: 'MEMBER' },
  session: { absoluteExpiresAt: '2030-01-01T08:00:00Z', idleExpiresAt: '2030-01-01T00:30:00Z' },
  access: 'MEMBER', authenticationMethod: 'PASSWORD' as const, loginMethods: { password: true, google: false }, assurance: 'PASSWORD_ONLY',
  mfa: { required: false, factorState: 'NONE', verified: false, freshUntil: null },
  csrfToken: 'synthetic-csrf',
};
const temporary = {
  ...normal,
  access: 'PASSWORD_CHANGE_ONLY', passwordChangeRequired: true,
  passwordChangeExpiresAt: '2030-01-01T00:30:00Z',
  session: { absoluteExpiresAt: '2030-01-01T00:30:00Z', idleExpiresAt: '2030-01-01T00:30:00Z' },
};
const fields = {
  currentPassword: 'synthetic-current-private',
  newPassword: 'synthetic-next-private-password',
  newPasswordConfirmation: 'synthetic-next-private-password',
};

async function session(value = normal) {
  const controller = new SessionController(async () => Response.json(value));
  await controller.refresh();
  return controller;
}

test('F11 capability decoder accepts legacy normal defaults but rejects unknown or inconsistent restrictions', () => {
  assert.equal(parseAuth(normal).passwordChangeRequired, false);
  assert.equal(parseAuth(normal).passwordChangeExpiresAt, null);
  assert.equal(parseAuth(temporary).access, 'PASSWORD_CHANGE_ONLY');
  for (const patch of [
    { access: 'UNKNOWN' }, { access: 'PASSWORD_CHANGE_ONLY' },
    { passwordChangeRequired: null }, { passwordChangeRequired: undefined },
    { passwordChangeExpiresAt: '2030-01-01T00:30:00Z' },
  ]) assert.throws(() => parseAuth({ ...normal, ...patch }));
  for (const patch of [
    { passwordChangeRequired: false }, { passwordChangeExpiresAt: null },
    { passwordChangeExpiresAt: 'invalid' }, { passwordChangeExpiresAt: '2029-01-01T00:00:00Z' },
    { assurance: 'PASSWORD_TOTP' }, { assurance: 'RECOVERY_ONLY' },
  ]) assert.throws(() => parseAuth({ ...temporary, ...patch }));
});

test('F11 temporary admin never invokes MFA and cannot manage before changing password', async () => {
  const restricted = {
    ...temporary,
    user: { ...normal.user, role: 'SUPER_ADMIN' },
    mfa: { ...normal.mfa, required: true, factorState: 'ACTIVE' },
  };
  const parsed = parseAuth(restricted);
  assert.equal(needsMfa(parsed), false);
  assert.equal(canManage(parsed), false);
  const auth = await session(restricted);
  let calls = 0;
  const mfa = new MfaController(auth, async () => { ++calls; throw new Error('unexpected request'); });
  await mfa.read();
  await mfa.action('verify', { code: '012345' });
  assert.equal(calls, 0);
  mfa.dispose();
});

test('F11 current password 401 stays on the same session while session 401 refreshes, and passwords never enter snapshot', async () => {
  const auth = await session();
  const identity = auth.getSnapshot().auth;
  let calls = 0;
  const controller = new PasswordController(auth, async (_path, init) => {
    ++calls;
    assert.equal(JSON.stringify(JSON.parse(String(init.body))) === JSON.stringify(fields), true);
    assert.equal(init.credentials, 'same-origin');
    assert.equal(init.cache, 'no-store');
    assert.equal(new Headers(init.headers).get('X-CSRF-Token'), normal.csrfToken);
    return Response.json({ error: { code: 'INVALID_CREDENTIALS' } }, { status: 401 });
  });
  assert.equal(await controller.submit('change', fields), false);
  assert.equal(calls, 1);
  assert.equal(auth.getSnapshot().auth, identity);
  assert.match(controller.getSnapshot().message, /현재 비밀번호/);
  assert.doesNotMatch(JSON.stringify(controller.getSnapshot()), /synthetic-current-private|synthetic-next-private/);
  controller.dispose();
  let refreshes = 0;
  const expired = new SessionController(async () => { ++refreshes; return Response.json(normal); });
  await expired.refresh();
  const denied = new PasswordController(expired, async () => Response.json({ error: { code: 'SESSION_EXPIRED' } }, { status: 401 }));
  await denied.submit('change', fields);
  assert.equal(refreshes, 2);
  denied.dispose();
});

test('F11 public request validates uniform acceptance, suppresses duplicate POST and discards account-switched response', async () => {
  const auth = await session();
  let complete!: (value: Response) => void;
  let calls = 0;
  const controller = new PasswordController(auth, async () => {
    ++calls;
    return new Promise<Response>((resolve) => { complete = resolve; });
  });
  const pending = controller.submit('request', 'synthetic@example.invalid');
  await controller.submit('request', 'synthetic@example.invalid');
  assert.equal(calls, 1);
  auth.acceptAuth({ ...normal, user: { ...normal.user, id: 'another-synthetic' } });
  complete(Response.json({ accepted: true }, { status: 202 }));
  assert.equal(await pending, false);
  assert.equal(controller.getSnapshot().accepted, false);
  controller.dispose();
  const accepted = new PasswordController(auth, async () => Response.json({ accepted: true }, { status: 202 }));
  assert.equal(await accepted.submit('request', 'unknown@example.invalid'), true);
  assert.equal(accepted.getSnapshot().accepted, true);
  accepted.dispose();
});

test('F11 validates Unicode passwords and successful change returns to anonymous state without automatic login', async () => {
  assert.equal(passwordError(fields), null);
  assert.match(passwordError({ ...fields, newPasswordConfirmation: 'different' })!, /일치/);
  assert.match(passwordError({ ...fields, newPassword: fields.currentPassword, newPasswordConfirmation: fields.currentPassword })!, /다른/);
  const unicode = '공백 있는 유니코드 비밀번호 🧭🧭';
  assert.equal(passwordError({ ...fields, newPassword: unicode, newPasswordConfirmation: unicode }), null);
  const anonymous = {
    ...normal, user: null, session: null, access: 'ANONYMOUS', authenticationMethod: null, loginMethods: { password: false, google: false }, assurance: 'NONE',
  };
  const auth = new SessionController(async () => Response.json(anonymous));
  auth.acceptAuth(normal);
  const controller = new PasswordController(auth, async () => Response.json({ changed: true, nextAction: 'LOGIN' }));
  assert.equal(await controller.submit('change', fields), true);
  assert.equal(auth.getSnapshot().auth?.user, null);
  assert.match(auth.getSnapshot().message, /모든 세션/);
  controller.dispose();
});
