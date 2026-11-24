import assert from 'node:assert/strict';
import { setTimeout } from 'node:timers/promises';
import { createBuildingFixture } from './f18-qa-fixture.mjs';

let fixture;
let step = 'arguments';
const observed = {};

async function auth(browser, path, method = 'GET', body, expected = 200) {
  const result = await browser.auth(path, method, body);
  observed.status = result.status;
  observed.code = result.body?.error?.code ?? null;
  assert.equal(result.status, expected);
  return result;
}

async function operator() {
  const user = await fixture.create({ role: 'SUPER_ADMIN' });
  const browser = fixture.browser();
  await auth(browser, 'session');
  await auth(browser, 'login', 'POST', { email: user.email, password: user.password });
  const enrollment = (await auth(browser, 'mfa/enrollment/start', 'POST', { password: user.password })).body;
  await auth(browser, 'mfa/enrollment/confirm', 'POST', { enrollmentId: enrollment.enrollmentId, code: fixture.otp(enrollment.secret) });
  return { user, browser };
}

async function waitForBlocker(release, deadline) {
  const stop = Math.min(Date.now() + 2000, new Date(deadline).getTime() - 100);
  while (Date.now() < stop) {
    if (await release.waiting()) return;
    await setTimeout(10);
  }
  throw new Error('Actual database wait not observed');
}

async function passDeadline(expiresAt) {
  const remaining = new Date(expiresAt).getTime() + 60 - Date.now();
  if (remaining > 11000) throw new Error('Deadline outside bounded wait');
  if (remaining > 0) await setTimeout(remaining);
}

try {
  if (process.argv.slice(2).join(' ') !== 'test') throw new Error();
  fixture = await createBuildingFixture();
  await fixture.startApi();
  const results = [];
  for (const [kind, action] of [['IDLE', 'update'], ['ABSOLUTE', 'noop'], ['FRESH', 'deactivate']]) {
    step = 'building-wait-' + kind;
    const { user, browser } = await operator();
    const created = await browser.request('/api/admin/buildings', 'POST', { name: fixture.name(kind) });
    assert.equal(created.status, 201);
    const building = created.body.building;
    const before = await fixture.inspectBuilding(building.id);
    const release = await fixture.holdOperating(building.id);
    const deadline = await fixture.prepareBuildingDeadline(user, kind);
    const body = action === 'deactivate'
      ? { expectedVersion: building.version, reason: 'Synthetic time boundary' }
      : {
        name: building.name,
        address: action === 'noop' ? building.address : 'Synthetic changed',
        locationGuide: building.locationGuide,
        expectedVersion: building.version
      };
    const path = '/api/admin/buildings/' + building.id + (action === 'deactivate' ? '/deactivate' : '');
    const pending = browser.request(path, action === 'deactivate' ? 'POST' : 'PATCH', body);
    try {
      await waitForBlocker(release, deadline.expiresAt);
      await passDeadline(deadline.expiresAt);
    } finally {
      await release();
    }
    const response = await pending;
    observed.status = response.status;
    observed.code = response.body?.error?.code ?? null;
    assert.equal(response.status, kind === 'FRESH' ? 403 : 401);
    assert.equal(response.body.error.code, kind === 'FRESH' ? 'MFA_FRESH_REQUIRED' : 'SESSION_INVALID');
    assert.deepEqual(await fixture.inspectBuilding(building.id), before);
    results.push({
      kind,
      action,
      actualDatabaseWait: true,
      rejectedAfterDeadline: true,
      buildingAndAuditUnchanged: true
    });
  }

  step = 'create-unique-wait-fresh';
  const { user, browser } = await operator();
  const name = fixture.name('unique wait');
  const release = await fixture.holdBuildingName(name);
  const deadline = await fixture.prepareBuildingDeadline(user, 'FRESH');
  const pending = browser.request('/api/admin/buildings', 'POST', { name });
  try {
    await waitForBlocker(release, deadline.expiresAt);
    await passDeadline(deadline.expiresAt);
  } finally {
    await release();
  }
  const response = await pending;
  observed.status = response.status;
  observed.code = response.body?.error?.code ?? null;
  assert.equal(response.status, 403);
  assert.equal(response.body.error.code, 'MFA_FRESH_REQUIRED');
  // Admin read still accepts valid but non-fresh MFA, proving the failed create
  // did not leave its post-wait Building/Event writes committed.
  const list = await browser.request('/api/admin/buildings?q=' + encodeURIComponent(name));
  assert.equal(list.status, 200);
  assert.equal(list.body.items.length, 0);
  await fixture.close();
  fixture = null;
  console.log(JSON.stringify({
    event: 'F18_TIME_BOUNDARY_VERIFIED',
    timestamp: new Date().toISOString(),
    target: 'test',
    cases: results,
    uniqueWaitCreateRolledBackAfterFreshExpiry: true,
    ownedCleanupAndBaselinePreserved: true,
    values: 'hidden'
  }));
} catch {
  console.log(JSON.stringify({ event: 'F18_TIME_BOUNDARY_FAILED', step, observed, values: 'hidden' }));
  process.exitCode = 1;
} finally {
  if (fixture) {
    try {
      await fixture.close();
    } catch {
      console.error('F18 time boundary cleanup failed; values hidden');
      process.exitCode = 1;
    }
  }
}
