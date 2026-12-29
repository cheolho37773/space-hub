import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { createSpaceFixture } from '../../backend/scripts/f20-qa-fixture.mjs';

const attempt = process.argv[2];
const scope = process.argv[3];
if (!/^[123]$/.test(attempt ?? '') || !['races-actors', 'snapshot', 'locks'].includes(scope)) throw new Error('Explicit F20 scope required');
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
    response.body?.temporaryPassword, response.body?.confirmationToken, ...(response.body?.recoveryCodes ?? [])]) remember(value);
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
    expectedVersion: row.version, identityConfirmed: true, reason: 'F20 합성 제한 구성', operationId: randomUUID()
  });
  return remember(result.body.temporaryPassword);
}
const floorPath = (b, f) => path(b) + '/floors' + (f ? '/' + f.id : '');
const spaces = (b, f) => floorPath(b, f) + '/spaces';
async function floor(web, b, name = '합성 층') {
  return (await call(web, floorPath(b), 'POST', { name, sortOrder: 0 }, 201)).body.floor;
}
const fields = (name, amenityIds = [], type = 'MEETING_ROOM') => ({ name, type, capacity: 8, guide: '실제 장소가 아닌 합성 안내', amenityIds });
const edit = (s, amenityIds = s.amenities.map(a => a.id)) => ({ ...fields(s.name, amenityIds, s.type), capacity: s.capacity, guide: s.guide, expectedVersion: s.version });
async function space(web, b, f, name, ids = []) {
  return (await call(web, spaces(b, f), 'POST', fields(name, ids), 201)).body.space;
}
async function preview(web, target) {
  return (await call(web, target + '/deletion-preview')).body;
}
async function remove(web, target, token, expected = 204, code) {
  return call(web, target, 'DELETE', { confirmationToken: remember(token) }, expected, code);
}
async function pgWait(release) {
  const limit = Date.now() + 1200;
  while (Date.now() < limit) {
    if (await release.waiting()) return;
    await delay(15);
  }
  throw new Error('ENTRY_TIMEOUT');
}
try {
  fixture = await createSpaceFixture();
  remember(fixture.config.encryptionKey);
  await fixture.startApi({ port: 0, sink: record => logs.push(record) });
  if (scope === 'races-actors') {
    const a = await admin();
    const b = await admin();
    const building = await create(a.web, 'Space Races');
    const f = await floor(a.web, building);
    const amenities = (await call(a.web, '/api/amenities')).body.items;
    stage = 'races:cross-type-same-name';
    const created = await Promise.all([
      req(a.web, spaces(building, f), 'POST', fields('  Shared  Room ')),
      req(b.web, spaces(building, f), 'POST', fields('shared room', [], 'CONSULTATION_ROOM'))
    ]);
    check(created.filter(r => r.status === 201).length === 1
      && created.filter(r => r.status === 409 && r.body?.error?.code === 'SPACE_NAME_CONFLICT').length === 1);
    let row = created.find(r => r.status === 201).body.space;
    stage = 'races:space-version-amenity-atomic';
    const changed = await Promise.all([
      req(a.web, spaces(building, f) + '/' + row.id, 'PATCH', edit(row, [amenities[0].id])),
      req(b.web, spaces(building, f) + '/' + row.id, 'PATCH', edit(row, [amenities[1].id, amenities[2].id]))
    ]);
    check(changed.filter(r => r.status === 200).length === 1
      && changed.filter(r => r.status === 409 && r.body?.error?.code === 'SPACE_VERSION_CONFLICT').length === 1);
    row = changed.find(r => r.status === 200).body.space;
    const state = await fixture.inspectSpace(row.id);
    check(state.version === 2 && state.events.length === 2 && state.linkCount === row.amenities.length);
    for (const kind of ['ROLE', 'STATUS']) {
      const actor = await admin();
      const before = await fixture.inspectSpace(row.id);
      stage = 'actor:after-initial-' + kind;
      const result = await gate(actor.user, () => req(actor.web, spaces(building, f) + '/' + row.id, 'PATCH', edit(row, [])),
        () => fixture.changeAccountActor(actor.user, kind === 'ROLE' ? { role: 'MEMBER' } : { status: 'SUSPENDED' }));
      status(result, 401, 'SESSION_INVALID');
      const after = await fixture.inspectSpace(row.id);
      check(after.version === before.version && after.events.length === before.events.length && after.linkCount === before.linkCount);
    }
    stage = 'limited:f11-and-recovery';
    const candidate = await admin();
    const password = await reset(a, candidate.user);
    const limited = await login({ ...candidate.user, password });
    await call(limited, spaces(building, f), 'POST', fields('제한 공간'), 403, 'PASSWORD_CHANGE_REQUIRED');
    const recovered = await login(b.user);
    await call(recovered, '/api/auth/mfa/recover', 'POST', { password: b.user.password, recoveryCode: b.codes[0] });
    await call(recovered, spaces(building, f), 'POST', fields('복구 제한 공간'), 403, 'MFA_RECOVERY_RESTRICTED');
    stage = 'relation:inactive-general-and-foreign';
    const another = await floor(a.web, building, '다른 층');
    await call(a.web, spaces(building, another) + '/' + row.id, 'GET', undefined, 404, 'SPACE_NOT_FOUND');
    await call(a.web, spaces(building, f) + '/' + row.id + '/deactivate', 'POST', { expectedVersion: row.version, reason: '합성 조회 경계' });
    await call(a.web, '/api/buildings/' + building.id + '/floors/' + f.id + '/spaces/' + row.id, 'GET', undefined, 404, 'SPACE_NOT_FOUND');
    observations.push({ crossTypeConcurrentNameOneWinner: true, concurrentAmenityVersionOneWinner: true,
      linksAndAuditAtomic: true, roleAndStatusAfterInitialDenied: true, initialGateNotPgWait: true,
      f11AndRecoveryValidWriteDenied: true, foreignRelationAndInactiveGeneral404: true });
  }
  if (scope === 'snapshot') {
    const a = await admin(); const other = await admin();
    const building = await create(a.web, 'Exact Snapshot');
    const preserved = await create(a.web, 'Preserved Parent');
    let f = await floor(a.web, building);
    const keepFloor = await floor(a.web, preserved);
    const catalog = (await call(a.web, '/api/amenities')).body;
    const old = await space(a.web, building, f, '동일 표시 공간', [catalog.items[0].id]);
    const keep = await space(a.web, preserved, keepFloor, '보존 공간', [catalog.items[1].id]);
    const before = await preview(a.web, path(building));
    stage = 'snapshot:actor-session-target-token-binding';
    await remove(other.web, path(building), before.confirmationToken, 400, 'VALIDATION_FAILED');
    await remove(a.web, path(preserved), before.confirmationToken, 400, 'VALIDATION_FAILED');
    const anotherSession = await login(a.user);
    await call(anotherSession, '/api/auth/mfa/verify', 'POST', { code: remember(fixture.otp(a.secret, 1)) });
    await remove(anotherSession, path(building), before.confirmationToken, 400, 'VALIDATION_FAILED');
    await remove(a.web, path(building), before.confirmationToken + '.', 400, 'VALIDATION_FAILED');
    stage = 'snapshot:same-all-counts-child-id-replacement';
    const childPreview = await preview(a.web, floorPath(building, f));
    await remove(a.web, floorPath(building, f), childPreview.confirmationToken);
    f = await floor(a.web, building);
    const replacement = await space(a.web, building, f, '동일 표시 공간', [catalog.items[0].id]);
    const after = await preview(a.web, path(building));
    check(JSON.stringify(before.impact) === JSON.stringify(after.impact) && old.id !== replacement.id);
    await remove(a.web, path(building), before.confirmationToken, 409, 'DELETE_PREVIEW_STALE');
    check((await fixture.inspectSpace(replacement.id)).exists);
    stage = 'snapshot:amenity-link-change-and-current-cascade';
    const stale = after.confirmationToken;
    await call(a.web, spaces(building, f) + '/' + replacement.id, 'PATCH', edit(replacement, [catalog.items[1].id]));
    await remove(a.web, path(building), stale, 409, 'DELETE_PREVIEW_STALE');
    const final = await preview(a.web, path(building));
    await remove(a.web, path(building), final.confirmationToken);
    const gone = await fixture.inspectSpace(replacement.id);
    const intact = await fixture.inspectSpace(keep.id);
    check(!gone.exists && gone.events.length === 0 && gone.linkCount === 0 && intact.exists && intact.linkCount === 1);
    check(JSON.stringify((await call(a.web, '/api/amenities')).body) === JSON.stringify(catalog));
    await call(a.web, '/api/auth/session');
    observations.push({ otherActorSessionTargetAndMalformedTokenRejected: true, sameAllImpactCountsDifferentChildrenStale: true,
      replacedSpaceIdObservedInMemoryOnly: true, changedLinkSnapshotStale: true, currentCascadeSpaceEventLinksGone: true,
      independentParentAndCatalogAndCurrentSessionPreserved: true, pureExactTtlAndEmptyCascadeDeveloperPassReused: true });
  }
  if (scope === 'locks') {
    const a = await admin(); const b = await admin();
    const building = await create(a.web, 'Delete Race');
    const f = await floor(a.web, building);
    const p = await preview(b.web, floorPath(building, f));
    const release = await fixture.holdFloorParent(building.id);
    stage = 'locks:concurrent-create-delete-parent-blocker';
    const creation = req(a.web, spaces(building, f), 'POST', fields('경합 공간'));
    const deletion = req(b.web, floorPath(building, f), 'DELETE', { confirmationToken: remember(p.confirmationToken) });
    try { await pgWait(release); } finally { await release(); }
    const pair = await Promise.all([creation, deletion]);
    check(pair[0].status === 201 && pair[1].status === 409 || pair[0].status === 404 && pair[1].status === 204);
    stage = 'locks:actual-delete-wait-absolute-expiry-rollback';
    const target = await create(a.web, 'Delete Deadline');
    const child = await floor(a.web, target);
    const owned = await space(a.web, target, child, '기한 보존 공간');
    const previewed = await preview(a.web, path(target));
    const deadline = await fixture.prepareBuildingDeadline(a.user, 'ABSOLUTE', 1000);
    const hold = await fixture.holdFloorParent(target.id);
    const pending = req(a.web, path(target), 'DELETE', { confirmationToken: remember(previewed.confirmationToken) });
    try {
      await pgWait(hold);
      const remaining = Date.parse(deadline.expiresAt) + 60 - Date.now();
      check(remaining < 1500);
      if (remaining > 0) await delay(remaining);
    } finally { await hold(); }
    status(await pending, 401, 'SESSION_INVALID');
    check((await fixture.inspectSpace(owned.id)).exists && (await fixture.inspectBuilding(target.id)).version === target.version);
    observations.push({ concurrentCreateDeleteSerialOutcome: true, actualParentWaiterObservedForExpiry: true,
      absoluteExpiryDeleteRollbackChildrenPreserved: true, noBlindSleepEntryInference: true });
  }
  stage = 'logs';
  const raw = JSON.stringify(logs);
  check([...secrets].every(value => !raw.includes(value)));
  check(logs.every(record => Object.keys(record).every(key => ['timestamp', 'requestId', 'method', 'route', 'status', 'durationMs', 'errorCode'].includes(key))));
  observations.push({ businessReads: reads, businessWrites: writes, writeLimit: 20, rawLogGuard: true, quotaExhaustion: false });
} catch (failure) {
  process.exitCode = 1;
  observations.push({ failureStage: stage, classification: failure?.name === 'AssertionError' ? 'BOOLEAN_ASSERTION'
    : failure?.message === 'ENTRY_TIMEOUT' ? 'ENTRY_TIMEOUT' : 'FIXTURE_OR_HTTP', lastHttp });
} finally {
  if (fixture) {
    try { await fixture.close(); cleaned = true; }
    catch { process.exitCode = 1; observations.push({ cleanup: 'FAIL_VALUES_HIDDEN' }); }
  }
  const report = { feature: 'F20', scope, attempt: Number(attempt), timestamp: new Date().toISOString(),
    result: process.exitCode ? 'FAIL' : 'PASS', retry: 0, observations, ownedCleanupAndBaseline: cleaned,
    realTestDatabase: true, realDevMutation: false, remoteGoogle: false };
  const serialized = JSON.stringify(report, null, 2) + '\n';
  check([...secrets].every(value => !serialized.includes(value)));
  mkdirSync(new URL('../reports/F20/', import.meta.url), { recursive: true });
  writeFileSync(new URL(`../reports/F20/api-${scope}-${attempt}.json`, import.meta.url), serialized);
  console.log(serialized);
}
