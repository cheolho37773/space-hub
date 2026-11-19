import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { createReviewFixture, createReviewBrowser } from '../../backend/scripts/f08-qa-fixture.mjs';
import { createTargetClient } from '../../backend/scripts/bootstrap-settings.mjs';

const attempt = process.argv[2];
if (!/^[123]$/.test(attempt ?? '')) throw new Error('Explicit attempt required');
const results = [];
let fixture;
let client;
let step = 'setup';
const prefix = '/api/admin/membership-applications';
function check(response, status) {
  assert.equal(response.status, status);
  assert.match(response.headers.get('cache-control') ?? '', /no-store/);
}
async function login(web, user) {
  check(await web.auth('session'), 200);
  check(await web.auth('login', 'POST', { email: user.email, password: user.password }), 200);
}
async function admin() {
  const user = await fixture.createOperator();
  const web = createReviewBrowser();
  await login(web, user);
  const enrollment = await web.auth('mfa/enrollment/start', 'POST', { password: user.password });
  check(enrollment, 200);
  check(await web.auth('mfa/enrollment/confirm', 'POST', {
    enrollmentId: enrollment.body.enrollmentId, code: fixture.otp(enrollment.body.secret)
  }), 200);
  return { web, user };
}
async function candidate() {
  const user = await fixture.directPending();
  const state = await fixture.inspect(user);
  const web = createReviewBrowser();
  await login(web, user);
  return { user, web, id: state.reviews[0].id };
}
async function scenario(name, run) {
  if (attempt === '3' && ['real-http-validation-origin-csrf-and-parser-no-store',
    'cursor-boundary-no-repeats-filter-binding-and-self-isolation'].includes(name)) return;
  step = name;
  await run();
  results.push({ name, result: 'PASS' });
}
try {
  fixture = await createReviewFixture();
  client = createTargetClient('migrate', 'test');
  await client.connect();
  const staff = await admin();
  const a = await candidate();
  const b = await candidate();
  await scenario('real-http-validation-origin-csrf-and-parser-no-store', async () => {
    for (const path of ['?limit=0', '?limit=51', '?limit=1.5', '?status=ACTIVE', '?cursor=bad', '?userId=x']) {
      check(await staff.web.request(prefix + path), 400);
    }
    check(await staff.web.request(prefix + '/not-a-uuid'), 400);
    for (const body of [[], {}, { expectedVersion: 0 }, { expectedVersion: {} }, { expectedVersion: 1, role: 'SUPER_ADMIN' }]) {
      check(await staff.web.request(prefix + '/' + a.id + '/approve', 'POST', body), 400);
    }
    for (const reason of ['', '   ', '😀'.repeat(501), 'control\u0000', 'control\t']) {
      check(await staff.web.request(prefix + '/' + a.id + '/reject', 'POST', { expectedVersion: 1, reason }), 400);
    }
    check(await staff.web.request(prefix + '/' + a.id + '/approve', 'POST', { expectedVersion: 1 }, { 'X-CSRF-Token': '' }), 403);
    check(await staff.web.request(prefix + '/' + a.id + '/approve', 'POST', { expectedVersion: 1 }, { Origin: 'http://localhost:5174' }), 403);
    const snapshot = staff.web.snapshot();
    for (const [path, body] of [[prefix + '/' + a.id + '/approve', '{'], [prefix + '/unknown/path', '{}']]) {
      const response = await fetch('http://127.0.0.1:3001' + path, {
        method: 'POST', headers: { Origin: 'http://127.0.0.1:5174', Cookie: snapshot.cookie,
          'X-CSRF-Token': snapshot.csrf, 'Content-Type': 'application/json' }, body
      });
      assert.ok([400, 404].includes(response.status));
      assert.match(response.headers.get('cache-control') ?? '', /no-store/);
      const value = await response.json();
      assert.equal(typeof value.requestId, 'string');
      assert.equal(JSON.stringify(value).includes(a.id), false);
    }
    assert.equal((await fixture.inspect(a.user)).memberStatus, 'PENDING');
  });
  await scenario('cursor-boundary-no-repeats-filter-binding-and-self-isolation', async () => {
    const first = await staff.web.request(prefix + '?limit=1');
    check(first, 200);
    assert.equal(first.body.items.length, 1);
    assert.equal(typeof first.body.nextCursor, 'string');
    const second = await staff.web.request(prefix + '?limit=1&cursor=' + encodeURIComponent(first.body.nextCursor));
    check(second, 200);
    assert.notEqual(first.body.items[0].id, second.body.items[0].id);
    check(await staff.web.request(prefix + '?status=REJECTED&cursor=' + encodeURIComponent(first.body.nextCursor)), 400);
    check(await a.web.request('/api/membership/application?userId=' + b.id), 400);
    check(await a.web.request('/api/membership/application/history?userId=' + b.id), 400);
    const own = await a.web.request('/api/membership/application/history');
    check(own, 200);
    assert.deepEqual(own.body.items.map(item => item.id), [a.id]);
    assert.equal(JSON.stringify(own.body).includes(b.id), false);
  });
  await scenario('500-unicode-boundary-plain-reason-and-simultaneous-resubmit', async () => {
    const reason = '😀'.repeat(495) + '<b>\nx';
    assert.equal([...reason].length, 500);
    check(await staff.web.request(prefix + '/' + a.id + '/reject', 'POST', { expectedVersion: 1, reason }), 200);
    await login(a.web, a.user);
    const own = await a.web.request('/api/membership/application');
    assert.equal(own.body.current.rejectionReason, reason);
    check(await b.web.request('/api/membership/application/resubmit', 'POST', {
      applicationId: a.id, expectedVersion: 2, name: 'Cannot change another applicant'
    }), 404);
    const payload = { applicationId: a.id, expectedVersion: 2, name: 'Independent QA profile', department: ' ' };
    const outcomes = await Promise.all([a.web.request('/api/membership/application/resubmit', 'POST', payload),
      a.web.request('/api/membership/application/resubmit', 'POST', payload)]);
    const statuses = outcomes.map(item => item.status).sort();
    assert.equal(statuses.filter(status => status === 200).length, 1);
    assert.ok(statuses.some(status => [401, 409].includes(status)));
    const final = await fixture.inspect(a.user);
    assert.equal(final.reviews.length, 2);
    assert.equal(final.reviews[0].rejectionReason, reason);
    assert.equal(final.reviews[0].snapshotName, a.user.name);
    assert.equal(final.reviews[1].snapshotDepartment, null);
    assert.equal(final.passwordOriginalMatches, true);
    assert.deepEqual(final.reviewEventKinds, ['SUBMITTED', 'REJECTED', 'RESUBMITTED']);
  });
  await scenario('lock-wait-rechecks-five-minute-freshness-in-real-db', async () => {
    const actor = await admin();
    await client.query('UPDATE app.sessions SET "mfaVerifiedAt"=clock_timestamp()-interval \'299 seconds\' WHERE "userId"=$1 AND "revokedAt" IS NULL', [actor.user.id]);
    await client.query('BEGIN');
    await client.query('SELECT id FROM app.users WHERE id=$1 FOR UPDATE', [actor.user.id]);
    const request = actor.web.request(prefix + '/' + b.id + '/approve', 'POST', { expectedVersion: 1 });
    await delay(1400);
    await client.query('COMMIT');
    const outcome = await request;
    check(outcome, 403);
    assert.equal(outcome.body.error.code, 'MFA_FRESH_REQUIRED');
    assert.equal((await fixture.inspect(b.user)).memberStatus, 'PENDING');
  });
  await scenario('lock-wait-rechecks-role-revocation-with-no-decision', async () => {
    const actor = await admin();
    await client.query('BEGIN');
    await client.query('SELECT id FROM app.users WHERE id=$1 FOR UPDATE', [actor.user.id]);
    await client.query('UPDATE app.users SET role=\'MEMBER\' WHERE id=$1', [actor.user.id]);
    const request = actor.web.request(prefix + '/' + b.id + '/approve', 'POST', { expectedVersion: 1 });
    await delay(300);
    await client.query('COMMIT');
    const outcome = await request;
    assert.ok([401, 403].includes(outcome.status));
    assert.match(outcome.headers.get('cache-control') ?? '', /no-store/);
    const state = await fixture.inspect(b.user);
    assert.equal(state.memberStatus, 'PENDING');
    assert.equal(state.reviews[0].version, 1);
    assert.deepEqual(state.reviewEventKinds, ['SUBMITTED']);
  });
  await scenario('resubmit-member-throttle-does-not-block-other-member-or-login', async () => {
    const c = await candidate();
    check(await staff.web.request(prefix + '/' + c.id + '/reject', 'POST', { expectedVersion: 1, reason: 'Synthetic technical throttle test' }), 200);
    await login(c.web, c.user);
    for (let i = 0; i < 3; i++) {
      check(await c.web.request('/api/membership/application/resubmit', 'POST', {
        applicationId: c.id, expectedVersion: 999, name: c.user.name
      }), 409);
    }
    const blocked = await c.web.request('/api/membership/application/resubmit', 'POST', {
      applicationId: c.id, expectedVersion: 2, name: c.user.name
    });
    check(blocked, 429);
    assert.match(blocked.headers.get('retry-after') ?? '', /^[1-9]\d*$/);
    await login(c.web, c.user);
    check(await b.web.request('/api/membership/application/resubmit', 'POST', {
      applicationId: b.id, expectedVersion: 1, name: b.user.name
    }), 409);
    const budget = await fixture.budget(c.user);
    assert.equal(budget.resubmitMemberRemaining, 0);
    assert.ok(budget.resubmitIpRemaining > 0);
  });
} catch (error) {
  process.exitCode = 1;
  results.push({ name: step, result: 'FAIL', reason: error?.name === 'AssertionError' ? 'ASSERTION' : 'ENVIRONMENT_OR_FIXTURE',
    ...(typeof error?.actual === 'number' ? { actual: error.actual, expected: error.expected } : {}), values: 'hidden' });
} finally {
  if (client) { await client.query('ROLLBACK').catch(() => {}); await client.end(); }
  if (fixture) {
    try { await fixture.close(); results.push({ name: 'own-fixtures-cleaned-existing-baseline-preserved', result: 'PASS' }); }
    catch { process.exitCode = 1; results.push({ name: 'cleanup-preservation', result: 'FAIL', values: 'hidden' }); }
  }
  mkdirSync(new URL('../reports/F08/', import.meta.url), { recursive: true });
  const report = { scope: 'independent-http', attempt: Number(attempt), timestamp: new Date().toISOString(), retry: 0, results };
  writeFileSync(new URL(`../reports/F08/http-${attempt}.json`, import.meta.url), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report));
}
