import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ROOT, ensure, loadManifest, targetPath, createClient, expectResponse, policy, availability, week, day
} from './lib/f22-api-client.mjs';

const [rawAttempt, manifestPath, expectedApi, ...extra] = process.argv.slice(2);
const attempt = Number(rawAttempt);
ensure([1, 2, 3].includes(attempt) && manifestPath && expectedApi && extra.length === 0, 'EXPLICIT_ARGUMENTS_REQUIRED');
const reports = join(ROOT, 'qa/reports/F22');
const output = join(reports, `api-${attempt}.json`);
ensure(!existsSync(output), 'EVIDENCE_ALREADY_EXISTS');
const startedAt = new Date().toISOString();
const observations = [];
let stage = 'manifest-preflight';
let client;
let manifest;
let success = false;

async function scenario(name, action) {
  stage = name;
  if (attempt > 1 && name === 'default-week-and-lazy-space-inheritance') {
    observations.push({ scope: name, result: 'REUSED', evidence: 'api-1.json' });
    return;
  }
  await action();
  observations.push({ scope: name, result: 'PASS' });
}
try {
  manifest = loadManifest(manifestPath, expectedApi);
  client = createClient(manifest);
  const { request } = client;
  const primary = manifest.targets.primary;
  const building = targetPath(manifest, 'primary', true, false);
  const space = targetPath(manifest, 'primary');
  const second = targetPath(manifest, 'primary', true, true, true);
  const publicBuilding = targetPath(manifest, 'primary', false, false);
  const publicSpace = targetPath(manifest, 'primary', false);
  const date = day(1);
  const query = `?from=${date}&to=${date}`;
  const getPolicy = async path => expectResponse(await request('admin', path + '/operating-policy'), 200);
  const save = async (path, value) => expectResponse(await request('admin', path + '/operating-policy', 'PUT', value), 200);
  let buildingPolicy;
  let spacePolicy;

  // Attempt1 already verified default policy. Read fresh prerequisites only.
  if (attempt > 1) {
    buildingPolicy = await getPolicy(building);
    spacePolicy = await getPolicy(space);
  }

  await scenario('default-week-and-lazy-space-inheritance', async () => {
    buildingPolicy = policy(await getPolicy(building), primary.buildingId);
    ensure(buildingPolicy.scope === 'BUILDING' && buildingPolicy.mode === 'WEEKLY', 'DEFAULT_BUILDING');
    assert.deepEqual(buildingPolicy.windows, week('00:00', '24:00'));
    spacePolicy = policy(await getPolicy(space), primary.spaceId);
    ensure(spacePolicy.version === 0 && spacePolicy.mode === 'INHERIT', 'LAZY_SPACE');
    assert.deepEqual(spacePolicy.windows, []);
    assert.deepEqual(spacePolicy.buildingPolicy.windows, buildingPolicy.windows);
    policy(expectResponse(await request('member', publicBuilding + '/operating-policy'), 200), primary.buildingId);
    policy(expectResponse(await request('member', publicSpace + '/operating-policy'), 200), primary.spaceId);
  });

  await scenario('real-auth-mfa-origin-csrf-and-owned-parent-boundaries', async () => {
    expectResponse(await request('anonymous', publicBuilding + '/operating-policy'), 401);
    expectResponse(await request('suspended', publicBuilding + '/operating-policy'), 401, 'SESSION_INVALID');
    expectResponse(await request('pending', publicBuilding + '/operating-policy'), 403);
    expectResponse(await request('expired', publicBuilding + '/operating-policy'), 401);
    for (const role of ['member', 'noMfa', 'recovery']) {
      expectResponse(await request(role, building + '/operating-policy', 'PUT', {
        expectedVersion: buildingPolicy.version, mode: 'WEEKLY', windows: buildingPolicy.windows
      }), 403);
    }
    expectResponse(await request('admin', building + '/operating-policy', 'PUT', {
      expectedVersion: buildingPolicy.version, mode: 'WEEKLY', windows: buildingPolicy.windows
    }, { origin: 'http://127.0.0.1:5173' }), 403, 'ORIGIN_FORBIDDEN');
    expectResponse(await request('admin', building + '/operating-policy', 'PUT', {
      expectedVersion: buildingPolicy.version, mode: 'WEEKLY', windows: buildingPolicy.windows
    }, { csrf: false }), 403, 'CSRF_INVALID');
    const other = manifest.targets.secondary;
    expectResponse(await request('admin', `/api/admin/buildings/${primary.buildingId}/floors/${other.floorId}/spaces/${primary.spaceId}/operating-policy`), 404);
    expectResponse(await request('admin', `/api/admin/buildings/${primary.buildingId}/floors/${primary.floorId}/spaces/${other.spaceId}/operating-policy`), 404);
    for (const name of ['inactiveBuilding', 'inactiveFloor', 'inactiveSpace']) {
      expectResponse(await request('member', targetPath(manifest, name, false) + '/operating-policy'), 404);
      availability(expectResponse(await request('admin', targetPath(manifest, name) + '/operating-availability' + query), 200), date, [], 'NOT_OPERATING');
    }
  });

  await scenario('strict-input-and-get-body-http-validation', async () => {
    const invalid = [
      { expectedVersion: String(buildingPolicy.version), mode: 'WEEKLY', windows: [] },
      { expectedVersion: -1, mode: 'WEEKLY', windows: [] },
      { expectedVersion: buildingPolicy.version, mode: 'INHERIT', windows: [] },
      { expectedVersion: buildingPolicy.version, mode: 'WEEKLY', windows: [], extra: true },
      { expectedVersion: buildingPolicy.version, mode: 'WEEKLY', windows: [{ weekday: '1', start: '09:00', end: '10:00' }] },
      { expectedVersion: buildingPolicy.version, mode: 'WEEKLY', windows: [{ weekday: 1, start: '24:00', end: '24:00' }] },
      { expectedVersion: buildingPolicy.version, mode: 'WEEKLY', windows: [{ weekday: 1, start: '23:00', end: '01:00' }] },
      { expectedVersion: buildingPolicy.version, mode: 'WEEKLY', windows: [{ weekday: 1, start: '09:00', end: '10:00' }, { weekday: 1, start: '09:30', end: '11:00' }] },
      { expectedVersion: buildingPolicy.version, mode: 'WEEKLY', windows: Array.from({ length: 5 }, (_, i) => ({ weekday: 1, start: `09:0${i}`, end: `09:0${i + 1}` })) },
      { expectedVersion: buildingPolicy.version, mode: 'WEEKLY', windows: Array.from({ length: 29 }, () => ({ weekday: 0, start: '09:00', end: '10:00' })) }
    ];
    for (const body of invalid) expectResponse(await request('admin', building + '/operating-policy', 'PUT', body), 400, 'VALIDATION_FAILED');
    expectResponse(await request('admin', space + '/operating-policy', 'PUT', {
      expectedVersion: 0, mode: 'INHERIT', windows: [{ weekday: 1, start: '09:00', end: '10:00' }]
    }), 400, 'VALIDATION_FAILED');
    expectResponse(await request('admin', building + '/operating-policy?extra=1'), 400, 'VALIDATION_FAILED');
    expectResponse(await request('admin', building + '/operating-policy', 'GET', {}), 400, 'VALIDATION_FAILED');
    for (const range of ['?from=2027-02-29&to=2027-03-01', `?from=${date}`, '?from=2028-01-01&to=2028-02-01', '?from=2028-02-02&to=2028-02-01']) {
      expectResponse(await request('admin', building + '/closures' + range), 400, 'VALIDATION_FAILED');
    }
    assert.deepEqual((await getPolicy(building)).windows, buildingPolicy.windows);
    ensure((await getPolicy(space)).version === 0, 'INVALID_INPUT_MUST_NOT_CREATE_POLICY');
  });

  await scenario('weekly-intersection-adjacency-and-exact-noop-version', async () => {
    const noop = await save(building, { expectedVersion: buildingPolicy.version, mode: 'WEEKLY', windows: buildingPolicy.windows });
    ensure(noop.version === buildingPolicy.version, 'NOOP_VERSION');
    expectResponse(await request('admin', building + '/operating-policy', 'PUT', {
      expectedVersion: buildingPolicy.version + 1, mode: 'WEEKLY', windows: buildingPolicy.windows
    }), 409, 'OPERATING_POLICY_CONFLICT');
    buildingPolicy = await save(building, { expectedVersion: buildingPolicy.version, mode: 'WEEKLY', windows: week('09:00', '17:00') });
    const adjacent = week('10:00', '12:00').flatMap(row => [row, { weekday: row.weekday, start: '12:00', end: '16:00' }]);
    spacePolicy = policy(await save(space, { expectedVersion: 0, mode: 'WEEKLY', windows: adjacent }), primary.spaceId);
    assert.deepEqual(spacePolicy.windows, week('10:00', '16:00'));
    availability(expectResponse(await request('member', publicSpace + '/operating-availability' + query), 200), date, [{ start: '10:00', end: '16:00' }]);
  });

  await scenario('building-space-closures-priority-noop-and-date-bounds', async () => {
    const close = async (path, version, value = date) => expectResponse(await request('admin', path + '/closures/' + value, 'PUT', { expectedVersion: version }), 200);
    const reopen = async (path, version, value = date) => expectResponse(await request('admin', path + '/closures/' + value, 'DELETE', { expectedVersion: version }), 200);
    const closedBuilding = await close(building, buildingPolicy.version);
    ensure(closedBuilding.closed === true, 'CLOSURE_STATE');
    availability(expectResponse(await request('member', publicSpace + '/operating-availability' + query), 200), date, [], 'CLOSED');
    assert.deepEqual(expectResponse(await request('admin', space + '/closures' + query), 200).dates, []);
    const repeat = await close(building, closedBuilding.version);
    ensure(repeat.version === closedBuilding.version, 'CLOSURE_NOOP');
    expectResponse(await request('admin', building + '/closures/' + date, 'PUT', { expectedVersion: buildingPolicy.version }), 409, 'OPERATING_POLICY_CONFLICT');
    const reopenedBuilding = await reopen(building, repeat.version);
    const repeatDelete = await reopen(building, reopenedBuilding.version);
    ensure(repeatDelete.version === reopenedBuilding.version && repeatDelete.closed === false, 'CLOSURE_NOOP');
    buildingPolicy = await getPolicy(building);
    const closedSpace = await close(space, spacePolicy.version);
    assert.deepEqual(expectResponse(await request('admin', space + '/closures' + query), 200).dates, [date]);
    availability(expectResponse(await request('member', publicSpace + '/operating-availability' + query), 200), date, [], 'CLOSED');
    const reopenedSpace = await reopen(space, closedSpace.version);
    ensure(reopenedSpace.closed === false, 'CLOSURE_STATE');
    spacePolicy = await getPolicy(space);
    availability(expectResponse(await request('member', publicSpace + '/operating-availability' + query), 200), date, [{ start: '10:00', end: '16:00' }]);
    for (const invalidDate of [day(-1), day(367), '2027-02-29']) {
      expectResponse(await request('admin', space + '/closures/' + invalidDate, 'PUT', { expectedVersion: spacePolicy.version }), 400, 'VALIDATION_FAILED');
    }
    ensure((await reopen(space, spacePolicy.version, day(-1))).version === spacePolicy.version, 'PAST_DELETE_ALLOWED');
  });

  await scenario('first-policy-creation-and-policy-closure-version-races', async () => {
    ensure((await getPolicy(second)).version === 0, 'SECOND_SPACE_MUST_BE_LAZY');
    const previewBefore = expectResponse(await request('admin', building + '/deletion-preview'), 200);
    const first = await Promise.all([
      request('admin', second + '/operating-policy', 'PUT', { expectedVersion: 0, mode: 'WEEKLY', windows: week('10:00', '12:00') }),
      request(manifest.roles.admin2 ? 'admin2' : 'admin', second + '/operating-policy', 'PUT', { expectedVersion: 0, mode: 'WEEKLY', windows: week('13:00', '15:00') })
    ]);
    assert.deepEqual(first.map(row => row.status).sort(), [200, 409]);
    expectResponse(first.find(row => row.status === 409), 409, 'OPERATING_POLICY_CONFLICT');
    const previewAfter = expectResponse(await request('admin', building + '/deletion-preview'), 200);
    ensure(previewAfter.impact.operatingPolicies === previewBefore.impact.operatingPolicies + 1
      && previewAfter.impact.operatingPolicyEvents === previewBefore.impact.operatingPolicyEvents + 1, 'RACE_ATOMIC_COUNTS');
    const current = await getPolicy(second);
    const race = await Promise.all([
      request('admin', second + '/closures/' + date, 'PUT', { expectedVersion: current.version }),
      request(manifest.roles.admin2 ? 'admin2' : 'admin', second + '/operating-policy', 'PUT', { expectedVersion: current.version, mode: 'WEEKLY', windows: week('08:00', '09:00') })
    ]);
    assert.deepEqual(race.map(row => row.status).sort(), [200, 409]);
    expectResponse(race.find(row => row.status === 409), 409, 'OPERATING_POLICY_CONFLICT');
    ensure((await getPolicy(second)).version === current.version + 1, 'RACE_VERSION');
  });

  await scenario('deletion-manifest-stale-token-and-policy-delete-race', async () => {
    const target = targetPath(manifest, 'deletion');
    const original = await getPolicy(target);
    const old = expectResponse(await request('admin', target + '/deletion-preview'), 200);
    let current = await save(target, { expectedVersion: original.version, mode: 'WEEKLY', windows: week('09:00', '10:00') });
    expectResponse(await request('admin', target, 'DELETE', { confirmationToken: old.confirmationToken }), 409, 'DELETE_PREVIEW_STALE');
    const preview = expectResponse(await request('admin', target + '/deletion-preview'), 200);
    for (const key of ['operatingPolicies', 'operatingWindows', 'operatingClosures', 'operatingPolicyEvents',
      'reservationParticipants', 'spaceOccupancies', 'reservationChanges', 'outboxEvents']) {
      ensure(Number.isSafeInteger(preview.impact[key]) && preview.impact[key] >= 0, 'DELETION_IMPACT_DTO');
    }
    ensure(preview.impact.operatingPolicies === 1 && preview.impact.operatingWindows === 7
      && preview.impact.operatingPolicyEvents >= 1 && preview.impact.hasRelatedData === true, 'DELETION_IMPACT_COUNTS');
    const race = await Promise.all([
      request('admin', target, 'DELETE', { confirmationToken: preview.confirmationToken }),
      request(manifest.roles.admin2 ? 'admin2' : 'admin', target + '/operating-policy', 'PUT', {
        expectedVersion: current.version, mode: 'WEEKLY', windows: week('11:00', '12:00')
      })
    ]);
    if (race[0].status === 204) ensure(race[1].status === 404, 'DELETE_RACE_ATOMIC');
    else {
      expectResponse(race[0], 409, 'DELETE_PREVIEW_STALE');
      expectResponse(race[1], 200);
      current = await getPolicy(target);
      ensure(current.version === original.version + 2, 'DELETE_RACE_ATOMIC');
      const fresh = expectResponse(await request('admin', target + '/deletion-preview'), 200);
      expectResponse(await request('admin', target, 'DELETE', { confirmationToken: fresh.confirmationToken }), 204);
    }
    expectResponse(await request('admin', target + '/operating-policy'), 404);
    policy(await getPolicy(space), primary.spaceId);
    policy(await getPolicy(targetPath(manifest, 'secondary')), manifest.targets.secondary.spaceId);
  });
  success = true;
} catch (error) {
  process.exitCode = 1;
  observations.push({ failureStage: stage, classification: error?.name === 'AssertionError' ? 'BOOLEAN_OR_DTO_ASSERTION'
    : /^[A-Z][A-Z0-9_]+$/.test(error?.message ?? '') ? error.message : 'PREPARATION_OR_ENVIRONMENT' });
} finally {
  mkdirSync(reports, { recursive: true });
  const result = { feature: 'F22', attempt, scope: 'independent-api-auth-boundary-concurrency-deletion',
    startedAt, finishedAt: new Date().toISOString(), result: success ? 'PASS' : 'FAIL', retries: 0,
    observations, requests: client?.records ?? [], fixtureLoaded: !!manifest,
    directDatabaseConnection: false, accountChangesByQa: false, fixtureCleanupOwner: 'backend',
    realApi: !!client, realDatabaseFixture: !!manifest, browserUsed: false };
  const serialized = JSON.stringify(result, null, 2) + '\n';
  if (manifest) ensure(Object.values(manifest.roles).flatMap(role => [role.cookie, role.csrf]).every(secret => !serialized.includes(secret)), 'SECRET_IN_EVIDENCE');
  writeFileSync(output, serialized, { flag: 'wx', mode: 0o600 });
  console.log(serialized);
}
