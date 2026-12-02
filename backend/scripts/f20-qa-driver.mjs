import assert from 'node:assert/strict';
import { createSpaceFixture } from './f20-qa-fixture.mjs';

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
  if (process.argv.slice(2).join(' ') !== 'smoke test') throw new Error();
  fixture = await createSpaceFixture();
  await fixture.startApi();
  const admin = await fixture.create({ role: 'SUPER_ADMIN' }), member = await fixture.create();
  const staff = fixture.browser(), web = fixture.browser();
  await login(staff, admin);
  await login(web, member);
  const enroll = (await call(staff, 'auth/mfa/enrollment/start', 'POST', { password: admin.password })).body;
  await call(staff, 'auth/mfa/enrollment/confirm', 'POST', { enrollmentId: enroll.enrollmentId, code: fixture.otp(enroll.secret) });
  const authBefore = (await call(staff, 'auth/session')).body;
  const epochBefore = await fixture.accountState(admin);
  const catalog = (await call(web, 'amenities')).body.items;
  assert.equal(catalog.length, 4);
  const ids = catalog.map(a => a.id);
  step = 'space-create-unique-dto';
  const a = (await call(staff, 'admin/buildings', 'POST', { name: fixture.name('A') }, 201)).body.building;
  const b = (await call(staff, 'admin/buildings', 'POST', { name: fixture.name('B') }, 201)).body.building;
  const floor = async (parent, name) => (await call(staff, `admin/buildings/${parent}/floors`, 'POST', { name, sortOrder: 0 }, 201)).body.floor;
  const f = await floor(a.id, 'B1'), sibling = await floor(a.id, '별관'), other = await floor(b.id, 'B1');
  const root = `admin/buildings/${a.id}/floors/${f.id}/spaces`;
  const pub = `buildings/${a.id}/floors/${f.id}/spaces`;
  const data = { name: 'Room', type: 'MEETING_ROOM', capacity: 5, guide: 'Synthetic guide', amenityIds: [ids[0]] };
  let room = (await call(staff, root, 'POST', data, 201)).body.space;
  await call(staff, root, 'POST', { ...data, name: ' room ', type: 'CONSULTATION_ROOM' }, 409);
  const siblingRoom = (await call(staff, `admin/buildings/${a.id}/floors/${sibling.id}/spaces`, 'POST', data, 201)).body.space;
  let counsel = (await call(staff, root, 'POST', { ...data, name: 'Counsel', type: 'CONSULTATION_ROOM', amenityIds: [] }, 201)).body.space;
  const outside = (await call(staff, `admin/buildings/${b.id}/floors/${other.id}/spaces`, 'POST', data, 201)).body.space;
  const outsideBefore = await fixture.inspectSpace(outside.id);
  const parentBefore = await fixture.inspectBuilding(a.id), floorBefore = await fixture.inspectFloor(f.id);
  const publicRoom = await call(web, pub + '/' + room.id);
  assert.equal(publicRoom.headers.get('cache-control'), 'no-store');
  assert.deepEqual(Object.keys(publicRoom.body.space).sort(), ['id', 'buildingId', 'floorId', 'name', 'type', 'capacity', 'guide', 'amenities'].sort());
  assert.deepEqual(Object.keys(room).sort(), ['id', 'buildingId', 'floorId', 'name', 'type', 'capacity', 'guide', 'amenities', 'status', 'version', 'createdAt', 'updatedAt'].sort());
  const page = (await call(staff, root + '?limit=1')).body;
  assert.ok(page.nextCursor);
  const next = (await call(staff, root + '?limit=1&cursor=' + encodeURIComponent(page.nextCursor))).body;
  assert.equal(next.items.length, 1);
  assert.ok(page.items[0].id !== next.items[0].id);
  step = 'amenity-only-single-version-noop-stale-status';
  room = (await call(staff, root + '/' + room.id, 'PATCH', { ...data, amenityIds: [ids[0], ids[1]], expectedVersion: room.version })).body.space;
  assert.equal(room.version, 2);
  assert.equal(room.amenities.length, 2);
  const unchanged = { ...data, amenityIds: [ids[1], ids[0]], expectedVersion: room.version };
  assert.deepEqual((await call(staff, root + '/' + room.id, 'PATCH', unchanged)).body.space, room);
  assert.equal((await call(staff, root + '/' + room.id, 'PATCH', { ...unchanged, expectedVersion: 1 }, 409)).body.error.code, 'SPACE_VERSION_CONFLICT');
  counsel = (await call(staff, root + '/' + counsel.id + '/deactivate', 'POST', { expectedVersion: counsel.version, reason: 'Synthetic close' })).body.space;
  await call(web, pub + '/' + counsel.id, 'GET', undefined, 404);
  counsel = (await call(staff, root + '/' + counsel.id + '/reactivate', 'POST', { expectedVersion: counsel.version, reason: 'Synthetic open' })).body.space;
  assert.deepEqual(await fixture.inspectBuilding(a.id), parentBefore);
  assert.deepEqual(await fixture.inspectFloor(f.id), floorBefore);
  step = 'preview-exact-impact-and-stale-child-version';
  const stalePreview = (await call(staff, `admin/buildings/${a.id}/deletion-preview`)).body;
  assert.deepEqual(Object.keys(stalePreview.impact).sort(), ['buildings', 'floors', 'spaces', 'spaceAmenityLinks', 'spacePhotos', 'buildingEvents', 'floorEvents', 'spaceEvents', 'hasRelatedData'].sort());
  assert.equal(stalePreview.impact.buildings, 1);
  assert.equal(stalePreview.impact.floors, 2);
  assert.equal(stalePreview.impact.spaces, 3);
  assert.equal(stalePreview.impact.hasRelatedData, true);
  room = (await call(staff, root + '/' + room.id, 'PATCH', { ...unchanged, guide: 'Synthetic changed', expectedVersion: room.version })).body.space;
  assert.equal((await call(staff, `admin/buildings/${a.id}`, 'DELETE', { confirmationToken: stalePreview.confirmationToken }, 409)).body.error.code, 'DELETE_PREVIEW_STALE');
  step = 'floor-cascade-only-owned-descendants';
  const floorPath = `admin/buildings/${a.id}/floors/${f.id}`;
  const preview = (await call(staff, floorPath + '/deletion-preview')).body;
  assert.deepEqual(preview.impact, {
    buildings: 0,
    floors: 1,
    spaces: 2,
    spaceAmenityLinks: 2,
    spacePhotos: 0,
    buildingEvents: 0,
    floorEvents: 1,
    spaceEvents: 6,
    operatingPolicies: 0,
    operatingWindows: 0,
    operatingClosures: 0,
    operatingPolicyEvents: 0,
    hasRelatedData: true
  });
  await call(staff, floorPath, 'DELETE', { confirmationToken: preview.confirmationToken }, 204);
  assert.equal((await fixture.inspectSpace(room.id)).exists, false);
  assert.equal((await fixture.inspectSpace(counsel.id)).events.length, 0);
  assert.equal((await fixture.inspectSpace(siblingRoom.id)).exists, true);
  step = 'building-cascade-catalog-member-and-other-parent-preserved';
  const latest = (await call(staff, `admin/buildings/${a.id}/deletion-preview`)).body;
  await call(staff, `admin/buildings/${a.id}`, 'DELETE', { confirmationToken: latest.confirmationToken }, 204);
  assert.equal((await fixture.inspectSpace(siblingRoom.id)).exists, false);
  assert.deepEqual(await fixture.inspectSpace(outside.id), outsideBefore);
  await call(staff, floorPath, 'DELETE', { confirmationToken: preview.confirmationToken }, 404);
  assert.deepEqual((await call(web, 'amenities')).body.items, catalog);
  const kept = (await call(staff, 'auth/session')).body;
  assert.deepEqual(kept.session, authBefore.session);
  assert.deepEqual(kept.mfa, authBefore.mfa);
  const after = await fixture.accountState(admin);
  assert.equal(after.authVersion, epochBefore.authVersion);
  assert.equal(after.statusVersion, epochBefore.statusVersion);
  assert.equal(after.profileVersion, epochBefore.profileVersion);
  await fixture.close();
  fixture = null;
  console.log(JSON.stringify({
    event: 'F20_HTTP_VERIFIED',
    timestamp: new Date().toISOString(),
    target: 'test',
    spaceDtoAndScopedUnique: true,
    amenityOnlyVersionNoopAndState: true,
    exactPreviewAndStaleChild: true,
    floorAndBuildingCascade: true,
    independentCatalogUserAndOtherParentPreserved: true,
    authMfaVersionsAndDeadlinesPreserved: true,
    ownedCleanupAndBaselinePreserved: true,
    values: 'hidden'
  }));
} catch {
  console.log(JSON.stringify({ event: 'F20_HTTP_FAILED', step, observed, values: 'hidden' }));
  process.exitCode = 1;
} finally {
  if (fixture) try {
    await fixture.close();
  } catch {
    console.error('F20 owned cleanup failed; values hidden');
    process.exitCode = 1;
  }
}
