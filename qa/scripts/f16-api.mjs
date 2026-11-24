import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createGoogleAuthFixture } from '../../backend/scripts/f12-qa-fixture.mjs';

const attempt = process.argv[2];
const scope = process.argv[3];
if (!/^[123]$/.test(attempt ?? '') || !['profile', 'actors', 'families'].includes(scope)) {
  throw new Error('Explicit F16 attempt and scope required');
}
const check = value => assert.equal(Boolean(value), true);
const secrets = new Set();
const observations = [];
const logs = [];
let fixture;
let stage = 'fixture';
let lastHttp;
let writes = 0;
let reads = 0;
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
  if (path.startsWith('account/')) {
    if (method === 'GET') check(++reads < 100);
    else check(++writes < 20);
  }
  const response = observe(await web.auth(path, method, body));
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
  await call(web, 'session');
  await call(web, 'login', 'POST', { email: user.email, password: user.password });
  return web;
}
async function profile(web) { return (await call(web, 'account/profile')).body.profile; }
async function family(web) {
  const rows = (await call(web, 'account/sessions')).body.items;
  check(rows.filter(row => row.current).length === 1);
  return rows.find(row => row.current).id;
}
async function admin() {
  const user = await fixture.create({ role: 'SUPER_ADMIN' });
  const web = await login(user);
  const enrollment = (await call(web, 'mfa/enrollment/start', 'POST', { password: user.password })).body;
  const confirmed = (await call(web, 'mfa/enrollment/confirm', 'POST', {
    enrollmentId: enrollment.enrollmentId, code: remember(fixture.otp(enrollment.secret))
  })).body;
  return { user, web, secret: enrollment.secret, codes: confirmed.recoveryCodes };
}
async function entered(release) {
  let timer;
  try {
    await Promise.race([release.entered, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('ENTRY_TIMEOUT')), 5000);
    })]);
  } finally { clearTimeout(timer); }
}
async function hold(user, work, change) {
  const release = fixture.holdAccountAction(user);
  const pending = work();
  try { await entered(release); await change(); }
  finally { release(); }
  return pending;
}
async function reset(staff, user) {
  const anon = fixture.browser();
  await call(anon, 'session');
  await call(anon, 'password-reset-requests', 'POST', { email: user.email }, 202);
  const search = observe(await staff.web.request('/api/admin/password-reset-requests/search', 'POST', { status: 'PENDING', limit: 50 }));
  status(search, 200);
  const row = search.body.items.find(item => item.target.id === user.id);
  check(!!row);
  const result = observe(await staff.web.request('/api/admin/password-reset-requests/' + row.id + '/approve', 'POST', {
    expectedVersion: row.version, identityConfirmed: true, reason: 'F16 합성 제한 경계', operationId: randomUUID()
  }));
  status(result, 200);
  return remember(result.body.temporaryPassword);
}

try {
  fixture = await createGoogleAuthFixture();
  remember(fixture.config.encryptionKey);
  await fixture.startApi({ port: 0, sink: record => logs.push(record) });
  if (scope === 'profile') {
    const user = await fixture.create();
    const web = await login(user);
    const second = await login(user);
    const initial = await profile(web);
    const before = await fixture.accountState(user);
    stage = 'profile:concurrent-same-version';
    const responses = await Promise.all([
      req(web, 'account/profile', 'PATCH', { name: '동시 합성 첫째', department: null, expectedVersion: initial.profileVersion }),
      req(second, 'account/profile', 'PATCH', { name: '동시 합성 둘째', department: '합성 부서', expectedVersion: initial.profileVersion })
    ]);
    check(responses.filter(row => row.status === 200).length === 1);
    check(responses.filter(row => row.status === 409 && row.body?.error?.code === 'ACCOUNT_PROFILE_CONFLICT').length === 1);
    const winner = responses.find(row => row.status === 200).body.profile;
    const after = await fixture.accountState(user);
    check(after.profileVersion === before.profileVersion + 1 && after.authVersion === before.authVersion
      && after.statusVersion === before.statusVersion && after.events.length === before.events.length + 1);
    check((await profile(web)).name === winner.name);
    observations.push({ concurrentPatchRequests: 2, oneWinnerAndOne409: true, profileIncrementAndEventExactlyOne: true });
    stage = 'profile:actor-bound-cursor';
    const foreign = await fixture.create();
    const foreignWeb = await login(foreign);
    const page = (await call(web, 'account/sessions?limit=1')).body;
    check(!!page.nextCursor);
    await call(foreignWeb, 'account/sessions?limit=1&cursor=' + encodeURIComponent(page.nextCursor), 'GET', undefined, 400, 'VALIDATION_FAILED');
    const tampered = page.nextCursor.slice(0, -1) + (page.nextCursor.endsWith('A') ? 'B' : 'A');
    await call(web, 'account/sessions?limit=1&cursor=' + encodeURIComponent(tampered), 'GET', undefined, 400, 'VALIDATION_FAILED');
    observations.push({ foreignCursorRejected: true, tamperedCursorRejected: true, cursorTtlNotInvented: true });
  }
  if (scope === 'actors') {
    for (const kind of ['STATUS', 'ROLE', 'EXPIRED', 'REVOKED', 'F11']) {
      stage = 'actors:prepare-' + kind;
      const user = await fixture.create();
      const web = await login(user);
      const initial = await profile(web);
      const ownFamily = await family(web);
      const before = await fixture.accountState(user);
      const extra = kind === 'REVOKED' ? await login(user) : null;
      const staff = kind === 'F11' ? await admin() : null;
      stage = 'actors:initial-complete-before-change-' + kind;
      let temporary;
      const result = await hold(user,
        () => req(web, 'account/profile', 'PATCH', { name: '차단되어야 할 합성 수정', department: null, expectedVersion: initial.profileVersion }),
        async () => {
          if (kind === 'STATUS') await fixture.changeAccountActor(user, { status: 'SUSPENDED' });
          if (kind === 'ROLE') await fixture.changeAccountActor(user, { role: 'SUPER_ADMIN' });
          if (kind === 'EXPIRED') await fixture.expireFamily(user, ownFamily);
          if (kind === 'REVOKED') await call(extra, 'account/sessions/' + ownFamily, 'DELETE', undefined, 204);
          if (kind === 'F11') temporary = await reset(staff, user);
        });
      status(result, 401, 'SESSION_INVALID');
      const after = await fixture.accountState(user);
      check(after.profileVersion === before.profileVersion
        && after.events.filter(row => row.operation === 'PROFILE_UPDATED').length === before.events.filter(row => row.operation === 'PROFILE_UPDATED').length);
      if (kind === 'F11') {
        const limited = await login({ ...user, password: temporary });
        for (const [path, method, body] of [
          ['account/profile', 'GET', undefined],
          ['account/profile', 'PATCH', { name: '제한 합성 이름', department: null, expectedVersion: initial.profileVersion }],
          ['account/sessions/revoke-all', 'POST', {}]
        ]) await call(limited, path, method, body, 403, 'PASSWORD_CHANGE_REQUIRED');
      }
      observations.push({ kind, initialGateEntered: true, postgresWaitNotClaimed: true, finalSessionInvalid: true, profileUnchanged: true });
    }
    stage = 'actors:recovery-capability';
    const staff = await admin();
    const primary = await login(staff.user);
    await call(primary, 'mfa/recover', 'POST', { password: staff.user.password, recoveryCode: staff.codes[0] });
    const before = await fixture.accountState(staff.user);
    await call(primary, 'account/profile', 'GET', undefined, 403, 'MFA_RECOVERY_RESTRICTED');
    await call(primary, 'account/sessions/revoke-others', 'POST', {}, 403, 'MFA_RECOVERY_RESTRICTED');
    const after = await fixture.accountState(staff.user);
    check(after.events.length === before.events.length && after.profileVersion === before.profileVersion);
    observations.push({ recoveryOnlyAccountReadAndWriteRejected: true, noAccountMutation: true });
  }
  if (scope === 'families') {
    stage = 'families:rotation-before-final-revoke';
    const staff = await admin();
    const second = await login(staff.user);
    const target = await family(second);
    const old = fixture.browser(second);
    const result = await hold(staff.user,
      () => req(staff.web, 'account/sessions/' + target, 'DELETE'),
      async () => {
        await call(second, 'mfa/verify', 'POST', { code: remember(fixture.otp(staff.secret, 1)) });
      });
    status(result, 204);
    await call(old, 'me', 'GET', undefined, 401);
    await call(second, 'me', 'GET', undefined, 401);
    const rotated = (await fixture.accountState(staff.user)).families.find(row => row.id === target);
    check(rotated.rows === 2 && rotated.timeValidNonrevoked === 0);
    observations.push({ initialGateBeforeRotation: true, selectedPreRotationFamilyRevokedIncludingNewRow: true,
      actualOverlapWithGate: true, postgresWaitNotClaimed: true });
    stage = 'families:concurrent-rotation-and-revoke';
    const competing = await admin();
    const unverified = await login(competing.user);
    const competingTarget = await family(unverified);
    const pair = await Promise.all([
      req(competing.web, 'account/sessions/' + competingTarget, 'DELETE'),
      req(unverified, 'mfa/verify', 'POST', { code: remember(fixture.otp(competing.secret, 1)) })
    ]);
    status(pair[0], 204);
    check([200, 401].includes(pair[1].status));
    await call(unverified, 'me', 'GET', undefined, 401);
    check((await fixture.accountState(competing.user)).families.find(row => row.id === competingTarget).timeValidNonrevoked === 0);
    observations.push({ simultaneousRotationAndRevoke: true, rotationStatus: pair[1].status, noLiveTargetFamily: true, exactLockOrderNotObserved: true });
    stage = 'families:concurrent-new-login-and-revoke-all';
    const user = await fixture.create();
    const web = await login(user);
    const newcomer = fixture.browser();
    await call(newcomer, 'session');
    const pairAll = await Promise.all([
      req(web, 'account/sessions/revoke-all', 'POST', {}),
      req(newcomer, 'login', 'POST', { email: user.email, password: user.password })
    ]);
    status(pairAll[0], 204); status(pairAll[1], 200);
    const alive = (await fixture.accountState(user)).families.filter(row => row.timeValidNonrevoked > 0).length;
    check(alive === 0 || alive === 1);
    const access = await req(newcomer, 'me');
    status(access, alive === 1 ? 200 : 401);
    await call(web, 'me', 'GET', undefined, 401);
    observations.push({ simultaneousLoginAndRevokeAll: true, newFamilySurvivesAccordingToSerializedResult: alive === 1,
      postStateMatchesAuthentication: true, exactLockOrderNotObserved: true });
  }
  stage = 'logs';
  const serialized = JSON.stringify(logs);
  check([...secrets].every(value => !serialized.includes(value)));
  check(logs.every(record => Object.keys(record).every(key =>
    ['timestamp', 'requestId', 'method', 'route', 'status', 'durationMs', 'errorCode'].includes(key)) && !record.route.includes('?')));
  observations.push({ accountReadRequests: reads, accountWriteRequests: writes, sharedWriteIpLimit: 20,
    quotaExhaustion: false, logSchemaAndSecretGuard: true });
} catch (failure) {
  process.exitCode = 1;
  observations.push({ failureStage: stage, classification: failure?.name === 'AssertionError' ? 'BOOLEAN_ASSERTION'
    : failure?.message === 'ENTRY_TIMEOUT' ? 'INITIAL_GATE_TIMEOUT' : 'FIXTURE_OR_HTTP', lastHttp });
} finally {
  if (fixture) {
    try { await fixture.close(); cleaned = true; }
    catch { process.exitCode = 1; observations.push({ cleanup: 'FAIL_VALUES_HIDDEN' }); }
  }
  const report = { feature: 'F16', scope, attempt: Number(attempt), timestamp: new Date().toISOString(),
    result: process.exitCode ? 'FAIL' : 'PASS', retry: 0, observations, ownedCleanupAndBaseline: cleaned,
    realTestDatabase: true, remoteGoogle: false };
  const serialized = JSON.stringify(report, null, 2) + '\n';
  check([...secrets].every(value => !serialized.includes(value)));
  mkdirSync(new URL('../reports/F16/', import.meta.url), { recursive: true });
  writeFileSync(new URL(`../reports/F16/api-${scope}-${attempt}.json`, import.meta.url), serialized);
  console.log(serialized);
}
