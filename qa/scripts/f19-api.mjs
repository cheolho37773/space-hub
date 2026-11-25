import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { createFloorFixture } from '../../backend/scripts/f19-qa-fixture.mjs';

const attempt = process.argv[2];
const scope = process.argv[3];
if (!/^[123]$/.test(attempt ?? '') || !['races', 'actors', 'isolation-time'].includes(scope)) throw new Error('Explicit F19 scope required');
const check = value => assert.equal(Boolean(value), true);
const secrets = new Set();
const observations = [];
const logs = [];
let fixture;
let stage = 'fixture';
let lastHttp;
let reads = 0;
let writes = 0;
let cleaned = false;
const remember = value => {
  if (typeof value === 'string' && value) secrets.add(value);
  return value;
};
function observe(response) {
  for (const raw of response.headers.getSetCookie()) remember(raw.split(';')[0].split('=').slice(1).join('='));
  for (const value of [response.body?.csrfToken, response.body?.auth?.csrfToken, response.body?.secret,
    response.body?.temporaryPassword, ...(response.body?.recoveryCodes ?? [])]) remember(value);
  return response;
}
async function req(web, path, method = 'GET', body) {
  if (path.startsWith('/api/buildings') || path.startsWith('/api/admin/buildings')) {
    if (method === 'GET') check(++reads < 100);
    else check(++writes < 20);
  }
  const response = observe(await web.request(path, method, body));
  lastHttp = { route: path.split('?')[0].replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, ':id'), method,
    status: response.status, code: response.body?.error?.code ?? null };
  return response;
}
function status(response, expected, code) {
  check(response.status === expected);
  if (code) check(response.body?.error?.code === code);
  return response;
}
async function call(web, path, method = 'GET', body, expected = 200, code) {
  return status(await req(web, path, method, body), expected, code);
}
async function login(user, web = fixture.browser()) {
  remember(user.password); remember(user.email);
  await call(web, '/api/auth/session');
  await call(web, '/api/auth/login', 'POST', { email: user.email, password: user.password });
  return web;
}
async function admin(google = false) {
  const user = await fixture.create({ role: 'SUPER_ADMIN' });
  let web;
  if (google) {
    const seed = fixture.browser();
    await call(seed, '/api/auth/session');
    const start = await call(seed, '/api/auth/google/start', 'POST', {});
    const first = fixture.code(start.body.authorizationUrl);
    remember(first.callbackPath);
    await fixture.attachIdentity(user, first.subject);
    web = fixture.browser();
    await call(web, '/api/auth/session');
    const next = await call(web, '/api/auth/google/start', 'POST', {});
    const code = fixture.code(next.body.authorizationUrl, { subject: first.subject });
    remember(code.callbackPath);
    await call(web, code.callbackPath, 'GET', undefined, 303);
    const finish = await call(web, '/api/auth/google/finish', 'POST', {});
    check(finish.body.auth.assurance === 'GOOGLE_ONLY');
  } else web = await login(user);
  const enrollment = (await call(web, '/api/auth/mfa/enrollment/start', 'POST', { password: user.password })).body;
  const confirmed = (await call(web, '/api/auth/mfa/enrollment/confirm', 'POST', {
    enrollmentId: enrollment.enrollmentId, code: remember(fixture.otp(enrollment.secret))
  })).body;
  if (google) check(confirmed.auth.assurance === 'GOOGLE_TOTP');
  return { user, web, secret: enrollment.secret, codes: confirmed.recoveryCodes };
}
async function create(web, suffix) {
  const name = fixture.name(suffix);
  check([...name].length <= 100);
  return (await call(web, '/api/admin/buildings', 'POST', { name }, 201)).body.building;
}
const path = row => '/api/admin/buildings/' + row.id;
const patch = (row, name) => ({ name, address: row.address, locationGuide: row.locationGuide, expectedVersion: row.version });
async function gate(user, work, change) {
  const release = fixture.holdBuildingAction(user);
  const pending = work();
  let timer;
  try {
    await Promise.race([release.entered, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('ENTRY_TIMEOUT')), 5000);
    })]);
    await change();
  } finally { clearTimeout(timer); release(); }
  return pending;
}
async function reset(staff, user) {
  const anon = fixture.browser();
  await call(anon, '/api/auth/session');
  await call(anon, '/api/auth/password-reset-requests', 'POST', { email: user.email }, 202);
  const found = await call(staff.web, '/api/admin/password-reset-requests/search', 'POST', { status: 'PENDING', limit: 50 });
  const row = found.body.items.find(item => item.target.id === user.id);
  check(!!row);
  const result = await call(staff.web, '/api/admin/password-reset-requests/' + row.id + '/approve', 'POST', {
    expectedVersion: row.version, identityConfirmed: true, reason: 'F19 합성 제한 구성', operationId: randomUUID()
  });
  return remember(result.body.temporaryPassword);
}

const floors = building => path(building) + '/floors';
const edit = (floor, name, sortOrder) => ({ name, sortOrder, expectedVersion: floor.version });
async function floor(web, building, name = '기준 층', sortOrder = 0) {
  return (await call(web, floors(building), 'POST', { name, sortOrder }, 201)).body.floor;
}
try {
  fixture = await createFloorFixture();
  remember(fixture.config.encryptionKey);
  await fixture.startApi({ port: 0, sink: record => logs.push(record) });
  if (scope === 'races') {
    const a = await admin();
    const b = await admin();
    const building = await create(a.web, 'Floor Races');
    stage = 'races:concurrent-normalized-create';
    const pair = await Promise.all([
      req(a.web, floors(building), 'POST', { name: '  Same   Floor ', sortOrder: 3 }),
      req(b.web, floors(building), 'POST', { name: 'same floor', sortOrder: 3 })
    ]);
    check(pair.filter(row => row.status === 201).length === 1
      && pair.filter(row => row.status === 409 && row.body?.error?.code === 'FLOOR_NAME_CONFLICT').length === 1);
    const row = pair.find(row => row.status === 201).body.floor;
    check((await fixture.inspectFloor(row.id)).events.length === 1 && await fixture.floorCount(building.id) === 1);
    stage = 'races:same-floor-concurrent-version';
    const changes = await Promise.all([
      req(a.web, floors(building) + '/' + row.id, 'PATCH', edit(row, '수정 하나', 4)),
      req(b.web, floors(building) + '/' + row.id, 'PATCH', edit(row, '수정 둘', 7))
    ]);
    check(changes.filter(item => item.status === 200).length === 1
      && changes.filter(item => item.status === 409 && item.body?.error?.code === 'FLOOR_VERSION_CONFLICT').length === 1);
    const state = await fixture.inspectFloor(row.id);
    check(state.version === 2 && state.events.length === 2);
    stage = 'races:two-floors-same-new-name';
    const left = await floor(a.web, building, '별관 하나');
    const right = await floor(b.web, building, '별관 둘');
    const renamed = await Promise.all([
      req(a.web, floors(building) + '/' + left.id, 'PATCH', edit(left, 'Joined Floor', 10)),
      req(b.web, floors(building) + '/' + right.id, 'PATCH', edit(right, 'joined floor', 10))
    ]);
    check(renamed.filter(item => item.status === 200).length === 1
      && renamed.filter(item => item.status === 409 && item.body?.error?.code === 'FLOOR_NAME_CONFLICT').length === 1);
    const states = await Promise.all([fixture.inspectFloor(left.id), fixture.inspectFloor(right.id)]);
    check(states.reduce((sum, item) => sum + item.version, 0) === 3
      && states.reduce((sum, item) => sum + item.events.length, 0) === 3
      && (await fixture.inspectBuilding(building.id)).version === building.version);
    observations.push({ concurrentCreateNameOneWinner: true, concurrentSameFloorVersionOneWinner: true,
      concurrentRenameOneWinner: true, failedMutationAndEventRolledBack: true, buildingVersionUnchanged: true,
      actualConcurrentRequests: true, exactLockOrderNotObserved: true });
  }
  if (scope === 'actors') {
    const controller = await admin();
    const building = await create(controller.web, 'Floor Actors');
    const row = await floor(controller.web, building);
    for (const kind of ['STATUS', 'ROLE', 'REVOKED', 'F11']) {
      stage = 'actors:prepare-' + kind;
      const candidate = await admin();
      const before = await fixture.inspectFloor(row.id);
      let temporary;
      stage = 'actors:initial-gate-' + kind;
      const result = await gate(candidate.user,
        () => req(candidate.web, floors(building) + '/' + row.id, 'PATCH', edit(row, '차단 대상 층', 9)),
        async () => {
          if (kind === 'STATUS') await fixture.changeAccountActor(candidate.user, { status: 'SUSPENDED' });
          if (kind === 'ROLE') await fixture.changeAccountActor(candidate.user, { role: 'MEMBER' });
          if (kind === 'REVOKED') await call(fixture.browser(candidate.web), '/api/auth/logout', 'POST', {}, 204);
          if (kind === 'F11') temporary = await reset(controller, candidate.user);
        });
      status(result, 401, 'SESSION_INVALID');
      const after = await fixture.inspectFloor(row.id);
      check(after.version === before.version && after.events.length === before.events.length && after.sortOrder === before.sortOrder);
      if (kind === 'F11') {
        const limited = await login({ ...candidate.user, password: temporary });
        await call(limited, '/api/buildings/' + building.id + '/floors', 'GET', undefined, 403, 'PASSWORD_CHANGE_REQUIRED');
        await call(limited, floors(building) + '/' + row.id, 'PATCH', edit(row, '제한 층', 1), 403, 'PASSWORD_CHANGE_REQUIRED');
      }
      observations.push({ kind, realInitialGateEntered: true, finalSessionInvalid: true,
        floorAndEventsUnchanged: true, postgresWaitNotClaimed: true });
    }
    stage = 'actors:google-mfa-floor-and-recovery';
    const google = await admin(true);
    const created = await floor(google.web, building, 'Google 합성 층', 8);
    check(created.version === 1);
    const primary = await login(google.user);
    await call(primary, '/api/auth/mfa/recover', 'POST', { password: google.user.password, recoveryCode: google.codes[0] });
    await call(primary, '/api/buildings/' + building.id + '/floors', 'GET', undefined, 403, 'MFA_RECOVERY_RESTRICTED');
    await call(primary, floors(building), 'POST', { name: '복구 제한 층', sortOrder: 0 }, 403, 'MFA_RECOVERY_RESTRICTED');
    check((await fixture.inspectFloor(created.id)).events.length === 1);
    observations.push({ syntheticSignedGoogleMfaFloorWrite: true, recoveryReadAndWriteDenied: true });
  }
  if (scope === 'isolation-time') {
    const a = await admin();
    const b = await admin();
    const building = await create(a.web, 'Floor Isolation');
    const row = await floor(a.web, building, '조회 층 하나');
    await floor(a.web, building, '조회 층 둘', 1);
    stage = 'isolation:other-actor-and-readkind-cursor';
    const page = (await call(a.web, floors(building) + '?limit=1')).body;
    check(typeof page.nextCursor === 'string');
    const cursor = '?limit=1&cursor=' + encodeURIComponent(page.nextCursor);
    await call(b.web, floors(building) + cursor, 'GET', undefined, 400, 'VALIDATION_FAILED');
    await call(a.web, '/api/buildings/' + building.id + '/floors' + cursor, 'GET', undefined, 400, 'VALIDATION_FAILED');
    stage = 'isolation:strict-origin-csrf';
    const badOrigin = observe(await a.web.request(floors(building), 'POST', { name: '금지 층', sortOrder: 0 }, { Origin: 'https://invalid.example' }));
    check(badOrigin.status === 403);
    const badCsrf = observe(await a.web.request(floors(building), 'POST', { name: '금지 층', sortOrder: 0 }, { 'X-CSRF-Token': 'synthetic-invalid' }));
    check(badCsrf.status === 403 && await fixture.floorCount(building.id) === 2);
    observations.push({ otherActorAndReadKindCursorRejected: true, strictOriginAndCsrfDeniedBeforeMutation: true });
    stage = 'time:prepare-owned-idle-deadline';
    const deadline = await fixture.prepareBuildingDeadline(b.user, 'IDLE', 1000);
    const before = await fixture.inspectFloor(row.id);
    const release = await fixture.holdFloor(row.id);
    const pending = req(b.web, floors(building) + '/' + row.id, 'PATCH', edit(row, '만료 후 거절 층', 2));
    let waiting = false;
    try {
      const limit = Date.now() + 1200;
      while (Date.now() < limit) {
        if (await release.waiting()) { waiting = true; break; }
        await delay(15);
      }
      check(waiting);
      const remaining = new Date(deadline.expiresAt).getTime() + 60 - Date.now();
      check(remaining < 1500);
      if (remaining > 0) await delay(remaining);
    } finally { await release(); }
    status(await pending, 401, 'SESSION_INVALID');
    const after = await fixture.inspectFloor(row.id);
    check(after.version === before.version && after.events.length === before.events.length && after.sortOrder === before.sortOrder);
    observations.push({ actualFloorPostgresWaiterObserved: waiting, idleExpiryAfterWaitDenied: true,
      floorAndEventsUnchanged: true, ownerRecentAndParentInactiveWaitReused: true });
  }
  stage = 'logs';
  const raw = JSON.stringify(logs);
  check([...secrets].every(value => !raw.includes(value)));
  check(logs.every(record => Object.keys(record).every(key =>
    ['timestamp', 'requestId', 'method', 'route', 'status', 'durationMs', 'errorCode'].includes(key)) && !record.route.includes('?')));
  observations.push({ buildingReads: reads, buildingWrites: writes, sharedWriteIpLimit: 20, quotaExhaustion: false, rawLogGuard: true });
} catch (failure) {
  process.exitCode = 1;
  observations.push({ failureStage: stage, classification: failure?.name === 'AssertionError' ? 'BOOLEAN_ASSERTION'
    : failure?.message === 'ENTRY_TIMEOUT' ? 'INITIAL_GATE_TIMEOUT' : 'FIXTURE_OR_HTTP', lastHttp });
} finally {
  if (fixture) {
    try { await fixture.close(); cleaned = true; }
    catch { process.exitCode = 1; observations.push({ cleanup: 'FAIL_VALUES_HIDDEN' }); }
  }
  const report = { feature: 'F19', scope, attempt: Number(attempt), timestamp: new Date().toISOString(),
    result: process.exitCode ? 'FAIL' : 'PASS', retry: 0, observations, ownedCleanupAndBaseline: cleaned,
    realTestDatabase: true, remoteGoogle: false };
  const serialized = JSON.stringify(report, null, 2) + '\n';
  check([...secrets].every(value => !serialized.includes(value)));
  mkdirSync(new URL('../reports/F19/', import.meta.url), { recursive: true });
  writeFileSync(new URL(`../reports/F19/api-${scope}-${attempt}.json`, import.meta.url), serialized);
  console.log(serialized);
}
