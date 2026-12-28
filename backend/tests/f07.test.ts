import 'reflect-metadata';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/common/prisma/prisma.service.js';
import { configureHttp, type RequestLog } from '../src/common/http/configure.js';
import { AuthError, AuthSecurity, tokenHash, type AuthConfig } from '../src/modules/auth/auth-security.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { SignupService } from '../src/modules/auth/signup.service.js';
import { signupInput } from '../src/modules/auth/signup-policy.js';
import { verifyPassword } from '../src/modules/auth/password.service.js';
import { fetchClosed, syntheticConfig, syntheticMfaConfig, withBrowserCleanup } from './fixtures.js';

const config: AuthConfig = {
  target: 'test',
  secret: 'A'.repeat(43),
  origin: 'http://127.0.0.1:5174',
  secure: false
};
const base = {
  email: 'signup.fixture@space-hub.invalid',
  name: 'Synthetic signup',
  password: 'Synthetic phrase 15+',
  noticeVersion: 'local-signup-v1'
};
const hasCode = (code: string) => (error: unknown) => error instanceof AuthError && error.code === code;
function anonymous() {
  const security = new AuthSecurity(config);
  const token = security.anonymous({ cookie: () => { } } as unknown as Response);
  return {
    security,
    token,
    headers: {
      Origin: config.origin,
      Cookie: `sh_csrf_test=${token}`,
      'X-CSRF-Token': token
    }
  };
}
function request(headers: Record<string, string>): Request {
  return {
    headers: Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])),
    ip: '127.0.0.1',
    socket: { remoteAddress: '127.0.0.1' }
  } as Request;
}

test('F07 policy: code-point bounds, original Unicode/spaces, local blocklist, fields and notice', () => {
  for (const password of ['x'.repeat(15), 'x'.repeat(128), '🙂'.repeat(15), '  café 유니코드 phrase  ', 'e\u0301'.repeat(8)]) assert.equal(signupInput({ ...base, password }).password, password);
  for (const password of [
    'x'.repeat(14),
    'x'.repeat(129),
    '🙂'.repeat(14),
    '🙂'.repeat(129),
    'PASSWORDPASSWORD',
    '123456789012345',
    'x'.repeat(15) + '\0',
    'x'.repeat(15) + '\uD800',
    '\uDC00' + 'x'.repeat(15)
  ]) assert.throws(() => signupInput({ ...base, password }), hasCode('PASSWORD_POLICY_FAILED'));
  assert.equal(signupInput({
    ...base,
    email: ' SIGNUP.FIXTURE@SPACE-HUB.INVALID ',
    name: ' Synthetic '
  }).email, base.email);
  for (const department of [undefined, '', '  ', '\u3000']) assert.equal(Object.hasOwn(signupInput({ ...base, ...(department === undefined ? {} : { department }) }), 'department'), false);
  assert.equal(signupInput({ ...base, department: '  Synthetic department  ' }).department, 'Synthetic department');
  for (const body of [
    null,
    [],
    { ...base, role: 'SUPER_ADMIN' },
    { ...base, status: 'ACTIVE' },
    { ...base, passwordConfirmation: base.password },
    { ...base, name: {} },
    { ...base, department: null },
    { ...base, department: '\n' },
    { ...base, department: 'x'.repeat(101) },
    { ...base, email: 'not-email' }
  ]) assert.throws(() => signupInput(body), hasCode('VALIDATION_FAILED'));
  for (const noticeVersion of [undefined, null, 'legal-consent', 'local-signup-v2']) assert.throws(() => signupInput({ ...base, noticeVersion }), hasCode('NOTICE_VERSION_MISMATCH'));
});

test('F07 atomic creation returns only receipt, hashes exact original, rolls back failures and maps duplicate', async () => {
  type State = {
    users: unknown[];
    credentials: { passwordHash: string }[];
    events: unknown[]
  };
  const state: State = {
    users: [],
    credentials: [],
    events: []
  };
  let failure = '', calls = 0;
  const db = {
    $transaction: async (work: (tx: unknown) => Promise<void>) => {
      const before = structuredClone(state);
      try {
        await work({
          user: {
            create: async (input: unknown) => {
              if (failure === 'duplicate') throw Object.assign(new Error('PRIVATE_DB_SENTINEL'), { code: 'P2002' });
              state.users.push(input);
              return { id: 'synthetic' };
            }
          },
          passwordCredential: {
            create: async (input: { data: { passwordHash: string } }) => {
              state.credentials.push(input.data);
            }
          },
          memberSecurityEvent: {
            create: async (input: unknown) => {
              if (failure === 'event') throw new Error('PRIVATE_DB_SENTINEL');
              state.events.push(input);
            }
          },
          membershipReview: { create: async () => ({ id: 'review', round: 1, version: 1 }) },
          membershipReviewEvent: { create: async () => ({ id: 'review-event' }) },
          outboxEvent: { create: async () => ({ id: 'outbox' }) }
        });
      } catch (error) {
        Object.assign(state, before);
        throw error;
      }
    }
  } as unknown as PrismaService;
  const auth = {
    requireAnonymousSignup: async () => { }, reserveSignup: async () => {
      calls++;
    }
  } as unknown as AuthService;
  const service = new SignupService(db, auth), req = request({});
  const body = {
    ...base,
    password: '  café 유니코드 phrase  ',
    department: '   '
  };
  assert.deepEqual(await service.signup(req, body), { status: 'PENDING', nextAction: 'LOGIN' });
  assert.equal(state.users.length, 1);
  assert.equal(state.credentials.length, 1);
  assert.equal(state.events.length, 1);
  assert.equal(await verifyPassword(body.password, state.credentials[0]!.passwordHash), true);
  assert.equal(await verifyPassword(body.password.trim(), state.credentials[0]!.passwordHash), false);
  const written = state.users[0] as { data: Record<string, unknown> };
  assert.equal(written.data.status, 'PENDING');
  assert.equal(written.data.role, 'MEMBER');
  assert.equal(Object.hasOwn(written.data, 'department'), false);
  const event = state.events[0] as { data: Record<string, unknown> };
  assert.equal(event.data.reasonCode, 'DIRECT_SIGNUP_LOCAL_V1');
  assert.equal(Object.hasOwn(event.data, 'actorId'), false);
  const before = JSON.stringify(state);
  failure = 'event';
  await assert.rejects(() => service.signup(req, body), hasCode('SERVICE_NOT_READY'));
  assert.equal(JSON.stringify(state), before);
  failure = 'duplicate';
  await assert.rejects(() => service.signup(req, body), hasCode('SIGNUP_UNAVAILABLE'));
  assert.equal(JSON.stringify(state), before);
  assert.equal(calls, 3);
  await assert.rejects(() => service.signup(req, { ...base, role: 'SUPER_ADMIN' }), hasCode('VALIDATION_FAILED'));
  assert.equal(calls, 3);
});

test('F07 signup throttle uses separate domains and 3/10 limits, authenticated signup never touches idle', async () => {
  const counts = new Map<string, number>(), limits = new Map<string, number>();
  let writes = 0;
  const tx = {
    $queryRaw: async (sql: TemplateStringsArray, ...values: unknown[]) => {
      if (sql.join('').includes('auth_throttles')) {
        const key = values[0] as string;
        const limit = (values[2] as number) - 1;
        limits.set(key, limit);
        const count = Math.min((counts.get(key) ?? 0) + 1, limit + 1);
        counts.set(key, count);
        return [{ count }];
      }
      if (sql.join('').includes('auth_browser_contexts')) {
        return [{ bindingHash: 'synthetic', generation: 1, phase: 'OPEN', expiresAt: new Date(Date.now() + 1200000) }];
      }
      return [{
        id: 'synthetic',
        status: 'PENDING',
        role: 'MEMBER',
        authVersion: 1,
        issuedVersion: 1,
        absoluteExpiresAt: new Date(Date.now() + 28800000),
        idleExpiresAt: new Date(Date.now() + 1800000),
        tokenHash: tokenHash('A'.repeat(43)),
        revokedAt: null
      }];
    }, $executeRaw: async () => {
      writes++;
      return 1;
    },
  };
  const db = { $transaction: async (work: (tx: unknown) => unknown) => work(tx), $queryRaw: async () => [] } as unknown as PrismaService;
  const auth = new AuthService(db, config), anon = anonymous(), bucket = Math.floor(Date.now() / 900000);
  await auth.reserveSignup(base.email, '127.0.0.1');
  await auth.reserveSignup(base.email, '127.0.0.1');
  await auth.reserveSignup(base.email, '127.0.0.1');
  await assert.rejects(() => auth.reserveSignup(base.email, '127.0.0.1'), hasCode('AUTH_RATE_LIMITED'));
  const emailKey = tokenHash(anon.security.hmac('signup-email', `${bucket}:${base.email}`));
  const ipKey = tokenHash(anon.security.hmac('signup-ip', `${bucket}:127.0.0.1`));
  assert.equal(limits.get(emailKey), 3);
  assert.equal(limits.get(ipKey), 10);
  await assert.rejects(() => auth.login(request({ ...anon.headers, Cookie: `${anon.headers.Cookie}; sh_browser_test=${'A'.repeat(43)}` }), {} as Response, { email: base.email, password: base.password }), hasCode('INVALID_CREDENTIALS'));
  assert.equal(limits.get(tokenHash(anon.security.hmac('throttle-email', `${bucket}:${base.email}`))), 5);
  assert.equal(limits.get(tokenHash(anon.security.hmac('throttle-ip', `${bucket}:127.0.0.1`))), 100);
  const before = writes;
  await assert.rejects(() => auth.requireAnonymousSignup(request({ Origin: config.origin, Cookie: 'sh_session_test=' + 'A'.repeat(43) })), hasCode('SIGNUP_NOT_ALLOWED'));
  assert.equal(writes, before);
  const down = new AuthService({
    $transaction: async () => {
      throw new Error('PRIVATE_DB_SENTINEL');
    }
  } as unknown as PrismaService, config);
  await assert.rejects(() => down.reserveSignup(base.email, '127.0.0.1'), hasCode('SERVICE_NOT_READY'));
});

test('F07 HTTP contract: 201 no cookie, fixed policy/notice/409/503, parser/no-store and safe logs', async () => {
  const logs: RequestLog[] = [];
  let mode = '';
  const tx = {
    $queryRaw: async () => [{ count: 1 }],
    $executeRaw: async () => 1,
    user: {
      create: async () => {
        if (mode === 'duplicate') throw Object.assign(new Error('PRIVATE_DB_SENTINEL'), { code: 'P2002' });
        return { id: 'synthetic' };
      }
    },
    passwordCredential: { create: async () => { } },
    memberSecurityEvent: {
      create: async () => {
        if (mode === 'down') throw new Error('PRIVATE_DB_SENTINEL');
      }
    },
    membershipReview: { create: async () => ({ id: 'review', round: 1, version: 1 }) },
    membershipReviewEvent: { create: async () => ({ id: 'review-event' }) },
    outboxEvent: { create: async () => ({ id: 'outbox' }) }
  };
  const module = await Test.createTestingModule({ imports: [AppModule.register(syntheticConfig(), config, syntheticMfaConfig())] }).overrideProvider(PrismaService).useValue(withBrowserCleanup({ isReady: async () => true, $transaction: async (work: (tx: unknown) => unknown) => work(tx) })).compile();
  const app = module.createNestApplication<NestExpressApplication>({
    bodyParser: false,
    logger: false,
    forceCloseConnections: true
  });
  configureHttp(app, record => logs.push(record));
  await app.listen(0, '127.0.0.1');
  try {
    const url = (await app.getUrl()) + '/api/auth/signup', anon = anonymous();
    const send = (body: unknown, headers: Record<string, string> = anon.headers) => fetchClosed(url, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const success = await send(base);
    assert.equal(success.status, 201);
    assert.deepEqual(await success.json(), { status: 'PENDING', nextAction: 'LOGIN' });
    assert.equal(success.headers.has('set-cookie'), false);
    assert.equal(success.headers.get('cache-control'), 'no-store');
    for (const scenario of [{
      body: { ...base, password: 'short' },
      code: 'PASSWORD_POLICY_FAILED',
      status: 400
    }, {
      body: { ...base, noticeVersion: 'other' },
      code: 'NOTICE_VERSION_MISMATCH',
      status: 400
    }, {
      body: { ...base, role: 'SUPER_ADMIN' },
      code: 'VALIDATION_FAILED',
      status: 400
    }]) {
      const r = await send(scenario.body);
      assert.equal(r.status, scenario.status);
      assert.equal((await r.json() as { error: { code: string } }).error.code, scenario.code);
    }
    const origin = await send(base, { ...anon.headers, Origin: 'https://untrusted.invalid' });
    assert.equal(origin.status, 403);
    const csrf = await send(base, { ...anon.headers, 'X-CSRF-Token': 'PRIVATE_SENTINEL' });
    assert.equal(csrf.status, 403);
    for (const value of ['duplicate', 'down']) {
      mode = value;
      const r = await send(base);
      assert.equal(r.status, value === 'duplicate' ? 409 : 503);
      const text = await r.text();
      assert.equal(text.includes('PRIVATE_'), false);
      assert.equal(JSON.parse(text).error.code, value === 'duplicate' ? 'SIGNUP_UNAVAILABLE' : 'SERVICE_NOT_READY');
    }
    const invalid = await fetchClosed(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"password":"PRIVATE_SENTINEL"'
    });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.headers.get('cache-control'), 'no-store');
    assert.equal(JSON.stringify(logs).includes('PRIVATE_'), false);
    assert.equal(JSON.stringify(logs).includes(base.email), false);
    assert.equal(JSON.stringify(logs).includes(base.password), false);
  } finally {
    await app.close();
  }
});
