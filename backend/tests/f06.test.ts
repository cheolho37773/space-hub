import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Request, Response } from 'express';
import { AuthSecurity, AuthError, tokenHash, type AuthConfig } from '../src/modules/auth/auth-security.js';
import { AuthService, type Actor } from '../src/modules/auth/auth.service.js';
import { SessionGuard, ActiveMemberGuard, AdminMfaGuard } from '../src/modules/auth/auth.guards.js';
import type { PrismaService } from '../src/common/prisma/prisma.service.js';
import type { ExecutionContext } from '@nestjs/common';
import { unitHttpApp, fetchClosed, withBrowserContext } from './fixtures.js';
const config: AuthConfig = {
  target: 'test',
  secret: 'A'.repeat(43),
  origin: 'http://127.0.0.1:5174',
  secure: false
};
const request = (headers: Record<string, string> = {}): Request => ({
  headers,
  ip: '127.0.0.1',
  socket: { remoteAddress: '127.0.0.1' }
} as Request);
function response() {
  const cookies: Record<string, string> = {};
  const res = {
cookie: (name: string, value: string) => {
      cookies[name] = value;
    }, clearCookie: (name: string) => {
      delete cookies[name];
    }
} as unknown as Response;
  return { res, cookies };
}
const isCode = (code: string) => (e: unknown) => e instanceof AuthError && e.code === code;
test('F06 CSRF binds target, signed issue time, session hash, exact origin; strict cookies reject ambiguity', () => {
  const security = new AuthSecurity(config), { res, cookies } = response(), now = 1800000000000;
  const csrf = security.anonymous(res, now), cookie = `${security.csrfName}=${cookies[security.csrfName]}`;
  const req = request({
    cookie,
    'x-csrf-token': csrf,
    origin: config.origin
  });
  security.origin(req);
  security.csrf(req, undefined, now + 899999);
  assert.throws(() => security.csrf(req, undefined, now + 900000), isCode('CSRF_INVALID'));
  assert.throws(() => security.csrf(req, undefined, now - 1), isCode('CSRF_INVALID'));
  for (const origin of ['', 'null', 'http://localhost:5174', 'http://127.0.0.1:5173', config.origin + '/']) assert.throws(() => security.origin(request({ origin })), isCode('ORIGIN_FORBIDDEN'));
  const hash = tokenHash('synthetic'), bound = security.sessionCsrf(hash);
  security.csrf(request({ 'x-csrf-token': bound }), hash);
  assert.throws(() => security.csrf(request({ 'x-csrf-token': bound }), tokenHash('other')), isCode('CSRF_INVALID'));
  assert.throws(() => security.csrf(request({ 'x-csrf-token': '한'.repeat(43) }), hash), isCode('CSRF_INVALID'));
  const dev = new AuthSecurity({
    ...config,
    target: 'dev',
    origin: 'http://127.0.0.1:43122'
  });
  assert.notEqual(dev.sessionCsrf(hash), bound);
  assert.notEqual(dev.sessionName, security.sessionName);
  for (const value of [
    'sh_session_test=x; sh_session_test=y',
    'sh_session_test=%00',
    'broken',
    'sh_session_test="x"',
    'sh_session_test=abc=def'
  ]) assert.throws(() => security.sessionToken(request({ cookie: value })), isCode('SESSION_INVALID'));
  assert.throws(() => new AuthSecurity({ ...config, origin: 'http://0.0.0.0:5174' }));
});
function actor(overrides: Partial<Actor> = {}): Actor {
  const now = Date.now();
  return {
    id: 'synthetic',
    email: 'member@space-hub.invalid',
    name: 'Synthetic',
    status: 'ACTIVE',
    role: 'MEMBER',
    authVersion: 2,
    issuedVersion: 2,
    absoluteExpiresAt: new Date(now + 28800000),
    idleExpiresAt: new Date(now + 1800000),
    tokenHash: tokenHash('A'.repeat(43)),
    revokedAt: null,
    mfaVerifiedAt: null,
    ...overrides
  };
}
function service(row: Actor | null, updated = 1) {
  const queries: string[] = [], writes: unknown[][] = [];
  const tx = {
$queryRaw: async (sql: TemplateStringsArray) => {
      queries.push(sql.join('?'));
      return row ? [row] : [];
    }, $executeRaw: async (_sql: TemplateStringsArray, ...values: unknown[]) => {
      writes.push(values);
      return updated;
    }
};
  const db = withBrowserContext({ $transaction: async (work: (tx: unknown) => unknown) => work(tx) });
  return {
    auth: new AuthService(db as unknown as PrismaService, config),
    queries,
    writes
  };
}
test('F06 session read-only bootstrap, activity bounds, invalidation and failure-safe DB', async () => {
  const req = request({ cookie: 'sh_session_test=' + 'A'.repeat(43) }), { res } = response();
  const read = service(actor());
  const state = await read.auth.session(req, res);
  assert.equal(read.writes.length, 0);
  assert.equal(state.access, 'MEMBER');
  assert.equal(Object.hasOwn(state.user!, 'authVersion'), false);
  assert.equal(JSON.stringify(state).includes('tokenHash'), false);
  const bound = service(actor({ absoluteExpiresAt: new Date(Date.now() + 60000) }));
  await bound.auth.me(req);
  assert.equal(bound.writes.length, 1);
  assert.ok((bound.writes[0]![0] as Date) <= (bound.writes[0]![1] as Date));
  assert.equal((bound.writes[0]![1] as Date).getTime(), Date.parse((await bound.auth.session(req, res)).session!.absoluteExpiresAt));
  for (const row of [
    null,
    actor({ revokedAt: new Date() }),
    actor({ issuedVersion: 1 }),
    actor({ idleExpiresAt: new Date() }),
    actor({ absoluteExpiresAt: new Date() }),
    actor({ status: 'SUSPENDED' }),
    actor({ status: 'WITHDRAWN' })
  ]) {
    const invalid = service(row);
    await assert.rejects(() => invalid.auth.me(req), isCode('SESSION_INVALID'));
    assert.equal(invalid.writes.length, 0);
  }
  await assert.rejects(() => service(actor(), 0).auth.me(req), isCode('SESSION_INVALID'));
  for (const status of ['PENDING', 'REJECTED']) assert.equal((await service(actor({ status })).auth.me(req)).access, 'SELF_ONLY');
  const down = new AuthService({
$transaction: async () => {
      throw new Error('PRIVATE_DB_SENTINEL');
    }
} as unknown as PrismaService, config);
  await assert.rejects(() => down.session(request(), res), isCode('SERVICE_NOT_READY'));
  await assert.rejects(() => down.logout(request({ origin: config.origin }), res), isCode('SERVICE_NOT_READY'));
});
test('F06 guards use actual session and enforce active and permanent F17 MFA gate', async () => {
  let current = actor();
  const auth = { authenticate: async () => current } as unknown as AuthService;
  const req = {} as Request;
  const context = { switchToHttp: () => ({ getRequest: () => req }) } as ExecutionContext;
  assert.equal(await new SessionGuard(auth).canActivate(context), true);
  current = actor({ status: 'PENDING' });
  await assert.rejects(() => new ActiveMemberGuard(auth).canActivate(context), isCode('FORBIDDEN'));
  current = actor();
  await assert.rejects(() => new AdminMfaGuard(auth).canActivate(context), isCode('FORBIDDEN'));
  current = actor({ role: 'SUPER_ADMIN', mfaVerifiedAt: new Date() });
  await assert.rejects(() => new AdminMfaGuard(auth).canActivate(context), isCode('MFA_REQUIRED'));
});
test('F06 HTTP no-store fixed errors safe parser/log boundary and failure-safe session', async () => {
  const logs: unknown[] = [];
  const app = await unitHttpApp(log => logs.push(log));
  try {
    const base = await app.getUrl();
    for (const item of [{
      path: 'session',
      status: 503,
      code: 'SERVICE_NOT_READY'
    }, {
      path: 'me',
      status: 401,
      code: 'SESSION_REQUIRED'
    }]) {
      const r = await fetchClosed(`${base}/api/auth/${item.path}`);
      assert.equal(r.status, item.status);
      assert.equal(r.headers.get('cache-control'), 'no-store');
      assert.equal((await r.json() as { error: { code: string } }).error.code, item.code);
    }
    const forbidden = await fetchClosed(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://untrusted.invalid' },
      body: JSON.stringify({ email: 'PRIVATE_SENTINEL', password: 'PRIVATE_SENTINEL' })
    });
    assert.equal(forbidden.status, 403);
    assert.equal((await forbidden.json() as { error: { code: string } }).error.code, 'ORIGIN_FORBIDDEN');
    const invalid = await fetchClosed(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"password":"PRIVATE_SENTINEL"'
    });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.headers.get('cache-control'), 'no-store');
    assert.equal((await invalid.json() as { error: { code: string } }).error.code, 'INVALID_JSON');
    const missing = await fetchClosed(`${base}/api/auth/PRIVATE_SENTINEL`);
    assert.equal(missing.status, 404);
    assert.equal(missing.headers.get('cache-control'), 'no-store');
    assert.equal(JSON.stringify(logs).includes('PRIVATE_SENTINEL'), false);
  } finally {
    await app.close();
  }
});
