import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AuthError, SessionController, allowedReturnTo, authMessage, authRequest } from '../src/features/auth/session.ts';
import type { AuthState } from '../src/features/auth/session.ts';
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
const member: AuthState = {
  user: { id: 'synthetic', name: '합성 회원', email: 'synthetic@example.invalid', status: 'ACTIVE', role: 'MEMBER' },
  session: { absoluteExpiresAt: '2030-01-01T08:00:00Z', idleExpiresAt: '2030-01-01T00:30:00Z' },
  access: 'MEMBER', authenticationMethod: 'PASSWORD' as const, loginMethods: { password: true, google: false },
  passwordChangeRequired: false,
  passwordChangeExpiresAt: null,
  assurance: 'PASSWORD_ONLY',
  mfa: { freshnessPolicy: 'RECENT' as const, required: false, factorState: 'NONE', verified: false, freshUntil: null },
  csrfToken: 'synthetic-session',
};
function deferred() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

test(
  'authentication transport fixes origin credentials, no-store, abort and error privacy',
  async () => {
    await authRequest(
      async (path, init) => {
        assert.equal(path, '/api/auth/session');
        assert.equal(init.credentials, 'same-origin');
        assert.equal(init.cache, 'no-store');
        assert.equal(init.redirect, 'error');
        assert.ok(init.signal);
        return Response.json(anonymous);
      },
      'session',
      {}
    );
    assert.doesNotMatch(authMessage(new AuthError(500, 'PRIVATE_DETAIL')), /PRIVATE_DETAIL/);
    assert.doesNotMatch(authMessage(new Error('secret internal error')), /secret/);
    assert.match(authMessage(new AuthError(429, 'AUTH_RATE_LIMITED', 90)), /90초/);
  }
);

test(
  'returnTo accepts exact public destinations and rejects external, encoded and unknown paths',
  () => {
    assert.equal(allowedReturnTo('/status'), '/status');
    for (const path of [
      null,
      '//evil.invalid',
      'https://evil.invalid',
      '/%2f/evil',
      '/status?token=value',
      '/account-status',
      '/login'
    ]) assert.equal(allowedReturnTo(path), '/');
  }
);

test(
  'late session and account responses cannot replace a newer identity',
  async () => {
    const old = deferred();
    let count = 0;
    const controller = new SessionController(async () => ++count === 1 ? old.promise : Response.json(anonymous));
    const pending = controller.refresh();
    await controller.refresh(true);
    old.resolve(Response.json(member));
    await pending;
    assert.equal(controller.getSnapshot().auth?.user, null);
    assert.equal(controller.getSnapshot().auth?.access, 'ANONYMOUS');
  }
);

test(
  'login failure clears personal state, refreshes CSRF and never replays credentials',
  async () => {
    const calls: string[] = [];
    const controller = new SessionController(async (path, init) => {
      calls.push(path);
      if (path.endsWith('/login')) {
        assert.equal(init.method, 'POST');
        assert.equal(new Headers(init.headers).get('X-CSRF-Token'), anonymous.csrfToken);
        return Response.json({ error: { code: 'INVALID_CREDENTIALS', message: 'private detail' } }, { status: 401 });
      }
      return Response.json(anonymous);
    });
    await controller.refresh();
    await controller.login('synthetic@example.invalid', 'synthetic-password');
    assert.deepEqual(calls, ['/api/auth/session', '/api/auth/login', '/api/auth/session']);
    assert.equal(controller.getSnapshot().auth?.user, null);
    assert.match(controller.getSnapshot().message, /이메일 또는 비밀번호/);
  }
);

test(
  'duplicate login is ignored and an interrupted successful login cannot restore old identity',
  async () => {
    const pending = deferred();
    let posts = 0;
    const controller = new SessionController(async (path) => {
      if (path.endsWith('/login')) {
        ++posts;
        return pending.promise;
      }
      return Response.json(anonymous);
    });
    await controller.refresh();
    const login = controller.login('synthetic@example.invalid', 'synthetic-password');
    await controller.login('other@example.invalid', 'not-replayed');
    await controller.refresh(true);
    pending.resolve(Response.json(member));
    assert.equal(await login, null);
    assert.equal(posts, 1);
    assert.equal(controller.getSnapshot().auth?.user, null);
  }
);

test(
  'failed logout hides identity, retains retry ability and does not claim completion or auto retry',
  async () => {
    let posts = 0;
    const controller = new SessionController(async (path) => {
      if (path.endsWith('/logout')) {
        ++posts;
        if (posts === 1) throw new TypeError('synthetic disconnect');
        return new Response(null, { status: 204 });
      }
      return Response.json(posts === 0 ? member : anonymous);
    });
    await controller.refresh();
    await controller.logout();
    assert.equal(posts, 1);
    assert.equal(controller.getSnapshot().auth, null);
    assert.equal(controller.getSnapshot().logoutUncertain, true);
    assert.match(controller.getSnapshot().message, /완료를 확인하지 못했습니다/);
    await controller.refresh();
    assert.equal(controller.getSnapshot().logoutUncertain, true);
    await controller.logout();
    assert.equal(posts, 2);
    assert.equal(controller.getSnapshot().logoutUncertain, false);
    assert.equal(controller.getSnapshot().auth?.access, 'ANONYMOUS');
  }
);

test(
  'SELF_ONLY remains self-only and a service failure cannot masquerade as anonymous success',
  async () => {
    const pending = { ...member, user: { ...member.user!, status: 'PENDING' }, access: 'SELF_ONLY' };
    const controller = new SessionController(async () => Response.json(pending));
    await controller.refresh();
    assert.equal(controller.getSnapshot().auth?.access, 'SELF_ONLY');
    const broken = new SessionController(async () => Response.json({ error: { code: 'SERVICE_NOT_READY' } }, { status: 503 }));
    await broken.refresh();
    assert.equal(broken.getSnapshot().ready, false);
    assert.equal(broken.getSnapshot().auth, null);
  }
);
