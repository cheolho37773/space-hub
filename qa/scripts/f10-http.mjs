import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { createRoleAdminFixture, createRoleAdminBrowser } from '../../backend/scripts/f10-qa-fixture.mjs';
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
  const web = createRoleAdminBrowser();
  await login(web, user);
  const pending = await web.auth('mfa/enrollment/start', 'POST', { password: user.password });
  check(pending, 200);
  check(await web.auth('mfa/enrollment/confirm', 'POST', {
    enrollmentId: pending.body.enrollmentId, code: fixture.otp(pending.body.secret)
  }), 200);
  return { user, web };
}
const change = (staff, user, role = 'SUPER_ADMIN', expectedVersion = 1, reason = 'F10 independent synthetic reason') =>
  staff.web.request(prefix + '/' + user.id + '/role', 'POST', { expectedVersion, role, reason });
async function scenario(name, work) {
  step = name;
  await work();
  results.push({ name, result: 'PASS' });
}
try {
  fixture = await createRoleAdminFixture();
  client = createTargetClient('migrate', 'test');
  await client.connect();
  const staff = await admin();
  const target = await fixture.create();
  await scenario('actual-role-input-privacy-unsupported-flags-and-access', async () => {
    for (const extra of [{ buildingIds: [] }, { sensitiveAccess: true }, { permission: true },
      { status: 'ACTIVE' }, { actorId: staff.user.id }, { email: 'synthetic@space-hub.invalid' }]) {
      check(await staff.web.request(prefix + '/' + target.id + '/role', 'POST', {
        expectedVersion: 1, role: 'SUPER_ADMIN', reason: 'Synthetic input boundary', ...extra
      }), 400);
    }
    for (const role of ['BUILDING_ADMIN', [], {}, null]) {
      check(await staff.web.request(prefix + '/' + target.id + '/role', 'POST', { expectedVersion: 1, role, reason: 'Synthetic' }), 400);
    }
    check(await staff.web.request(prefix + '/' + target.id + '/role-history?limit=51'), 400);
    check(await staff.web.request(prefix + '/' + target.id + '/role-history?cursor=bad'), 400);
    const normal = createRoleAdminBrowser();
    await login(normal, target);
    check(await normal.request(prefix + '/' + target.id + '/role-history'), 403);
    const noMfaUser = await fixture.create({ role: 'SUPER_ADMIN' });
    const noMfa = createRoleAdminBrowser();
    await login(noMfa, noMfaUser);
    check(await noMfa.request(prefix + '/' + target.id + '/role-history'), 403);
    check(await staff.web.request(prefix + '/' + target.id + '/role', 'POST', {
      expectedVersion: 1, role: 'SUPER_ADMIN', reason: 'Synthetic'
    }, { 'X-CSRF-Token': '' }), 403);
    const state = await fixture.inspect(target);
    assert.equal(state.roleEvents.length, 0);
    const detail = await staff.web.request(prefix + '/' + target.id);
    assert.deepEqual(detail.body.member.allowedRoleChanges, ['SUPER_ADMIN']);
    for (const key of ['authVersion', 'passwordHash', 'mfa', 'sensitiveAccess', 'buildingIds']) {
      assert.equal(Object.hasOwn(detail.body.member, key), false);
    }
  });
  await scenario('role-history-is-readonly-and-only-its-audit-payload', async () => {
    const before = (await client.query('SELECT id,"lastSeenAt","idleExpiresAt" FROM app.sessions WHERE "userId"=$1 AND "revokedAt" IS NULL ORDER BY id', [staff.user.id])).rows;
    const history = await staff.web.request(prefix + '/' + target.id + '/role-history');
    check(history, 200);
    assert.deepEqual(history.body.items, []);
    assert.equal(history.body.nextCursor, null);
    const after = (await client.query('SELECT id,"lastSeenAt","idleExpiresAt" FROM app.sessions WHERE "userId"=$1 AND "revokedAt" IS NULL ORDER BY id', [staff.user.id])).rows;
    assert.deepEqual(after, before);
  });
  await scenario('real-user-lock-wait-role-change-rechecks-freshness-and-actor', async () => {
    const stale = await admin();
    await fixture.ageFresh(stale.user, 299);
    let release = await fixture.holdUser(stale.user);
    let pending = change(stale, target);
    try { await delay(1400); } finally { await release(); }
    const expired = await pending;
    check(expired, 403);
    assert.equal(expired.body.error.code, 'MFA_FRESH_REQUIRED');
    const revoked = await admin();
    release = await fixture.holdUser(revoked.user, { role: 'MEMBER' });
    pending = change(revoked, target);
    try { await delay(300); } finally { await release(); }
    const denied = await pending;
    assert.ok([401, 403].includes(denied.status));
    const state = await fixture.inspect(target);
    assert.equal(state.role, 'MEMBER');
    assert.equal(state.statusVersion, 1);
    assert.equal(state.roleEvents.length, 0);
  });
  await scenario('role-quota-concurrent-100-boundary-isolated-from-status-search-login', async () => {
    const remaining = 900000 - Date.now() % 900000;
    if (remaining < 20000) await delay(remaining + 50);
    const limited = await admin();
    const member = await fixture.create();
    // Planned one-window scenario: 98 conflicts + 4 concurrent requests, no automatic retries.
    for (let i = 0; i < 98; i++) check(await change(limited, member, 'MEMBER'), 409);
    const boundary = await Promise.all(Array.from({ length: 4 }, () => change(limited, member, 'MEMBER')));
    assert.deepEqual(boundary.map(value => value.status).sort(), [409, 409, 429, 429]);
    assert.match(boundary.find(value => value.status === 429).headers.get('retry-after') ?? '', /^[1-9]\d*$/);
    const state = await fixture.inspect(member);
    assert.equal(state.roleEvents.length, 0);
    check(await limited.web.request(prefix + '/search', 'POST', { limit: 1 }), 200);
    check(await limited.web.request(prefix + '/' + member.id + '/suspend', 'POST', { expectedVersion: 1, reason: 'Synthetic quota isolation' }), 200);
    check(await change(staff, target), 200);
    const fresh = createRoleAdminBrowser();
    await login(fresh, limited.user);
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
  mkdirSync(new URL('../reports/F10/', import.meta.url), { recursive: true });
  const report = { scope: 'independent-http', attempt: Number(attempt), timestamp: new Date().toISOString(), retry: 0, results };
  writeFileSync(new URL(`../reports/F10/http-${attempt}.json`, import.meta.url), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report));
}
