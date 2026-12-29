import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SessionController, parseAuth } from '../src/features/auth/session.ts';
import { GoogleController, googleAuthorizationUrl, googleProfile, googleMessage } from '../src/features/google/google.ts';
import { AuthError } from '../src/features/auth/session.ts';
import { canChangePassword } from '../src/features/password/passwords.ts';
import { canManage, ReviewController } from '../src/features/membership/review.ts';
import { needsMfa } from '../src/features/auth/mfa.ts';

const anonymous = {
  user: null, session: null, access: 'ANONYMOUS', assurance: 'NONE',
  authenticationMethod: null, loginMethods: { password: false, google: false },
  mfa: { required: false, verified: false, factorState: 'NONE', freshUntil: null },
  csrfToken: 'synthetic-anonymous',
};
const member = {
  ...anonymous,
  user: { id: 'synthetic-google', name: '합성 회원', email: 'google@example.invalid', status: 'ACTIVE', role: 'MEMBER' },
  session: { absoluteExpiresAt: '2030-01-01T08:00:00Z', idleExpiresAt: '2030-01-01T00:30:00Z' },
  access: 'MEMBER', assurance: 'GOOGLE_ONLY',
  authenticationMethod: 'GOOGLE', loginMethods: { password: false, google: true },
};
const profileResponse = {
  nextAction: 'COMPLETE_PROFILE', profile: { email: 'google@example.invalid', emailReadOnly: true },
  expiresAt: '2030-01-01T00:10:00Z',
};
async function session() {
  const value = new SessionController(async () => Response.json(anonymous));
  await value.refresh();
  return value;
}

test('F12 strict method metadata prevents Google-only admin, MFA, temporary/password capability confusion', () => {
  const auth = parseAuth(member);
  assert.equal(canChangePassword(auth), false);
  assert.equal(canManage(auth), false);
  assert.equal(needsMfa(auth), false);
  assert.equal(parseAuth(anonymous).authenticationMethod, null);
  for (const patch of [
    { authenticationMethod: undefined }, { authenticationMethod: null },
    { loginMethods: undefined }, { loginMethods: { password: false, google: null } },
    { loginMethods: { password: false, google: false } }, { assurance: 'PASSWORD_ONLY' },
    { user: { ...member.user, role: 'SUPER_ADMIN' } },
    { passwordChangeRequired: true, passwordChangeExpiresAt: '2030-01-01T08:00:00Z' },
  ]) assert.throws(() => parseAuth({ ...member, ...patch }));
  assert.throws(() => parseAuth({ ...anonymous, loginMethods: { password: true, google: false } }));
  assert.throws(() => parseAuth({ ...member, authenticationMethod: 'PASSWORD', loginMethods: { password: true, google: true } }));
  assert.equal(parseAuth({
    ...member, authenticationMethod: 'PASSWORD', assurance: 'PASSWORD_ONLY', loginMethods: { password: true, google: true },
  }).authenticationMethod, 'PASSWORD');
});

test('F12 providers and top-level destination validate explicit availability and Google-only endpoint', async () => {
  assert.equal(googleAuthorizationUrl({ authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth?synthetic=1' }).startsWith('https://accounts.google.com/'), true);
  for (const authorizationUrl of ['https://external.invalid/', 'javascript:void(0)', 'https://accounts.google.com/other', 'https://accounts.google.com/o/oauth2/v2/auth#fragment']) {
    assert.throws(() => googleAuthorizationUrl({ authorizationUrl }));
  }
  assert.throws(() => googleProfile({ ...profileResponse, profile: { email: null, emailReadOnly: true } }));
  const auth = await session();
  let starts = 0;
  const disabled = new GoogleController(auth, async (path) => {
    if (path.endsWith('/providers')) return Response.json({ google: { enabled: false } });
    ++starts;
    throw new Error('unexpected start');
  });
  await disabled.providers();
  assert.equal(await disabled.start(), null);
  assert.equal(starts, 0);
  disabled.dispose();
});

test('F12 finish/signup preserves minimal profile contract, excludes provider/password fields, and issues only pending Google auth', async () => {
  const auth = await session();
  let posts = 0;
  const controller = new GoogleController(auth, async (path, init) => {
    ++posts;
    assert.equal(init.credentials, 'same-origin');
    assert.equal(init.cache, 'no-store');
    assert.equal(new Headers(init.headers).get('X-CSRF-Token'), anonymous.csrfToken);
    if (path.endsWith('/finish')) {
      assert.equal(init.body, '{}');
      return Response.json(profileResponse);
    }
    const body = JSON.parse(String(init.body));
    assert.deepEqual(Object.keys(body).sort(), ['email', 'name']);
    return Response.json({ nextAction: 'PENDING', auth: {
      ...member, user: { ...member.user, status: 'PENDING' }, access: 'SELF_ONLY',
    } }, { status: 201 });
  });
  await controller.finish();
  assert.equal(controller.getSnapshot().profile?.emailReadOnly, true);
  assert.equal(auth.getSnapshot().auth?.user, null);
  await controller.signup({ name: ' 합성 이름 ', email: 'google@example.invalid', department: '' });
  assert.equal(posts, 2);
  assert.equal(auth.getSnapshot().auth?.user?.status, 'PENDING');
  assert.equal(controller.getSnapshot().profile, null);
  controller.dispose();
});

test('F12 duplicate finish and late profile/session responses never replace another login; cancel has no automatic retry', async () => {
  const auth = await session();
  let complete!: (value: Response) => void;
  let calls = 0;
  const controller = new GoogleController(auth, async () => {
    ++calls;
    return new Promise<Response>((resolve) => { complete = resolve; });
  });
  const pending = controller.finish();
  assert.equal(await controller.finish(), null);
  auth.acceptAuth(member);
  complete(Response.json(profileResponse));
  assert.equal(await pending, null);
  assert.equal(calls, 1);
  assert.equal(controller.getSnapshot().profile, null);
  assert.equal(auth.getSnapshot().auth?.user?.id, member.user.id);
  controller.dispose();
  const other = await session();
  let cancelled = 0;
  const cancel = new GoogleController(other, async () => { ++cancelled; throw new Error('synthetic interruption'); });
  assert.equal(await cancel.cancel(), false);
  assert.equal(cancelled, 1);
  assert.match(cancel.getSnapshot().message, /자동으로 다시 제출하지 않습니다/);
  cancel.dispose();
});

test('F12 identity conflict never merges an existing password account and server errors never reflect provider payload', async () => {
  const auth = await session();
  let posts = 0;
  const controller = new GoogleController(auth, async () => {
    ++posts;
    return Response.json({ error: { code: 'SIGNUP_UNAVAILABLE', message: 'synthetic private provider data' } }, { status: 409 });
  });
  await controller.finish();
  assert.equal(posts, 1);
  assert.match(controller.getSnapshot().message, /기존 이메일·비밀번호/);
  assert.doesNotMatch(controller.getSnapshot().message, /synthetic private/);
  assert.equal(auth.getSnapshot().auth?.user, null);
  for (const code of ['SIGNUP_NOT_ALLOWED', 'SIGNIN_NOT_ALLOWED']) {
    assert.match(googleMessage(new AuthError(409, code)), /현재 로그인 중인 계정/);
  }
  controller.dispose();
});


test('F12 Google signup source is accepted by self-review decoder without inventing direct credentials', async () => {
  const auth = await session();
  auth.acceptAuth({ ...member, user: { ...member.user, status: 'PENDING' }, access: 'SELF_ONLY' });
  const application = {
    id: '11111111-1111-4111-8111-111111111111', round: 1, version: 1,
    status: 'PENDING', source: 'GOOGLE_SIGNUP', snapshot: { name: '합성 회원', department: null },
    submittedAt: '2030-01-01T00:00:00Z', importedAt: null, sortAt: '2030-01-01T00:00:00Z',
    reviewedAt: null, rejectionReason: null, legacyDecisionUnknown: false,
  };
  const review = new ReviewController(auth, async (path) => Response.json(path.includes('/history')
    ? { items: [application], nextCursor: null }
    : { memberStatus: 'PENDING', current: application, canResubmit: false }));
  await review.loadSelf();
  assert.equal(review.getSnapshot().self?.current?.source, 'GOOGLE_SIGNUP');
  review.dispose();
});


test('F12 cancel aborts pending finish, suppresses duplicate cancellation and discards its late result', async () => {
  const auth = await session();
  let finish!: (value: Response) => void;
  let cancelled!: (value: Response) => void;
  let cancels = 0;
  let signal: AbortSignal | null = null;
  const controller = new GoogleController(auth, async (path, init) => {
    if (path.endsWith('/finish')) {
      signal = init.signal as AbortSignal;
      return new Promise<Response>((resolve) => { finish = resolve; });
    }
    ++cancels;
    return new Promise<Response>((resolve) => { cancelled = resolve; });
  });
  const pending = controller.finish();
  const cancel = controller.cancel();
  assert.equal(await controller.cancel(), false);
  assert.equal(cancels, 1);
  assert.equal((signal as AbortSignal | null)?.aborted, true);
  cancelled(new Response(null, { status: 204 }));
  assert.equal(await cancel, true);
  finish(Response.json(profileResponse));
  assert.equal(await pending, null);
  assert.equal(controller.getSnapshot().profile, null);
  controller.dispose();
});
