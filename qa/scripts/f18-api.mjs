import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { createBuildingFixture } from '../../backend/scripts/f18-qa-fixture.mjs';

const attempt = process.argv[2];
const scope = process.argv[3];
if (!/^[123]$/.test(attempt ?? '') || !['races', 'actors', 'isolation'].includes(scope)) throw new Error('Explicit F18 scope required');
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
    expectedVersion: row.version, identityConfirmed: true, reason: 'F18 합성 제한 구성', operationId: randomUUID()
  });
  return remember(result.body.temporaryPassword);
}

try {
  fixture = await createBuildingFixture();
  remember(fixture.config.encryptionKey);
  await fixture.startApi({ port: 0, sink: record => logs.push(record) });
  if (scope === 'races') {
    const a = await admin();
    const b = await admin();
    stage = 'races:normalized-name-concurrent-create';
    const name = fixture.name('Same Building');
    const pair = await Promise.all([
      req(a.web, '/api/admin/buildings', 'POST', { name }),
      req(b.web, '/api/admin/buildings', 'POST', { name: name.toUpperCase().replaceAll(' ', '  ') })
    ]);
    check(pair.filter(row => row.status === 201).length === 1
      && pair.filter(row => row.status === 409 && row.body?.error?.code === 'BUILDING_NAME_CONFLICT').length === 1);
    check((await fixture.inspectBuilding(pair.find(row => row.status === 201).body.building.id)).events.length === 1);
    stage = 'races:concurrent-rename-to-same-key';
    const left = await create(a.web, 'Left');
    const right = await create(b.web, 'Right');
    const target = fixture.name('Joined');
    const renamed = await Promise.all([
      req(a.web, path(left), 'PATCH', patch(left, target)),
      req(b.web, path(right), 'PATCH', patch(right, target.toUpperCase()))
    ]);
    check(renamed.filter(row => row.status === 200).length === 1
      && renamed.filter(row => row.status === 409 && row.body?.error?.code === 'BUILDING_NAME_CONFLICT').length === 1);
    const both = await Promise.all([fixture.inspectBuilding(left.id), fixture.inspectBuilding(right.id)]);
    check(both.reduce((sum, row) => sum + row.version, 0) === 3
      && both.reduce((sum, row) => sum + row.events.length, 0) === 3);
    stage = 'races:edit-versus-state-transition';
    const selected = renamed.find(row => row.status === 200).body.building;
    const before = await fixture.inspectBuilding(selected.id);
    const changed = await Promise.all([
      req(a.web, path(selected), 'PATCH', { ...patch(selected, selected.name), address: '합성 주소 변경' }),
      req(b.web, path(selected) + '/deactivate', 'POST', { expectedVersion: selected.version, reason: '합성 경합 상태 사유' })
    ]);
    check(changed.filter(row => row.status === 200).length === 1
      && changed.filter(row => row.status === 409 && row.body?.error?.code === 'BUILDING_VERSION_CONFLICT').length === 1);
    const after = await fixture.inspectBuilding(selected.id);
    check(after.version === before.version + 1 && after.events.length === before.events.length + 1);
    observations.push({ concurrentNormalizedNameOneWinner: true, concurrentRenameOneWinnerNoPartialChange: true,
      editAndTransitionOneWinnerOneVersionAndEvent: true, exactLockOrderNotObserved: true });
  }
  if (scope === 'actors') {
    const controller = await admin();
    const building = await create(controller.web, 'Actor Target');
    for (const kind of ['STATUS', 'ROLE', 'REVOKED', 'F11']) {
      stage = 'actors:prepare-' + kind;
      const candidate = await admin();
      const before = await fixture.inspectBuilding(building.id);
      let temporary;
      stage = 'actors:initial-complete-before-change-' + kind;
      const result = await gate(candidate.user,
        () => req(candidate.web, path(building), 'PATCH', { ...patch(building, building.name), address: '차단 합성 주소' }),
        async () => {
          if (kind === 'STATUS') await fixture.changeAccountActor(candidate.user, { status: 'SUSPENDED' });
          if (kind === 'ROLE') await fixture.changeAccountActor(candidate.user, { role: 'MEMBER' });
          if (kind === 'REVOKED') {
            const clone = fixture.browser(candidate.web);
            await call(clone, '/api/auth/logout', 'POST', {}, 204);
          }
          if (kind === 'F11') temporary = await reset(controller, candidate.user);
        });
      status(result, 401, 'SESSION_INVALID');
      const after = await fixture.inspectBuilding(building.id);
      check(after.version === before.version && after.events.length === before.events.length);
      if (kind === 'F11') {
        const limited = await login({ ...candidate.user, password: temporary });
        await call(limited, '/api/buildings', 'GET', undefined, 403, 'PASSWORD_CHANGE_REQUIRED');
        await call(limited, path(building) + '/deactivate', 'POST', { expectedVersion: building.version, reason: '합성 유효 사유' }, 403, 'PASSWORD_CHANGE_REQUIRED');
      }
      observations.push({ kind, initialGateEntered: true, finalSessionInvalid: true, buildingAndEventsUnchanged: true, postgresWaitNotClaimed: true });
    }
    stage = 'actors:google-operator-and-recovery-boundary';
    const google = await admin(true);
    const created = await create(google.web, 'Google Admin');
    check(created.version === 1);
    const primary = await login(google.user);
    await call(primary, '/api/auth/mfa/recover', 'POST', { password: google.user.password, recoveryCode: google.codes[0] });
    await call(primary, '/api/buildings', 'GET', undefined, 403, 'MFA_RECOVERY_RESTRICTED');
    await call(primary, path(created) + '/deactivate', 'POST', { expectedVersion: created.version, reason: '복구 차단 합성 사유' }, 403, 'MFA_RECOVERY_RESTRICTED');
    check((await fixture.inspectBuilding(created.id)).events.length === 1);
    observations.push({ signedSyntheticGoogleOperatorCreatedWithMfa: true, recoveryOnlyBuildingReadAndWriteDenied: true,
      timeBoundaryDeveloperSecondPassReused: true });
  }
  if (scope === 'isolation') {
    const a = await admin();
    const b = await admin();
    const member = await fixture.create();
    const web = await login(member);
    const first = await create(a.web, 'Isolation First');
    let second = await create(a.web, 'Isolation Second');
    second = (await call(a.web, path(second), 'PATCH', { ...patch(second, second.name), address: '합성 선택 주소' })).body.building;
    const reason = remember('  <img src=x onerror=void(0)>\n\t합성 상태 사유  ');
    let row = (await call(a.web, path(first) + '/deactivate', 'POST', { expectedVersion: first.version, reason })).body.building;
    row = (await call(a.web, path(first) + '/reactivate', 'POST', { expectedVersion: row.version, reason: '합성 재개 사유' })).body.building;
    stage = 'isolation:actor-filter-readkind-building-cursors';
    const query = 'q=' + encodeURIComponent(fixture.buildingNamespace) + '&limit=1';
    const page = (await call(a.web, '/api/admin/buildings?' + query)).body;
    check(!!page.nextCursor);
    const cursor = '&cursor=' + encodeURIComponent(page.nextCursor);
    for (const [browser, target] of [
      [b.web, '/api/admin/buildings?' + query + cursor],
      [a.web, '/api/buildings?' + query + cursor],
      [a.web, '/api/admin/buildings?' + query + '&status=ACTIVE' + cursor],
      [a.web, '/api/admin/buildings?q=different&limit=1' + cursor]
    ]) await call(browser, target, 'GET', undefined, 400, 'VALIDATION_FAILED');
    const history = (await call(a.web, path(first) + '/events?limit=1')).body;
    check(!!history.nextCursor);
    await call(a.web, path(second) + '/events?limit=1&cursor=' + encodeURIComponent(history.nextCursor), 'GET', undefined, 400, 'VALIDATION_FAILED');
    const events = (await call(a.web, path(first) + '/events')).body.items;
    check(events.find(item => item.action === 'DEACTIVATED').reason === reason.trim());
    check(events.every(item => JSON.stringify(Object.keys(item.actor).sort()) === JSON.stringify(['id', 'name'])
      && !Object.hasOwn(item, 'address') && !Object.hasOwn(item, 'name')));
    const general = await call(web, '/api/buildings?' + query);
    check(general.body.items.every(item => JSON.stringify(Object.keys(item).sort())
      === JSON.stringify(['id', 'name', 'address', 'locationGuide', 'timeZone'].sort())));
    stage = 'isolation:actual-share-lock-before-deactivation';
    const release = await fixture.holdOperating(row.id);
    const pending = req(a.web, path(row) + '/deactivate', 'POST', { expectedVersion: row.version, reason: '공유 잠금 이후 합성 중지' });
    let waiter = false;
    try {
      const deadline = Date.now() + 1200;
      while (Date.now() < deadline) {
        if (await release.waiting()) { waiter = true; break; }
        await delay(15);
      }
      check(waiter);
    } finally { await release(); }
    status(await pending, 200);
    let denied = false;
    try { await fixture.operating(row.id); }
    catch (failure) { denied = failure.code === 'BUILDING_STATE_CONFLICT'; }
    check(denied);
    observations.push({ actorReadKindQueryStatusAndBuildingCursorBound: true, multilineReasonNormalizedWithoutSnapshot: true,
      memberMinimalDtoNoAdminReason: true, actualSharedLockEnteredAndPostgresWaiterObserved: true,
      releaseBeforeDeactivateThenOperatingRejected: true, noReservationCreated: true });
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
  const report = { feature: 'F18', scope, attempt: Number(attempt), timestamp: new Date().toISOString(),
    result: process.exitCode ? 'FAIL' : 'PASS', retry: 0, observations, ownedCleanupAndBaseline: cleaned,
    realTestDatabase: true, remoteGoogle: false };
  const serialized = JSON.stringify(report, null, 2) + '\n';
  check([...secrets].every(value => !serialized.includes(value)));
  mkdirSync(new URL('../reports/F18/', import.meta.url), { recursive: true });
  writeFileSync(new URL(`../reports/F18/api-${scope}-${attempt}.json`, import.meta.url), serialized);
  console.log(serialized);
}
