import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AuthError, SessionController } from '../src/features/auth/session.ts';
import type { AuthState } from '../src/features/auth/session.ts';
import { SIGNUP_NOTICE_VERSION, SignupController, signupMessage, validateSignup } from '../src/features/auth/signup.ts';
import type { SignupFields } from '../src/features/auth/signup.ts';
const anonymous: AuthState = {
  user: null,
  session: null,
  access: 'ANONYMOUS', authenticationMethod: null, loginMethods: { password: false, google: false },
  passwordChangeRequired: false,
  passwordChangeExpiresAt: null,
  assurance: 'NONE',
  mfa: { freshnessPolicy: 'RECENT' as const, required: false, factorState: 'NONE', verified: false, freshUntil: null },
  csrfToken: 'synthetic-anonymous'
};
const fields: SignupFields = {
  email: ' synthetic@example.invalid ',
  name: ' 합성 회원 ',
  department: '   ',
  password: '합성 비밀번호 예시만 사용합니다 😀',
  confirmation: '합성 비밀번호 예시만 사용합니다 😀'
};
async function session() {
  const value = new SessionController(async () => Response.json(anonymous));
  await value.refresh();
  return value;
}

test(
  'signup validates code points, preserves spaces and Unicode and treats department as optional',
  () => {
    assert.deepEqual(validateSignup(fields), {});
    for (const length of [15, 128]) assert.equal(validateSignup({ ...fields, password: '😀'.repeat(length), confirmation: '😀'.repeat(length) }).password, undefined);
    for (const password of ['a'.repeat(14), '😀'.repeat(129), 'a'.repeat(15) + '\u0000', 'a'.repeat(15) + '\uD800']) assert.ok(validateSignup({ ...fields, password, confirmation: password }).password);
    assert.equal(validateSignup({ ...fields, password: ' '.repeat(15), confirmation: ' '.repeat(15) }).password, undefined);
    assert.ok(validateSignup({ ...fields, confirmation: 'different synthetic confirmation' }).confirmation);
    assert.ok(validateSignup({ ...fields, name: ' ' }).name);
  }
);

test(
  'signup submits exact payload and notice without confirmation, omitted department or automatic session issuance',
  async () => {
    const auth = await session();
    let posts = 0;
    const controller = new SignupController(auth, async (path, init) => {
      ++posts;
      assert.equal(path, '/api/auth/signup');
      assert.equal(init.credentials, 'same-origin');
      assert.equal(init.cache, 'no-store');
      assert.ok(init.signal);
      const body = JSON.parse(String(init.body));
      assert.deepEqual(Object.keys(body).sort(), ['email', 'name', 'noticeVersion', 'password']);
      assert.equal(body.noticeVersion, SIGNUP_NOTICE_VERSION);
      assert.equal(body.password, fields.password);
      assert.equal(body.email, fields.email.trim());
      assert.equal(body.name, fields.name.trim());
      return Response.json({ status: 'PENDING', nextAction: 'LOGIN' }, { status: 201 });
    });
    assert.equal(await controller.submit(fields), true);
    assert.equal(posts, 1);
    assert.equal(auth.getSnapshot().auth?.user, null);
    controller.dispose();
  }
);

test(
  'account state changes cancel signup and late success cannot complete the previous request',
  async () => {
    const auth = await session();
    let resolve!: (response: Response) => void;
    let signal: AbortSignal | null | undefined;
    const controller = new SignupController(auth, async (_path, init) => {
      signal = init.signal;
      return new Promise<Response>((done) => {
        resolve = done;
      });
    });
    const pending = controller.submit(fields);
    await auth.refresh(true);
    assert.equal(signal?.aborted, true);
    resolve(Response.json({ status: 'PENDING', nextAction: 'LOGIN' }, { status: 201 }));
    assert.equal(await pending, false);
    assert.equal(controller.getSnapshot().busy, false);
    controller.dispose();
  }
);

test(
  'duplicate submits and disposed requests never produce a second POST or late completion',
  async () => {
    const auth = await session();
    let resolve!: (response: Response) => void;
    let posts = 0;
    const controller = new SignupController(auth, async () => {
      ++posts;
      return new Promise<Response>((done) => {
        resolve = done;
      });
    });
    const pending = controller.submit(fields);
    assert.equal(await controller.submit(fields), false);
    controller.dispose();
    resolve(Response.json({ status: 'PENDING', nextAction: 'LOGIN' }, { status: 201 }));
    assert.equal(await pending, false);
    assert.equal(posts, 1);
  }
);

test(
  'CSRF failure refreshes readonly state and requires manual credentials resubmission',
  async () => {
    let gets = 0;
    const auth = new SessionController(async () => {
      ++gets;
      return Response.json(anonymous);
    });
    await auth.refresh();
    let posts = 0;
    const controller = new SignupController(auth, async () => {
      ++posts;
      return Response.json({ error: { code: 'CSRF_INVALID', message: 'private detail' } }, { status: 403 });
    });
    assert.equal(await controller.submit(fields), false);
    assert.equal(gets, 2);
    assert.equal(posts, 1);
    assert.match(controller.getSnapshot().message, /직접 다시 제출/);
    assert.doesNotMatch(controller.getSnapshot().message, /private detail/);
    controller.dispose();
  }
);

test(
  'uncertain network and duplicate/rate/service errors remain failures without replay or unsafe details',
  async () => {
    const auth = await session();
    let posts = 0;
    const controller = new SignupController(auth, async () => {
      ++posts;
      throw new Error('private failure');
    });
    assert.equal(await controller.submit(fields), false);
    assert.equal(posts, 1);
    assert.match(controller.getSnapshot().message, /이미 접수됐을 수/);
    assert.doesNotMatch(controller.getSnapshot().message, /private failure/);
    for (const [status, code] of [
      [409, 'SIGNUP_UNAVAILABLE'],
      [429, 'AUTH_RATE_LIMITED'],
      [503, 'SERVICE_NOT_READY'],
      [400, 'PASSWORD_POLICY_FAILED']
    ] as const) {
      assert.doesNotMatch(signupMessage(new AuthError(status, code, 42)), /UNKNOWN|private/);
    }
    assert.match(signupMessage(new AuthError(429, 'AUTH_RATE_LIMITED', 42)), /42초/);
    controller.dispose();
  }
);

test(
  'authenticated users cannot submit signup and keep their existing session',
  async () => {
    const member: AuthState = {
      user: { id: 'synthetic', email: 'synthetic@example.invalid', name: '합성', status: 'ACTIVE', role: 'MEMBER' },
      session: { absoluteExpiresAt: '2030-01-01T08:00:00Z', idleExpiresAt: '2030-01-01T00:30:00Z' },
      access: 'MEMBER', authenticationMethod: 'PASSWORD' as const, loginMethods: { password: true, google: false },
      passwordChangeRequired: false,
      passwordChangeExpiresAt: null,
      assurance: 'PASSWORD_ONLY',
      mfa: { freshnessPolicy: 'RECENT' as const, required: false, factorState: 'NONE', verified: false, freshUntil: null },
      csrfToken: 'synthetic-member'
    };
    const auth = new SessionController(async () => Response.json(member));
    await auth.refresh();
    let posts = 0;
    const controller = new SignupController(auth, async () => {
      ++posts;
      throw new Error('Must not submit');
    });
    assert.equal(await controller.submit(fields), false);
    assert.equal(posts, 0);
    assert.equal(auth.getSnapshot().auth?.user?.id, 'synthetic');
    controller.dispose();
  }
);
