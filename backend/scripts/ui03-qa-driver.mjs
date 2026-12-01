import assert from 'node:assert/strict';
import { createResourceStateFixture } from './ui03-qa-fixture.mjs';

let fixture;
let step = 'arguments';
const observed = {};
async function call(web, path, method = 'GET', body, expected = 200) {
  const result = await web.request('/api/' + path, method, body);
  observed.status = result.status;
  observed.code = result.body?.error?.code ?? null;
  assert.equal(result.status, expected);
  return result;
}
async function login(web, user) {
  await call(web, 'auth/session');
  await call(web, 'auth/login', 'POST', { email: user.email, password: user.password });
}
try {
  const [scope, target, ...extra] = process.argv.slice(2);
  if (!['state', 'relations'].includes(scope) || target !== 'test' || extra.length) throw new Error();
  fixture = await createResourceStateFixture();
  await fixture.startApi();
  const admin = await fixture.create({ role: 'SUPER_ADMIN' });
  const member = await fixture.create();
  const staff = fixture.browser(), web = fixture.browser();
  await login(staff, admin);
  await login(web, member);
  const enroll = (await call(staff, 'auth/mfa/enrollment/start', 'POST', { password: admin.password })).body;
  await call(staff, 'auth/mfa/enrollment/confirm', 'POST', { enrollmentId: enroll.enrollmentId, code: fixture.otp(enroll.secret) });
  const authBefore = (await call(staff, 'auth/session')).body;
  const versions = await fixture.accountState(admin);
  step = 'owned-resource-setup';
  const building = (await call(staff, 'admin/buildings', 'POST', { name: fixture.name(scope) }, 201)).body.building;
  const b = 'admin/buildings/' + building.id;
  const makeFloor = async name => (await call(staff, b + '/floors', 'POST', { name, sortOrder: 0 }, 201)).body.floor;
  const floor = await makeFloor('B1');
  const f = b + '/floors/' + floor.id;
  const pub = `buildings/${building.id}/floors/${floor.id}`;
  const data = { name: 'Room', type: 'MEETING_ROOM', capacity: 5, guide: null, amenityIds: [] };
  const makeSpace = async (path, name) => (await call(staff, path + '/spaces', 'POST', { ...data, name }, 201)).body.space;
  const room = await makeSpace(f, 'Room');
  const roomPath = f + '/spaces/' + room.id;
  const reason = 'Synthetic UI03 reason';
  const transition = (version) => ({ expectedVersion: version, reason });
  if (scope === 'state') {
    step = 'floor-detail-and-hidden-state';
    const sibling = await makeFloor('별관');
    const siblingPath = b + '/floors/' + sibling.id;
    const siblingRoom = await makeSpace(siblingPath, 'Room');
    const closed = await makeSpace(f, 'Closed');
    const inactiveSpace = (await call(staff, f + '/spaces/' + closed.id + '/deactivate', 'POST', transition(1))).body.space;
    const closedBefore = await fixture.inspectResource('SPACE', closed.id);
    assert.deepEqual(Object.keys((await call(web, pub)).body.floor).sort(), ['id', 'buildingId', 'name', 'sortOrder'].sort());
    let currentFloor = (await call(staff, f + '/deactivate', 'POST', transition(1))).body.floor;
    assert.equal(currentFloor.status, 'INACTIVE');
    assert.equal(currentFloor.version, 2);
    const roomAfter = await fixture.inspectResource('SPACE', room.id);
    assert.equal(roomAfter.status, 'INACTIVE');
    assert.equal(roomAfter.version, 2);
    assert.deepEqual(await fixture.inspectResource('SPACE', closed.id), closedBefore);
    await call(web, pub, 'GET', undefined, 404);
    await call(web, pub + '/spaces/' + room.id, 'GET', undefined, 404);
    const visible = (await call(web, `buildings/${building.id}/floors`)).body.items;
    assert.equal(visible.some(row => row.id === floor.id), false);
    currentFloor = (await call(staff, f + '/reactivate', 'POST', transition(currentFloor.version))).body.floor;
    assert.equal((await fixture.inspectResource('SPACE', room.id)).status, 'INACTIVE');
    step = 'building-cascade-and-parent-only-restore';
    let currentBuilding = (await call(staff, b + '/deactivate', 'POST', transition(1))).body.building;
    assert.equal((await fixture.inspectResource('FLOOR', sibling.id)).status, 'INACTIVE');
    assert.equal((await fixture.inspectResource('SPACE', siblingRoom.id)).status, 'INACTIVE');
    assert.deepEqual(await fixture.inspectResource('SPACE', closed.id), closedBefore);
    currentBuilding = (await call(staff, b + '/reactivate', 'POST', transition(currentBuilding.version))).body.building;
    assert.equal((await fixture.inspectResource('FLOOR', floor.id)).status, 'INACTIVE');
    step = 'explicit-all-descendants-and-noop';
    const parentBefore = await fixture.inspectBuilding(building.id);
    const preview = (await call(staff, b + '/descendants/activation-preview', 'POST', { reason })).body;
    assert.deepEqual(preview.impact, { floorsToActivate: 2, spacesToActivate: 3, floorsAlreadyActive: 0, spacesAlreadyActive: 0 });
    assert.equal(Object.keys(preview.target).length, 4);
    assert.equal(preview.reason, reason);
    const changed = (await call(staff, b + '/descendants/activate', 'POST', { reason, confirmationToken: preview.confirmationToken })).body;
    assert.deepEqual(changed, { affected: { floors: 2, spaces: 3 } });
    assert.deepEqual(await fixture.inspectBuilding(building.id), parentBefore);
    const activeBefore = await fixture.inspectResource('SPACE', room.id);
    const noop = (await call(staff, b + '/descendants/activation-preview', 'POST', { reason })).body;
    assert.deepEqual(noop.impact, { floorsToActivate: 0, spacesToActivate: 0, floorsAlreadyActive: 2, spacesAlreadyActive: 3 });
    assert.deepEqual((await call(staff, b + '/descendants/activate', 'POST', { reason, confirmationToken: noop.confirmationToken })).body.affected, { floors: 0, spaces: 0 });
    assert.deepEqual(await fixture.inspectResource('SPACE', room.id), activeBefore);
    const audit = await fixture.inspectResource('SPACE', closed.id);
    assert.equal(audit.version, inactiveSpace.version + 1);
    assert.equal(audit.events.at(-1).cause, 'BULK_ACTIVATION');
    assert.equal(audit.events.at(-1).source, 'USER');
    assert.ok(audit.events.at(-1).operationId);
  } else {
    step = 'space-delete-target-impact-and-relation';
    const sibling = await makeSpace(f, 'Sibling');
    const siblingBefore = await fixture.inspectResource('SPACE', sibling.id);
    const floorBefore = await fixture.inspectResource('FLOOR', floor.id);
    const deletion = (await call(staff, roomPath + '/deletion-preview')).body;
    assert.deepEqual(deletion.impact, { buildings: 0, floors: 0, spaces: 1, spaceAmenityLinks: 0, spacePhotos: 0, buildingEvents: 0, floorEvents: 0, spaceEvents: 1, hasRelatedData: true });
    assert.equal(deletion.target.kind, 'SPACE');
    assert.equal(Object.keys(deletion.target).length, 4);
    step = 'action-separation-and-state-stale';
    const activation = (await call(staff, f + '/descendants/activation-preview', 'POST', { reason })).body;
    await call(staff, roomPath, 'DELETE', { confirmationToken: activation.confirmationToken }, 400);
    await call(staff, f + '/descendants/activate', 'POST', { reason, confirmationToken: deletion.confirmationToken }, 400);
    await call(staff, roomPath + '/deactivate', 'POST', transition(1));
    const conflict = await call(staff, roomPath, 'DELETE', { confirmationToken: deletion.confirmationToken }, 409);
    assert.equal(conflict.body.error.code, 'DELETE_PREVIEW_STALE');
    assert.equal((await call(staff, f + '/descendants/activate', 'POST', { reason, confirmationToken: activation.confirmationToken }, 409)).body.error.code, 'ACTIVATION_PREVIEW_STALE');
    step = 'space-cascade-preserves-parent-sibling-and-auth';
    const fresh = (await call(staff, roomPath + '/deletion-preview')).body;
    await call(staff, roomPath, 'DELETE', { confirmationToken: fresh.confirmationToken }, 204);
    assert.equal((await fixture.inspectSpace(room.id)).exists, false);
    assert.deepEqual(await fixture.inspectResource('SPACE', sibling.id), siblingBefore);
    assert.deepEqual(await fixture.inspectResource('FLOOR', floor.id), floorBefore);
    await call(staff, roomPath, 'DELETE', { confirmationToken: fresh.confirmationToken }, 404);
    const invalidPath = b + '/floors/10000000-0000-4000-8000-000000000001/spaces/' + sibling.id;
    await call(staff, invalidPath + '/deletion-preview', 'GET', undefined, 404);
  }
  const current = (await call(staff, 'auth/session')).body;
  assert.deepEqual(current.session, authBefore.session);
  assert.deepEqual(current.mfa, authBefore.mfa);
  const after = await fixture.accountState(admin);
  for (const key of ['authVersion', 'statusVersion', 'profileVersion']) assert.equal(after[key], versions[key]);
  await fixture.close();
  fixture = null;
  console.log(JSON.stringify({ event: 'UI03_HTTP_VERIFIED', scope, timestamp: new Date().toISOString(), realPostgresAndRuntimeColumnDefaults: true, authVersionsMfaAndDeadlinesPreserved: true, ownedCleanupAndBaselinePreserved: true, values: 'hidden' }));
} catch {
  console.log(JSON.stringify({ event: 'UI03_HTTP_FAILED', step, observed, values: 'hidden' }));
  process.exitCode = 1;
} finally {
  if (fixture) try {
    await fixture.close();
  } catch {
    console.error('UI03 owned cleanup failed; values hidden');
    process.exitCode = 1;
  }
}
