import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createBuildingFixture } from './f18-qa-fixture.mjs';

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

try {
  if (process.argv.slice(2).join(' ') !== 'smoke test') throw new Error();
  fixture = await createBuildingFixture();
  await fixture.startApi();
  const admin = await fixture.create({ role: 'SUPER_ADMIN' });
  const member = await fixture.create();
  const pending = await fixture.create({ status: 'PENDING' });
  const staff = fixture.browser();
  const web = fixture.browser();
  const waiting = fixture.browser();
  await login(staff, admin);
  await login(web, member);
  await login(waiting, pending);

  step = 'role-and-mfa-before-object-access';
  await call(staff, 'admin/buildings', 'GET', undefined, 403);
  await call(web, 'admin/buildings/' + randomUUID(), 'GET', undefined, 403);
  await call(waiting, 'buildings', 'GET', undefined, 403);
  const enrollment = (await call(staff, 'auth/mfa/enrollment/start', 'POST', { password: admin.password })).body;
  await call(staff, 'auth/mfa/enrollment/confirm', 'POST', { enrollmentId: enrollment.enrollmentId, code: fixture.otp(enrollment.secret) });
  const adminState = (await call(staff, 'auth/session')).body;
  const memberState = (await call(web, 'auth/session')).body;
  const adminEpoch = await fixture.accountState(admin);

  step = 'create201-fixed-zone-and-private-member-dto';
  const data = {
    name: fixture.name('A %_\\ literal'),
    address: 'Synthetic address',
    locationGuide: 'Synthetic\n\tplain guide'
  };
  let row = (await call(staff, 'admin/buildings', 'POST', data, 201)).body.building;
  const second = (await call(staff, 'admin/buildings', 'POST', { name: fixture.name('B') }, 201)).body.building;
  assert.equal(row.timeZone, 'Asia/Seoul');
  assert.equal(row.status, 'ACTIVE');
  assert.equal(row.version, 1);
  const publicResult = await call(web, 'buildings/' + row.id);
  assert.equal(publicResult.headers.get('cache-control'), 'no-store');
  assert.deepEqual(Object.keys(publicResult.body.building).sort(), ['id', 'name', 'address', 'locationGuide', 'timeZone'].sort());
  const detail = await call(staff, 'admin/buildings/' + row.id);
  assert.equal(detail.headers.get('cache-control'), 'no-store');
  assert.deepEqual(detail.body.reservationImpact, { state: 'NOT_IMPLEMENTED' });
  const created = await call(staff, 'admin/buildings', 'POST', { ...data, name: data.name.toUpperCase().replaceAll(' ', '  ') }, 409);
  assert.equal(created.body.error.code, 'BUILDING_NAME_CONFLICT');
  await call(staff, 'admin/buildings', 'POST', { name: fixture.name('invalid'), timeZone: 'UTC' }, 400);

  step = 'literal-search-and-scoped-page-readonly-deadlines';
  const query = 'q=' + encodeURIComponent(fixture.buildingNamespace);
  const list = (await call(web, 'buildings?' + query)).body;
  assert.deepEqual(new Set(list.items.map(item => item.id)), new Set([row.id, second.id]));
  const literal = (await call(web, 'buildings?q=' + encodeURIComponent('%_\\'))).body;
  assert.ok(literal.items.some(item => item.id === row.id));
  assert.ok(!literal.items.some(item => item.id === second.id));
  const first = (await call(staff, 'admin/buildings?' + query + '&limit=1')).body;
  assert.equal(first.items.length, 1);
  assert.ok(first.nextCursor);
  const next = (await call(staff, 'admin/buildings?' + query + '&limit=1&cursor=' + encodeURIComponent(first.nextCursor))).body;
  assert.equal(next.items.length, 1);
  assert.notEqual(next.items[0].id, first.items[0].id);
  assert.deepEqual((await call(staff, 'auth/session')).body.session, adminState.session);
  assert.deepEqual((await call(web, 'auth/session')).body.session, memberState.session);

  step = 'update-single-version-noop-stale-noop-and-audit';
  const update = {
    name: row.name,
    address: '  Synthetic changed address  ',
    locationGuide: null,
    expectedVersion: row.version
  };
  row = (await call(staff, 'admin/buildings/' + row.id, 'PATCH', update)).body.building;
  assert.equal(row.version, 2);
  assert.equal(row.address, update.address.trim());
  const unchanged = {
    name: row.name,
    address: row.address,
    locationGuide: row.locationGuide,
    expectedVersion: row.version
  };
  assert.deepEqual((await call(staff, 'admin/buildings/' + row.id, 'PATCH', unchanged)).body.building, row);
  const stale = await call(staff, 'admin/buildings/' + row.id, 'PATCH', { ...unchanged, expectedVersion: 1 }, 409);
  assert.equal(stale.body.error.code, 'BUILDING_VERSION_CONFLICT');
  assert.equal((await fixture.inspectBuilding(row.id)).events.length, 2);

  step = 'deactivate-hide-inactive-common-boundary-and-reactivate';
  row = (await call(staff, 'admin/buildings/' + row.id + '/deactivate', 'POST', { expectedVersion: row.version, reason: '  Synthetic closure\n\tuntil review  ' })).body.building;
  assert.equal(row.version, 3);
  assert.equal(row.status, 'INACTIVE');
  const absent = await call(web, 'buildings/' + randomUUID(), 'GET', undefined, 404);
  const inactive = await call(web, 'buildings/' + row.id, 'GET', undefined, 404);
  assert.equal(inactive.body.error.code, absent.body.error.code);
  assert.equal(inactive.body.error.code, 'BUILDING_NOT_FOUND');
  assert.ok(!(await call(web, 'buildings?' + query)).body.items.some(item => item.id === row.id));
  await assert.rejects(fixture.operating(row.id), error => error.code === 'BUILDING_STATE_CONFLICT');
  assert.equal((await call(staff, 'admin/buildings/' + row.id + '/deactivate', 'POST', { expectedVersion: row.version, reason: 'Synthetic repeat' }, 409)).body.error.code, 'BUILDING_STATE_CONFLICT');
  await call(staff, 'admin/buildings', 'POST', { name: row.name.toUpperCase() }, 409);
  await call(staff, 'admin/buildings/' + row.id + '/reactivate', 'POST', { expectedVersion: row.version, reason: ' ' }, 400);
  row = (await call(staff, 'admin/buildings/' + row.id + '/reactivate', 'POST', { expectedVersion: row.version, reason: 'Synthetic reopened' })).body.building;
  assert.equal(row.version, 4);
  assert.deepEqual(await fixture.operating(row.id), { id: row.id });
  assert.equal((await call(web, 'buildings/' + row.id)).body.building.id, row.id);

  step = 'minimal-history-and-auth-mfa-session-preservation';
  const history = (await call(staff, 'admin/buildings/' + row.id + '/events')).body.items;
  assert.equal(history.length, 4);
  assert.deepEqual(new Set(history.map(event => event.action)), new Set(['CREATED', 'UPDATED', 'DEACTIVATED', 'REACTIVATED']));
  for (const event of history) {
    assert.deepEqual(Object.keys(event).sort(), ['id', 'action', 'previousVersion', 'nextVersion', 'changedFields', 'reason', 'actor', 'createdAt'].sort());
    assert.deepEqual(Object.keys(event.actor).sort(), ['id', 'name']);
  }
  const afterEpoch = await fixture.accountState(admin);
  assert.equal(afterEpoch.authVersion, adminEpoch.authVersion);
  assert.equal(afterEpoch.statusVersion, adminEpoch.statusVersion);
  assert.equal(afterEpoch.profileVersion, adminEpoch.profileVersion);
  const kept = (await call(staff, 'auth/session')).body;
  assert.deepEqual(kept.session, adminState.session);
  assert.deepEqual(kept.mfa, adminState.mfa);
  await fixture.close();
  fixture = null;
  console.log(JSON.stringify({
    event: 'F18_HTTP_VERIFIED',
    timestamp: new Date().toISOString(),
    target: 'test',
    create201AndNormalVsAdminDtoNoStore: true,
    literalSearchAndSignedPages: true,
    normalizedDuplicateActiveAndInactive409: true,
    versionSingleIncrementNoopAndStaleNoop: true,
    statusReasonsAndPrivateHistory: true,
    inactiveSharedBoundaryDeniedAndReactivationRestored: true,
    authMfaVersionsAndReadonlyDeadlinesPreserved: true,
    ownedCleanupAndBaselinePreserved: true,
    actualReservations: 'NOT_IMPLEMENTED',
    values: 'hidden'
  }));
} catch {
  console.log(JSON.stringify({ event: 'F18_HTTP_FAILED', step, observed, values: 'hidden' }));
  process.exitCode = 1;
} finally {
  if (fixture) {
    try {
      await fixture.close();
    } catch {
      console.error('F18 owned cleanup failed; values hidden');
      process.exitCode = 1;
    }
  }
}
