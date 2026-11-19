import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { createTestFixture } from '../../backend/scripts/f06-qa-fixture.mjs';

const base = 'http://127.0.0.1:3001/api/auth/', origin = 'http://127.0.0.1:5174';
const scope = process.argv[2] ?? 'core', results = [];
const fixture = await createTestFixture();
const before = await fixture.snapshot();
export function browser() {
  const jar = new Map();
  let csrf;
  return {
    jar,
    get csrf() { return csrf; },
    token: () => jar.get('sh_session_test'),
    async request(path,
      method = 'GET',
      body,
      extra = {}) {
      const headers = {
        Connection: 'close',
        Origin: origin,
        ...(jar.size ? { Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') } : {}),
        ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...extra
      };
      for (const key of Object.keys(headers)) if (headers[key] === null) delete headers[key];
      const response = await fetch(base + path,
        { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(8000) });
      const cookies = response.headers.getSetCookie();
      for (const cookie of cookies) {
        const pair = cookie.split(';')[0], at = pair.indexOf('=');
        if (pair.slice(at + 1)) jar.set(pair.slice(0, at), pair.slice(at + 1)); else jar.delete(pair.slice(0, at));
      }
      const value = response.status === 204 ? null : await response.json();
      if (value?.csrfToken) csrf = value.csrfToken;
      return { status: response.status, body: value, headers: response.headers, cookies };
    }
  };
}
async function login(user,
  b = browser()) {
  await b.request('session');
  assert.equal((await b.request('login', 'POST', { email: user.email, password: user.password })).status, 200);
  return b;
}
async function scenario(name,
  run) {
  try {
    await run();
    results.push({ name, result: 'PASS' });
  } catch {
    results.push({ name, result: 'FAIL', values: 'hidden' });
    process.exitCode = 1;
  }
}
try {
  if (scope === 'core') {
    await scenario('role-email-credential-restoration-revokes',
      async () => {
        for (const kind of ['role', 'email', 'credential']) {
          const u = await fixture.create(), b = await login(u);
          if (kind === 'role') {
            await fixture.change(u.id, { role: 'SUPER_ADMIN' });
            await fixture.change(u.id, { role: 'MEMBER' });
          }
          if (kind === 'email') {
            await fixture.change(u.id, { email: u.email.replace('f06.', 'f06.changed.') });
            await fixture.change(u.id, { email: u.email });
          }
          if (kind === 'credential') {
            await fixture.change(u.id, { credential: 'F06-replacement-synthetic-password' });
            await fixture.change(u.id, { credential: u.password });
          }
          assert.equal((await b.request('me')).status, 401);
        }
      });
    await scenario('status-issuance-and-self-only',
      async () => {
        for (const status of ['REJECTED', 'SUSPENDED', 'WITHDRAWN']) {
          const u = await fixture.create({ status }), b = browser();
          await b.request('session');
          const r = await b.request('login', 'POST', { email: u.email, password: u.password });
          assert.equal(r.status, status === 'REJECTED' ? 200 : 403);
          assert.equal(status === 'REJECTED' ? r.body.access === 'SELF_ONLY' : !b.token(), true);
        }
      });
    await scenario('logout-touch-login-race-cannot-restore-old-session',
      async () => {
        const u = await fixture.create(), b = await login(u), old = b.token(), csrf = b.csrf;
        const clone = () => {
          const c = browser();
          c.jar.set('sh_session_test', old);
          return c;
        };
        const calls = await Promise.all([clone().request('me'),
        clone().request('logout', 'POST', undefined, { 'X-CSRF-Token': csrf }),
        clone().request('login', 'POST', { email: u.email, password: u.password }, { 'X-CSRF-Token': csrf })]);
        assert.equal(calls.every(r => [200, 204, 403].includes(r.status)), true);
        assert.equal((await clone().request('me')).status, 401);
        assert.equal((await fixture.sessions(u.id)).some(s => s.revokedAt !== null), true);
      });
    await scenario('readonly-no-touch-and-absolute-expiry',
      async () => {
        const u = await fixture.create(), b = await login(u), s = (await fixture.sessions(u.id))[0];
        await b.request('session');
        const t = (await fixture.sessions(u.id))[0];
        assert.equal(s.lastSeenAt.getTime() === t.lastSeenAt.getTime() && s.idleExpiresAt.getTime() === t.idleExpiresAt.getTime(),
          true);
        assert.equal(Math.abs(s.absoluteExpiresAt.getTime() - s.lastSeenAt.getTime() - 28800000) < 10, true);
        assert.equal(Math.abs(s.idleExpiresAt.getTime() - s.lastSeenAt.getTime() - 1800000) < 10, true);
        await fixture.expire(u.id, 'absolute');
        assert.equal((await b.request('me')).status, 401);
        assert.equal((await b.request('session')).body.access, 'ANONYMOUS');
      });
    await scenario('real-origin-csrf-cookie-and-safe-input',
      async () => {
        const u = await fixture.create(), b = browser();
        await b.request('session');
        const valid = { email: u.email, password: u.password };
        for (const value of [null, 'null', 'http://localhost:5174', 'http://127.0.0.1:5173', 'https://evil.invalid']) assert.equal((await b.request('login', 'POST', valid, { Origin: value })).status, 403);
        assert.equal((await b.request('login', 'POST', valid, { 'X-CSRF-Token': 'forged' })).status, 403);
        const other = browser();
        await other.request('session');
        assert.equal((await b.request('login', 'POST', valid, { 'X-CSRF-Token': other.csrf })).status, 403);
        for (const body of [{ ...valid, role: 'SUPER_ADMIN' },
        { email: { '$ne': null }, password: u.password },
        { email: u.email, password: 'x\0y' }]) {
          const r = await b.request('login', 'POST', body);
          assert.equal(r.status, 400);
          assert.equal(JSON.stringify(r.body).includes(u.email) || JSON.stringify(r.body).includes(u.password), false);
          assert.equal(r.headers.get('cache-control'), 'no-store');
        }
        const logged = await b.request('login', 'POST', valid);
        assert.equal(logged.status, 200);
        assert.equal(logged.cookies.some(c => c.startsWith('sh_session_test=') && c.includes('HttpOnly') && c.includes('SameSite=Lax') && c.includes('Path=/api')
          && !c.includes('Domain=')),
          true);
        assert.equal((await b.request('me', 'GET', undefined, { Cookie: `sh_session_test=${b.token()}; sh_session_test=${b.token()}` })).status,
          401);
        assert.equal((await b.request('logout', 'POST', undefined, { 'X-CSRF-Token': other.csrf })).status, 403);
        assert.equal((await b.request('me')).status, 200);
      });
    await scenario('atomic-email-throttle-and-indistinguishable-failure',
      async () => {
        const u = await fixture.create(), b = browser();
        await b.request('session');
        const missing = await b.request('login', 'POST', { email: 'f06.absent@space-hub.invalid', password: 'wrong' });
        const wrong = await b.request('login', 'POST', { email: u.email, password: 'wrong' });
        assert.equal(missing.status, 401);
        assert.equal(wrong.status, 401);
        assert.equal(missing.body.error.code, wrong.body.error.code);
        assert.equal(missing.body.error.message, wrong.body.error.message);
        const v = await fixture.create();
        const r = await Promise.all(Array.from({ length: 8 }, () => b.request('login', 'POST', { email: v.email, password: 'wrong' })));
        assert.equal(r.filter(x => x.status === 401).length, 5);
        assert.equal(r.filter(x => x.status === 429).length, 3);
        assert.equal(r.filter(x => x.status === 429).every(x => /^\d+$/.test(x.headers.get('retry-after') ?? '') && +x.headers.get('retry-after') > 0
          && +x.headers.get('retry-after') <= 900),
          true);
      });
  }
  if (scope === 'restart') await scenario('server-restart-preserves-session',
    async () => {
      const u = await fixture.create(), b = await login(u);
      console.log('F06_RESTART_READY_TOKEN_IN_MEMORY');
      const line = createInterface({ input: process.stdin, output: process.stdout });
      await line.question('');
      line.close();
      assert.equal((await b.request('me')).status, 200);
      assert.equal((await b.request('logout', 'POST')).status, 204);
    });
  if (scope === 'absolute-cap') await scenario('touch-capped-at-absolute-boundary',
    async () => {
      const u = await fixture.create(), b = await login(u);
      await fixture.nearAbsolute(u.id);
      const r = await b.request('me');
      assert.equal(r.status, 200);
      assert.equal(r.body.session.idleExpiresAt, r.body.session.absoluteExpiresAt);
      await new Promise(resolve => setTimeout(resolve, 5100));
      assert.equal((await b.request('me')).status, 401);
    });
  if (scope === 'ip-limit') await scenario('ip-throttle-atomic-cross-account',
    async () => {
      const budget = await fixture.ipBudget();
      assert.equal(Date.parse(budget.resetAt) - Date.now() > 30000, true);
      const b = browser();
      await b.request('session');
      const beforeBoundary = Math.max(0, budget.remaining - 3), allowedAtBoundary = Math.min(3, budget.remaining);
      for (let i = 0; i < beforeBoundary; i++) {
        const r = await b.request('login', 'POST', { email: `f06.ip${i}.${Date.now()}@space-hub.invalid`, password: 'wrong' });
        assert.equal(r.status, 401);
      }
      const r = await Promise.all(Array.from({ length: 6 },
        (_, i) => b.request('login', 'POST', { email: `f06.boundary${i}.${Date.now()}@space-hub.invalid`, password: 'wrong' })));
      assert.equal(r.filter(x => x.status === 401).length, allowedAtBoundary);
      assert.equal(r.filter(x => x.status === 429).length, 6 - allowedAtBoundary);
      assert.equal(r.filter(x => x.status === 429).every(x => x.body.error.code === 'AUTH_RATE_LIMITED' && /^\d+$/.test(x.headers.get('retry-after') ?? '')),
        true);
      results.push({
        name: 'ip-budget-evidence',
        result: 'PASS',
        initialCount: budget.count,
        preBoundaryAllowed: beforeBoundary,
        concurrentAllowed: allowedAtBoundary,
        concurrentBlocked: 6 - allowedAtBoundary
      });
    });
} finally {
  await fixture.close();
  const after = await createTestFixture();
  const state = await after.snapshot();
  await after.close();
  results.push({
    name: 'synthetic-cleanup-and-markers',
    result: state.users === before.users && state.credentials === before.credentials && state.events === before.events
      && state.bootstrapComplete === before.bootstrapComplete
      && state.marker === before.marker
      ? 'PASS'
      : 'FAIL'
  });
}
mkdirSync(new URL('../reports/F06/', import.meta.url), { recursive: true });
const out = { scope, at: new Date().toISOString(), retry: 0, results };
writeFileSync(new URL(`../reports/F06/http-${scope}.json`, import.meta.url), JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify(out));
