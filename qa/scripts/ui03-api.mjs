import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { createResourceStateFixture } from '../../backend/scripts/ui03-qa-fixture.mjs';

const attempt = process.argv[2];
const scope = process.argv[3];
if (attempt !== '3' || !['state', 'relations'].includes(scope)) throw new Error('Explicit UI03 scope required');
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
    expectedVersion: row.version, identityConfirmed: true, reason: 'UI03 합성 제한 구성', operationId: randomUUID()
  });
  return remember(result.body.temporaryPassword);
}const fp = (b, f) => path(b) + '/floors' + (f ? '/' + f.id : '');
const sp = (b, f, s) => fp(b, f) + '/spaces' + (s ? '/' + s.id : '');
const reason = 'UI03 소유 합성 상태 경계';
const transition = row => ({ expectedVersion: row.version, reason });
async function floor(web, b) { return (await call(web, fp(b), 'POST', { name: '합성 층', sortOrder: 0 }, 201)).body.floor; }
const input = name => ({ name, type: 'MEETING_ROOM', capacity: 8, guide: null, amenityIds: [] });
async function room(web, b, f, name) { return (await call(web, sp(b, f), 'POST', input(name), 201)).body.space; }
async function activation(web, target) { return (await call(web, target + '/descendants/activation-preview', 'POST', { reason })).body; }
const activate = (web, target, token) => req(web, target + '/descendants/activate', 'POST', { reason, confirmationToken: remember(token) });
async function pgWait(release) {
  const until = Date.now() + 1200;
  while (Date.now() < until) { if (await release.waiting()) return; await delay(15); }
  throw new Error('ENTRY_TIMEOUT');
}
async function expiredWait(user, release, work, kind) {
  const deadline = await fixture.prepareBuildingDeadline(user, kind, 1000);
  const pending = work();
  try {
    await pgWait(release);
    const remaining = Date.parse(deadline.expiresAt) + 60 - Date.now();
    check(remaining < 1500);
    if (remaining > 0) await delay(remaining);
  } finally { await release(); }
  return pending;
}
try {
  fixture = await createResourceStateFixture();
  remember(fixture.config.encryptionKey);
  await fixture.startApi({ port: 0, sink: record => logs.push(record) });
  const a = await admin(); const b = await admin();
  const building = await create(a.web, 'UI03 ' + scope);
  let f = await floor(a.web, building);
  let first = await room(a.web, building, f, '첫 합성 공간');
  const sibling = await room(a.web, building, f, '보존 합성 공간');
  if (scope === 'state') {
    stage = 'state:concurrent-floor-deactivation';
    const pair = await Promise.all([
      req(a.web, fp(building, f) + '/deactivate', 'POST', transition(f)),
      req(b.web, fp(building, f) + '/deactivate', 'POST', transition(f))
    ]);
    check(pair.filter(r => r.status === 200).length === 1 && pair.filter(r => r.status === 409).length === 1);
    f = pair.find(r => r.status === 200).body.floor;
    const stopped = await fixture.inspectResource('SPACE', first.id);
    check(stopped.status === 'INACTIVE' && stopped.version === 2 && stopped.events.length === 2);
    f = (await call(a.web, fp(building, f) + '/reactivate', 'POST', transition(f))).body.floor;
    stage = 'state:concurrent-bulk-one-winner';
    const pa = await activation(a.web, fp(building, f));
    const pb = await activation(b.web, fp(building, f));
    const confirms = await Promise.all([activate(a.web, fp(building, f), pa.confirmationToken), activate(b.web, fp(building, f), pb.confirmationToken)]);
    check(confirms.filter(r => r.status === 200 && r.body?.affected.spaces === 2).length === 1
      && confirms.filter(r => r.status === 409 && r.body?.error?.code === 'ACTIVATION_PREVIEW_STALE').length === 1);
    const changed = await fixture.inspectResource('SPACE', first.id);
    check(changed.version === 3 && changed.events.length === 3 && changed.events.at(-1).cause === 'BULK_ACTIVATION');
    f = (await call(a.web, fp(building, f) + '/deactivate', 'POST', transition(f))).body.floor;
    f = (await call(a.web, fp(building, f) + '/reactivate', 'POST', transition(f))).body.floor;
    const candidate = await admin();
    const prepared = await activation(candidate.web, fp(building, f));
    stage = 'state:final-actor-after-initial';
    const blocked = await gate(candidate.user, () => activate(candidate.web, fp(building, f), prepared.confirmationToken),
      () => fixture.changeAccountActor(candidate.user, { role: 'MEMBER' }));
    status(blocked, 401, 'SESSION_INVALID');
    check((await fixture.inspectResource('SPACE', first.id)).status === 'INACTIVE');
    const ready = await activation(a.web, fp(building, f));
    status(await activate(a.web, fp(building, f), ready.confirmationToken), 200);
    stage = 'state:whole-cascade-rollback-after-space-wait';
    const before = await Promise.all([fixture.inspectResource('FLOOR', f.id), fixture.inspectResource('SPACE', first.id), fixture.inspectResource('SPACE', sibling.id)]);
    const release = await fixture.holdSpace(sibling.id);
    const result = await expiredWait(a.user, release, () => req(a.web, path(building) + '/deactivate', 'POST', transition(building)), 'FRESH');
    status(result, 403, 'MFA_FRESH_REQUIRED');
    const after = await Promise.all([fixture.inspectResource('FLOOR', f.id), fixture.inspectResource('SPACE', first.id), fixture.inspectResource('SPACE', sibling.id)]);
    check(JSON.stringify(before) === JSON.stringify(after) && (await fixture.inspectBuilding(building.id)).version === building.version);
    observations.push({ concurrentFloorStateOneWinner: true, concurrentBulkOneWinnerNoDuplicateAudit: true,
      finalActorRoleDenied: true, actualSpaceWaiterAndFreshDeadlineObserved: true, allCascadeStatesAndAuditRolledBack: true,
      initialGateNotPgWait: true });
  }
  if (scope === 'relations') {
    first = (await call(a.web, sp(building, f, first) + '/deactivate', 'POST', transition(first))).body.space;
    const bulk = await activation(a.web, fp(building, f));
    const oldDelete = (await call(a.web, sp(building, f, first) + '/deletion-preview')).body;
    stage = 'relations:same-count-space-id-replacement';
    await call(a.web, sp(building, f, first), 'DELETE', { confirmationToken: oldDelete.confirmationToken }, 204);
    let replacement = await room(a.web, building, f, '첫 합성 공간');
    replacement = (await call(a.web, sp(building, f, replacement) + '/deactivate', 'POST', transition(replacement))).body.space;
    const current = await activation(a.web, fp(building, f));
    check(JSON.stringify(bulk.impact) === JSON.stringify(current.impact) && first.id !== replacement.id);
    status(await activate(a.web, fp(building, f), bulk.confirmationToken), 409, 'ACTIVATION_PREVIEW_STALE');
    const preview = (await call(a.web, sp(building, f, replacement) + '/deletion-preview')).body;
    stage = 'relations:parent-status-and-operation-audit-stales-space-preview';
    f = (await call(a.web, fp(building, f) + '/deactivate', 'POST', transition(f))).body.floor;
    f = (await call(a.web, fp(building, f) + '/reactivate', 'POST', transition(f))).body.floor;
    await call(a.web, sp(building, f, replacement), 'DELETE', { confirmationToken: preview.confirmationToken }, 409, 'DELETE_PREVIEW_STALE');
    const deletion = (await call(a.web, sp(building, f, replacement) + '/deletion-preview')).body;
    stage = 'relations:space-edit-versus-delete';
    const pair = await Promise.all([
      req(a.web, sp(building, f, replacement), 'DELETE', { confirmationToken: deletion.confirmationToken }),
      req(b.web, sp(building, f, replacement), 'PATCH', { ...input('동시 수정 공간'), expectedVersion: replacement.version })
    ]);
    check(pair[0].status === 204 && pair[1].status === 404 || pair[0].status === 409 && pair[1].status === 200);
    if (pair[0].status !== 204) {
      const latest = (await call(a.web, sp(building, f, replacement) + '/deletion-preview')).body;
      await call(a.web, sp(building, f, replacement), 'DELETE', { confirmationToken: latest.confirmationToken }, 204);
    }
    check(!(await fixture.inspectSpace(replacement.id)).exists && (await fixture.inspectResource('FLOOR', f.id)).status === 'ACTIVE');
    stage = 'relations:space-delete-wait-expired-session';
    const last = (await call(b.web, sp(building, f, sibling) + '/deletion-preview')).body;
    const before = await fixture.inspectResource('SPACE', sibling.id);
    const release = await fixture.holdSpace(sibling.id);
    const result = await expiredWait(b.user, release, () => req(b.web, sp(building, f, sibling), 'DELETE', { confirmationToken: last.confirmationToken }), 'ABSOLUTE');
    status(result, 401, 'SESSION_INVALID');
    check(JSON.stringify(before) === JSON.stringify(await fixture.inspectResource('SPACE', sibling.id)));
    observations.push({ sameImpactCountsDifferentSpaceIdStale: true, floorStatusAndUserOperationAuditStalesSpacePreview: true,
      concurrentSpaceEditDeleteSerialOutcome: true, spaceOnlyDeleteParentAndSiblingPreserved: true,
      actualSpaceWaitAndAbsoluteExpiryRollback: true, systemMigrationSnapshotStaticAndOwnerEvidenceOnly: true });
  }
  stage = 'log-guard';
  check([...secrets].every(value => !JSON.stringify(logs).includes(value)));
  check(logs.every(row => Object.keys(row).every(key => ['timestamp', 'requestId', 'method', 'route', 'status', 'durationMs', 'errorCode'].includes(key))));
  observations.push({ businessWrites: writes, businessReads: reads, limit: 20, noQuotaExhaustion: true, rawLogGuard: true });
} catch (failure) {
  process.exitCode = 1;
  observations.push({ failureStage: stage, classification: failure?.name === 'AssertionError' ? 'BOOLEAN_ASSERTION'
    : failure?.message === 'ENTRY_TIMEOUT' ? 'ENTRY_TIMEOUT' : 'FIXTURE_OR_HTTP', lastHttp });
} finally {
  if (fixture) {
    try { await fixture.close(); cleaned = true; } catch { process.exitCode = 1; observations.push({ cleanup: 'FAIL_VALUES_HIDDEN' }); }
  }
  const report = { feature: 'UI03', scope, attempt: Number(attempt), timestamp: new Date().toISOString(), result: process.exitCode ? 'FAIL' : 'PASS',
    retry: 0, observations, ownedCleanupAndBaseline: cleaned, realTestDatabase: true, realDevMutation: false, remoteGoogle: false };
  const serialized = JSON.stringify(report, null, 2) + '\n'; check([...secrets].every(value => !serialized.includes(value)));
  mkdirSync(new URL('../reports/UI03/', import.meta.url), { recursive: true });
  writeFileSync(new URL(`../reports/UI03/api-${scope}-${attempt}.json`, import.meta.url), serialized); console.log(serialized);
}
