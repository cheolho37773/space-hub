import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { createMemberAdminFixture, createMemberAdminBrowser } from '../../backend/scripts/f09-qa-fixture.mjs';
import { createTargetClient } from '../../backend/scripts/bootstrap-settings.mjs';

const attempt = process.argv[2];
if (!/^[123]$/.test(attempt ?? '')) throw new Error('Explicit attempt required');
const prefix = '/api/admin/members';
const results = [];
let fixture;
let client;
let step = 'setup';
const check = (response, status) => {
  assert.equal(response.status, status);
  assert.match(response.headers.get('cache-control') ?? '', /no-store/);
};
async function login(web, user) {
  check(await web.auth('session'), 200);
  check(await web.auth('login', 'POST', { email: user.email, password: user.password }), 200);
}
async function admin() {
  const user = await fixture.create({ role: 'SUPER_ADMIN' });
  const web = createMemberAdminBrowser();
  await login(web, user);
  const pending = await web.auth('mfa/enrollment/start', 'POST', { password: user.password });
  check(pending, 200);
  check(await web.auth('mfa/enrollment/confirm', 'POST', {
    enrollmentId: pending.body.enrollmentId, code: fixture.otp(pending.body.secret)
  }), 200);
  return { user, web };
}
const change = (staff, user, action = 'suspend', expectedVersion = 1, reason = 'F09 independent synthetic reason') =>
  staff.web.request(prefix + '/' + user.id + '/' + action, 'POST', { expectedVersion, reason });
async function scenario(name, work) {
  step = name;
  await work();
  results.push({ name, result: 'PASS' });
}
try {
  fixture = await createMemberAdminFixture();
  client = createTargetClient('migrate', 'test');
  await client.connect();
  const staff = await admin();
  const member = await fixture.create();
  await scenario('actual-input-query-origin-csrf-parser-and-history-access', async () => {
    for (const body of [[], { q: 'x' }, { q: '😀'.repeat(255) }, { q: 'a\0b' }, { q: {} },
      { limit: 0 }, { limit: 51 }, { status: 'INVALID' }, { role: 'OWNER' }, { userId: member.id }]) {
      check(await staff.web.request(prefix + '/search', 'POST', body), 400);
    }
    check(await staff.web.request(prefix + '/search?q=synthetic', 'POST', {}), 400);
    check(await staff.web.request(prefix + '/' + member.id + '?reason=synthetic'), 400);
    check(await staff.web.request(prefix + '/' + member.id + '/suspend?status=ACTIVE', 'POST', { expectedVersion: 1, reason: 'Synthetic' }), 400);
    for (const body of [{ expectedVersion: 1 }, { expectedVersion: 1, reason: '😀'.repeat(501) },
      { expectedVersion: 1, reason: 'valid', status: 'ACTIVE' }, { expectedVersion: 1, reason: 'valid', actor: staff.user.id },
      { expectedVersion: 1, reason: 'valid', role: 'SUPER_ADMIN' }, { expectedVersion: {}, reason: 'valid' }]) {
      check(await staff.web.request(prefix + '/' + member.id + '/suspend', 'POST', body), 400);
    }
    check(await staff.web.request(prefix + '/search', 'POST', {}, { 'X-CSRF-Token': '' }), 403);
    const snapshot = staff.web.snapshot();
    const malformed = await fetch('http://127.0.0.1:3001' + prefix + '/search', {
      method: 'POST', headers: { Origin: 'http://127.0.0.1:5174', Cookie: snapshot.cookie,
        'X-CSRF-Token': snapshot.csrf, 'Content-Type': 'application/json' }, body: '{'
    });
    assert.equal(malformed.status, 400);
    assert.match(malformed.headers.get('cache-control') ?? '', /no-store/);
    const plain = await fixture.create({ role: 'SUPER_ADMIN' });
    const passwordOnly = createMemberAdminBrowser();
    await login(passwordOnly, plain);
    check(await passwordOnly.request(prefix + '/' + member.id + '/status-history'), 403);
    const self = createMemberAdminBrowser();
    await login(self, member);
    check(await self.request(prefix + '/' + member.id + '/status-history'), 403);
    check(await self.request(prefix + '/' + staff.user.id), 403);
    assert.equal((await fixture.inspect(member)).events.length, 0);
  });
  await scenario('search-is-readonly-and-cursors-bind-actor-and-member', async () => {
    const sessionRows = async () => (await client.query(
      'SELECT id,"lastSeenAt","idleExpiresAt" FROM app.sessions WHERE "userId"=$1 AND "revokedAt" IS NULL ORDER BY id', [staff.user.id]
    )).rows;
    const before = await sessionRows();
    const first = await staff.web.request(prefix + '/search', 'POST', { limit: 1 });
    check(first, 200);
    assert.ok(first.body.nextCursor);
    assert.deepEqual(await sessionRows(), before);
    const other = await admin();
    check(await other.web.request(prefix + '/search', 'POST', { limit: 1, cursor: first.body.nextCursor }), 400);
    const detail = await staff.web.request(prefix + '/' + member.id);
    check(detail, 200);
    assert.equal(Object.hasOwn(detail.body.member, 'reason'), false);
    assert.equal(Object.hasOwn(detail.body.member, 'authVersion'), false);
  });
  await scenario('real-user-lock-wait-rechecks-freshness-and-role', async () => {
    const target = await fixture.create();
    const stale = await admin();
    await fixture.ageFresh(stale.user, 299);
    let release = await fixture.holdUser(stale.user);
    let pending = change(stale, target);
    try { await delay(1400); } finally { await release(); }
    const expired = await pending;
    check(expired, 403);
    assert.equal(expired.body.error.code, 'MFA_FRESH_REQUIRED');
    assert.equal((await fixture.inspect(target)).events.length, 0);
    const revoked = await admin();
    release = await fixture.holdUser(revoked.user, { role: 'MEMBER' });
    pending = change(revoked, target);
    try { await delay(300); } finally { await release(); }
    const denied = await pending;
    assert.ok([401, 403].includes(denied.status));
    assert.deepEqual((await fixture.inspect(target)).events, []);
  });
  await scenario('latest-version-origin-proof-is-required-and-reasons-stay-admin-only', async () => {
    const target = await fixture.create();
    const reason = '<Synthetic F09 restricted history>\nIndependent reason';
    check(await change(staff, target, 'suspend', 1, reason), 200);
    const release = await fixture.holdUser(target, { role: 'SUPER_ADMIN' });
    await release();
    const state = await fixture.inspect(target);
    assert.equal(state.statusVersion, 3);
    const detail = await staff.web.request(prefix + '/' + target.id);
    assert.equal(detail.body.member.suspensionOrigin, 'UNKNOWN');
    assert.deepEqual(detail.body.member.allowedActions, []);
    const denied = await change(staff, target, 'reactivate', 3);
    check(denied, 409);
    assert.equal(denied.body.error.code, 'STATUS_ORIGIN_UNKNOWN');
    const history = await staff.web.request(prefix + '/' + target.id + '/status-history');
    check(history, 200);
    assert.equal(history.body.originKnown, false);
    assert.equal(history.body.items[0].reason, reason);
    assert.equal(history.body.items[0].nextVersion, 2);
    const list = await staff.web.request(prefix + '/search', 'POST', { q: target.email });
    assert.equal(JSON.stringify(list.body).includes(reason), false);
    const memberWeb = createMemberAdminBrowser();
    await login(memberWeb, member);
    check(await memberWeb.request(prefix + '/' + target.id + '/status-history'), 403);
    assert.equal((await fixture.inspect(target)).events.length, 1);
  });
  await scenario('search-throttle-concurrent-boundary-isolated-from-status-other-actor-login', async () => {
    // One planned fixed-window limit scenario, not failed-test retries.
    const remaining = 900000 - Date.now() % 900000;
    if (remaining < 20000) await delay(remaining + 50);
    const limited = await admin();
    const target = await fixture.create();
    for (let i = 0; i < 58; i++) {
      check(await limited.web.request(prefix + '/search', 'POST', { limit: 1 }), 200);
    }
    const boundary = await Promise.all(Array.from({ length: 4 }, () => limited.web.request(prefix + '/search', 'POST', { limit: 1 })));
    assert.deepEqual(boundary.map(item => item.status).sort(), [200, 200, 429, 429]);
    assert.match(boundary.find(item => item.status === 429).headers.get('retry-after') ?? '', /^[1-9]\d*$/);
    check(await change(limited, target), 200);
    check(await staff.web.request(prefix + '/search', 'POST', { limit: 1 }), 200);
    const freshLogin = createMemberAdminBrowser();
    await login(freshLogin, limited.user);
    check(await limited.web.request('/api/admin/membership-applications'), 200);
  });
} catch (error) {
  process.exitCode = 1;
  results.push({ name: step, result: 'FAIL', reason: error?.name === 'AssertionError' ? 'ASSERTION' : 'FIXTURE_OR_ENVIRONMENT',
    ...(typeof error?.actual === 'number' ? { actual: error.actual, expected: error.expected } : {}), values: 'hidden' });
} finally {
  if (client) await client.end();
  if (fixture) {
    try { await fixture.close(); results.push({ name: 'own-fixtures-cleaned-baselines-preserved', result: 'PASS' }); }
    catch { process.exitCode = 1; results.push({ name: 'cleanup-preservation', result: 'FAIL', values: 'hidden' }); }
  }
  mkdirSync(new URL('../reports/F09/', import.meta.url), { recursive: true });
  const report = { scope: 'independent-http', attempt: Number(attempt), timestamp: new Date().toISOString(), retry: 0, results };
  writeFileSync(new URL(`../reports/F09/http-${attempt}.json`, import.meta.url), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report));
}
