import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { createFloorFixture } from './f19-qa-fixture.mjs';

let fixture;
let step = 'arguments';
const observed = {};

async function call(browser, path, method = 'GET', body, expected = 200) {
  const result = await browser.request('/api/' + path, method, body);
  observed.status = result.status;
  observed.code = result.body?.error?.code ?? null;
  assert.equal(result.status, expected);
  return result;
}

async function login(browser, user) {
  await call(browser, 'auth/session');
  return call(browser, 'auth/login', 'POST', { email: user.email, password: user.password });
}

async function afterObservedWait(release, pending, change, expiresAt) {
  let failure;
  try {
    const stop = Math.min(Date.now() + 1700, expiresAt ? new Date(expiresAt).getTime() - 100 : Infinity);
    let waiting = false;
    while (Date.now() < stop) {
      if (await release.waiting()) {
        waiting = true;
        break;
      }
      await setTimeout(10);
    }
    if (!waiting) throw new Error('Actual database wait not observed');
    if (expiresAt) {
      const remaining = new Date(expiresAt).getTime() + 60 - Date.now();
      if (remaining > 1100) throw new Error('Deadline outside bounded wait');
      if (remaining > 0) await setTimeout(remaining);
    }
  } catch (error) {
    failure = error;
  } finally {
    await release(change);
  }
  const response = await pending;
  if (failure) throw failure;
  return response;
}

try {
  if (process.argv.slice(2).join(' ') !== 'smoke test') throw new Error();
  fixture = await createFloorFixture();
  await fixture.startApi();
  const admin = await fixture.create({ role: 'SUPER_ADMIN' });
  const member = await fixture.create();
  const staff = fixture.browser();
  const web = fixture.browser();
  await login(staff, admin);
  await login(web, member);
  await call(staff, 'admin/buildings/' + randomUUID() + '/floors', 'GET', undefined, 403);
  const enrollment = (await call(staff, 'auth/mfa/enrollment/start', 'POST', { password: admin.password })).body;
  await call(staff, 'auth/mfa/enrollment/confirm', 'POST', { enrollmentId: enrollment.enrollmentId, code: fixture.otp(enrollment.secret) });
  const beforeSession = (await call(staff, 'auth/session')).body;
  const beforeEpoch = await fixture.accountState(admin);
  const memberSession = (await call(web, 'auth/session')).body;

  step = 'create201-building-scoped-unique-and-safe-dto';
  const a = (await call(staff, 'admin/buildings', 'POST', { name: fixture.name('parent A') }, 201)).body.building;
  const b = (await call(staff, 'admin/buildings', 'POST', { name: fixture.name('parent B') }, 201)).body.building;
  const parentBefore = await fixture.inspectBuilding(a.id);
  const root = 'admin/buildings/' + a.id + '/floors';
  const publicRoot = 'buildings/' + a.id + '/floors';
  let first = (await call(staff, root, 'POST', { name: '  B1  ', sortOrder: 0 }, 201)).body.floor;
  const second = (await call(staff, root, 'POST', { name: '별관', sortOrder: 0 }, 201)).body.floor;
  const third = (await call(staff, root, 'POST', { name: '2층', sortOrder: 1 }, 201)).body.floor;
  const foreign = (await call(staff, 'admin/buildings/' + b.id + '/floors', 'POST', { name: 'B1', sortOrder: 0 }, 201)).body.floor;
  assert.equal(first.version, 1);
  assert.equal(first.name, 'B1');
  assert.equal(first.buildingId, a.id);
  assert.equal((await call(staff, root, 'POST', { name: ' b1 ', sortOrder: 5 }, 409)).body.error.code, 'FLOOR_NAME_CONFLICT');
  const memberList = await call(web, publicRoot);
  assert.equal(memberList.headers.get('cache-control'), 'no-store');
  for (const item of memberList.body.items) assert.deepEqual(Object.keys(item).sort(), ['id', 'buildingId', 'name', 'sortOrder'].sort());
  assert.deepEqual(Object.keys(first).sort(), ['id', 'buildingId', 'name', 'sortOrder', 'version', 'createdAt', 'updatedAt'].sort());

  step = 'ascending-tie-page-and-cursor-parent-scope';
  const expected = [first, second, third].sort((x, y) => x.sortOrder - y.sortOrder || x.createdAt.localeCompare(y.createdAt) || x.id.localeCompare(y.id)).map(row => row.id);
  assert.deepEqual(memberList.body.items.map(row => row.id), expected);
  const one = (await call(staff, root + '?limit=2')).body;
  assert.ok(one.nextCursor);
  const two = (await call(staff, root + '?limit=2&cursor=' + encodeURIComponent(one.nextCursor))).body;
  assert.deepEqual([...one.items, ...two.items].map(row => row.id), expected);
  await call(staff, 'admin/buildings/' + b.id + '/floors?cursor=' + encodeURIComponent(one.nextCursor), 'GET', undefined, 400);

  step = 'version-noop-stale-before-noop-and-parent-version-preserved';
  first = (await call(staff, root + '/' + first.id, 'PATCH', { name: 'B2', sortOrder: 2, expectedVersion: first.version })).body.floor;
  assert.equal(first.version, 2);
  const body = { name: first.name, sortOrder: first.sortOrder, expectedVersion: first.version };
  assert.deepEqual((await call(staff, root + '/' + first.id, 'PATCH', body)).body.floor, first);
  assert.equal((await call(staff, root + '/' + first.id, 'PATCH', { ...body, expectedVersion: 1 }, 409)).body.error.code, 'FLOOR_VERSION_CONFLICT');
  assert.equal((await fixture.inspectFloor(first.id)).events.length, 2);
  assert.deepEqual(await fixture.inspectBuilding(a.id), parentBefore);

  step = 'related-floor-and-parent-state-boundaries';
  const wrong = await call(staff, root + '/' + foreign.id, 'PATCH', { name: foreign.name, sortOrder: foreign.sortOrder, expectedVersion: foreign.version }, 404);
  const absent = await call(staff, root + '/' + randomUUID(), 'PATCH', body, 404);
  assert.equal(wrong.body.error.code, absent.body.error.code);
  assert.equal(wrong.body.error.code, 'FLOOR_NOT_FOUND');
  await call(web, root, 'GET', undefined, 403);
  let parent = (await call(staff, 'admin/buildings/' + a.id + '/deactivate', 'POST', { expectedVersion: a.version, reason: 'Synthetic inactive parent' })).body.building;
  await call(web, publicRoot, 'GET', undefined, 404);
  assert.equal((await call(staff, root)).body.items.length, 3);
  await call(staff, root, 'POST', { name: 'B3', sortOrder: 3 }, 409);
  await call(staff, root + '/' + first.id, 'PATCH', body, 409);
  parent = (await call(staff, 'admin/buildings/' + a.id + '/reactivate', 'POST', { expectedVersion: parent.version, reason: 'Synthetic active parent' })).body.building;
  assert.equal((await call(web, publicRoot)).body.items.length, 3);
  const afterEpoch = await fixture.accountState(admin);
  assert.equal(afterEpoch.authVersion, beforeEpoch.authVersion);
  assert.equal(afterEpoch.statusVersion, beforeEpoch.statusVersion);
  assert.equal(afterEpoch.profileVersion, beforeEpoch.profileVersion);
  const kept = (await call(staff, 'auth/session')).body;
  assert.deepEqual(kept.session, beforeSession.session);
  assert.deepEqual(kept.mfa, beforeSession.mfa);
  assert.deepEqual((await call(web, 'auth/session')).body.session, memberSession.session);

  step = 'real-parent-state-wait-rejects-without-floor-write';
  const parentHold = await fixture.holdFloorParent(a.id);
  const pendingCreate = staff.request('/api/' + root, 'POST', { name: 'After parent wait', sortOrder: 3 });
  const blockedCreate = await afterObservedWait(parentHold, pendingCreate, { status: 'INACTIVE' });
  observed.status = blockedCreate.status;
  observed.code = blockedCreate.body?.error?.code ?? null;
  assert.equal(blockedCreate.status, 409);
  assert.equal(blockedCreate.body.error.code, 'BUILDING_STATE_CONFLICT');
  assert.equal(await fixture.floorCount(a.id), 3);

  step = 'real-floor-wait-rechecks-recent-deadline';
  const beforeFloor = await fixture.inspectFloor(foreign.id);
  const floorHold = await fixture.holdFloor(foreign.id);
  const deadline = await fixture.prepareBuildingDeadline(admin, 'FRESH', 1000);
  const pendingChange = staff.request('/api/admin/buildings/' + b.id + '/floors/' + foreign.id, 'PATCH', { name: 'Must not change', sortOrder: 10, expectedVersion: foreign.version });
  const blockedChange = await afterObservedWait(floorHold, pendingChange, {}, deadline.expiresAt);
  observed.status = blockedChange.status;
  observed.code = blockedChange.body?.error?.code ?? null;
  assert.equal(blockedChange.status, 403);
  assert.equal(blockedChange.body.error.code, 'MFA_FRESH_REQUIRED');
  assert.deepEqual(await fixture.inspectFloor(foreign.id), beforeFloor);
  await fixture.close();
  fixture = null;
  console.log(JSON.stringify({
    event: 'F19_HTTP_VERIFIED',
    timestamp: new Date().toISOString(),
    target: 'test',
    create201DtoAndScopedUnique: true,
    ascendingTieAndSignedPages: true,
    versionNoopAndStaleConflict: true,
    parentVersionAndAuthMfaDeadlinesPreserved: true,
    foreignMissingFloor404: true,
    inactiveParentAdminReadOnly: true,
    actualParentWaitStateRechecked: true,
    actualFloorWaitFreshnessRechecked: true,
    ownedCleanupAndBaselinePreserved: true,
    values: 'hidden'
  }));
} catch {
  console.log(JSON.stringify({ event: 'F19_HTTP_FAILED', step, observed, values: 'hidden' }));
  process.exitCode = 1;
} finally {
  if (fixture) {
    try {
      await fixture.close();
    } catch {
      console.error('F19 owned cleanup failed; values hidden');
      process.exitCode = 1;
    }
  }
}
