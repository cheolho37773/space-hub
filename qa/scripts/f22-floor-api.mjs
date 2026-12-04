import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, ensure, loadManifest, createClient, expectResponse, week, day } from './lib/f22-api-client.mjs';
const [attempt, manifestPath, base] = process.argv.slice(2);
ensure(['1', '2', '3'].includes(attempt), 'ARGUMENTS');
const directory = join(ROOT, 'qa/reports/F22-FLOOR');
const output = join(directory, `api-${attempt}.json`);
ensure(!existsSync(output), 'EVIDENCE_EXISTS');
const startedAt = new Date().toISOString();
let stage = 'manifest', client, success = false;
const observations = [];
try {
  const manifest = loadManifest(manifestPath, base);
  client = createClient(manifest);
  const { request } = client;
  const t = manifest.targets.primary;
  const building = `/api/admin/buildings/${t.buildingId}`;
  const floor = `${building}/floors/${t.floorId}`;
  const space = `${floor}/spaces/${t.spaceId}`;
  const sibling = `${floor}/spaces/${t.secondSpaceId}`;
  const other = `${building}/floors/${t.secondFloorId}/spaces/${t.otherFloorSpaceId}`;
  const date = day(1), query = `?from=${date}&to=${date}`;
  const get = async (path, role = 'admin') => expectResponse(await request(role, path), 200);
  const save = async (path, expectedVersion, mode, windows) => expectResponse(await request('admin', path + '/operating-policy', 'PUT', { expectedVersion, mode, windows }), 200);
  const applied = async path => (await get(path + '/operating-availability' + query)).days[0];
  if (attempt === '2') {
    const previous = JSON.parse(readFileSync(join(directory, 'api-1.json'), 'utf8'));
    assert.equal(previous.result, 'PASS');
    stage = 'concurrent-building-policy-and-floor-closure';
    const responses = await Promise.all([
      request('admin', building + '/operating-policy', 'PUT', { expectedVersion: 1, mode: 'WEEKLY', windows: week('09:00', '18:00') }),
      request('admin', floor + '/closures/' + date, 'PUT', { expectedVersion: 0 })
    ]);
    assert.deepEqual(responses.map(row => row.status), [200, 200]);
    const [policy, availability] = await Promise.all([get(space + '/operating-policy'), get(space + '/operating-availability' + query)]);
    assert.equal(policy.buildingPolicy.version, 2);
    assert.equal(policy.floorPolicy.version, 1);
    assert.equal(availability.buildingVersion, 2);
    assert.equal(availability.floorVersion, 1);
    assert.equal(availability.days[0].reason, 'CLOSED');
    observations.push('concurrent-building-change/floor-closure/consistent-downstream-snapshot');
    observations.push({ prior43Requests: 'REUSED api-1.json, not repeated' });
  } else {
  stage = 'default-floor-and-three-way-intersection';
  const initial = await get(floor + '/operating-policy');
  assert.equal(initial.scope, 'FLOOR');
  assert.equal(initial.version, 0);
  assert.equal(initial.mode, 'INHERIT');
  const beforeResource = await get(floor);
  await save(building, 1, 'WEEKLY', week('09:00', '18:00'));
  await save(floor, 0, 'WEEKLY', week('10:00', '16:00'));
  await save(space, 0, 'WEEKLY', week('11:00', '17:00'));
  assert.deepEqual((await applied(space)).intervals, [{ start: '11:00', end: '16:00' }]);
  assert.deepEqual((await applied(sibling)).intervals, [{ start: '10:00', end: '16:00' }]);
  assert.deepEqual((await applied(other)).intervals, [{ start: '09:00', end: '18:00' }]);
  assert.equal((await get(floor)).floor.version, beforeResource.floor.version + 1);
  await save(floor, 1, 'WEEKLY', week('10:00', '16:00'));
  assert.equal((await get(floor)).floor.version, beforeResource.floor.version + 1);
  observations.push('three-way/sibling/other-floor/no-op/resource-version');

  stage = 'floor-closure-source-and-parent-precedence';
  expectResponse(await request('admin', floor + '/closures/' + date, 'PUT', { expectedVersion: 1 }), 200);
  assert.equal((await applied(space)).reason, 'CLOSED');
  assert.equal((await applied(sibling)).reason, 'CLOSED');
  assert.equal((await applied(other)).reason, null);
  expectResponse(await request('admin', space + '/closures/' + date, 'DELETE', { expectedVersion: 1 }), 200);
  assert.equal((await applied(space)).reason, 'CLOSED');
  assert.deepEqual((await get(floor + '/closures' + query)).dates, [date]);
  const publicFloor = floor.replace('/admin', '');
  assert.equal((await get(publicFloor + '/operating-policy', 'member')).version, 2);
  expectResponse(await request('admin', building + '/closures/' + date, 'PUT', { expectedVersion: 2 }), 200);
  expectResponse(await request('admin', floor + '/closures/' + date, 'DELETE', { expectedVersion: 2 }), 200);
  assert.equal((await applied(floor)).reason, 'CLOSED');
  assert.equal((await applied(space)).reason, 'CLOSED');
  observations.push('floor-closure/other-floor-isolation/no-child-reopen/building-priority');

  stage = 'floor-auth-validation-and-parent-boundaries';
  for (const role of ['member', 'noMfa', 'recovery', 'pending']) {
    expectResponse(await request(role, floor + '/operating-policy', 'PUT', { expectedVersion: 3, mode: 'INHERIT', windows: [] }), 403);
  }
  expectResponse(await request('anonymous', publicFloor + '/operating-policy'), 401);
  expectResponse(await request('admin', floor + '/closures/' + date, 'PUT', { expectedVersion: 3 }, { origin: 'http://127.0.0.1:5173' }), 403, 'ORIGIN_FORBIDDEN');
  expectResponse(await request('admin', floor + '/closures/' + date, 'PUT', { expectedVersion: 3 }, { csrf: false }), 403, 'CSRF_INVALID');
  expectResponse(await request('admin', floor + '/operating-policy', 'PUT', { expectedVersion: 3, mode: 'INHERIT', windows: week('10:00', '16:00') }), 400);
  expectResponse(await request('admin', floor + '/closures/2026-02-29', 'PUT', { expectedVersion: 3 }), 400);
  const foreign = `/api/admin/buildings/${t.buildingId}/floors/${manifest.targets.secondary.floorId}`;
  expectResponse(await request('admin', foreign + '/operating-policy'), 404, 'FLOOR_NOT_FOUND');
  const inactive = manifest.targets.inactiveFloor;
  expectResponse(await request('member', `/api/buildings/${inactive.buildingId}/floors/${inactive.floorId}/operating-policy`), 404);
  observations.push('role/MFA/Origin/CSRF/strict-input/parent404/inactive404');

  stage = 'concurrent-floor-version-conflict';
  const concurrent = await Promise.all([2, 3].map(offset => request('admin', floor + '/closures/' + day(offset), 'PUT', { expectedVersion: 3 })));
  assert.deepEqual(concurrent.map(row => row.status).sort(), [200, 409]);
  assert.equal(concurrent.find(row => row.status === 409).body.error.code, 'OPERATING_POLICY_CONFLICT');
  const snapshot = await get(space + '/operating-policy');
  assert.equal(snapshot.floorPolicy.version, 4);
  observations.push('concurrent-floor-writers-one-success');

  stage = 'floor-policy-delete-preview-and-cascade';
  const d = manifest.targets.deletion;
  const doomed = `/api/admin/buildings/${d.buildingId}/floors/${d.floorId}`;
  await save(doomed, 0, 'WEEKLY', week('10:00', '16:00'));
  expectResponse(await request('admin', doomed + '/closures/' + date, 'PUT', { expectedVersion: 1 }), 200);
  const preview = await get(doomed + '/deletion-preview');
  for (const key of ['reservationParticipants', 'spaceOccupancies', 'reservationChanges', 'outboxEvents']) {
    assert.ok(Number.isSafeInteger(preview.impact[key]) && preview.impact[key] >= 0);
  }
  assert.equal(preview.impact.operatingPolicies, 1);
  assert.equal(preview.impact.operatingClosures, 1);
  assert.equal(preview.impact.operatingPolicyEvents, 2);
  expectResponse(await request('admin', doomed, 'DELETE', { confirmationToken: preview.confirmationToken }), 204);
  expectResponse(await request('admin', doomed + '/operating-policy'), 404);
  assert.equal((await get(floor + '/operating-policy')).version, 4);
  observations.push('floor-cascade/preview-counts/other-building-preserved');
  }
  success = true;
} catch (error) {
  observations.push({ stage, result: 'FAIL', classification: error.code === 'ERR_ASSERTION' ? 'ASSERTION' : /^[A-Z_]+$/.test(error.message) ? error.message : 'SAFE_FAILURE' });
} finally {
  mkdirSync(directory, { recursive: true });
  writeFileSync(output, JSON.stringify({ feature: 'F22-FLOOR', attempt: Number(attempt), startedAt, finishedAt: new Date().toISOString(),
    result: success ? 'PASS' : 'FAIL', stage, retries: 0, realApi: true, requests: client?.records ?? [], observations }, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  console.log(JSON.stringify({ result: success ? 'PASS' : 'FAIL', stage, requests: client?.records.length ?? 0 }));
  if (!success) process.exitCode = 1;
}
