import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { createGoogleAuthFixture } from '../../backend/scripts/f12-qa-fixture.mjs';

const attempt = process.argv[2];
const only = process.argv[3];
if (!/^[123]$/.test(attempt ?? '') || (only && !['relogin', 'password-change', 'context', 'races', 'states'].includes(only))) throw new Error('Explicit protocol scope required');
const secrets = new Set();
const results = [];
const observations = [];
let phase = 'fixture-start';
let fixture;
let logs;
let lastHttp;
const check = value => assert.equal(Boolean(value), true);
const remember = value => { if (typeof value === 'string' && value) secrets.add(value); return value; };
function observe(response) {
  for (const raw of response.headers.getSetCookie()) remember(raw.split(';')[0].split('=').slice(1).join('='));
  for (const value of [response.body?.csrfToken, response.body?.auth?.csrfToken,
    response.body?.temporaryPassword, response.body?.secret]) remember(value);
  for (const value of response.body?.recoveryCodes ?? []) remember(value);
  return response;
}
async function request(web, path, method = 'GET', body) {
  const response = observe(await web.request(path, method, body));
  lastHttp = { method, route: path.split('?')[0].replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, ':id'), status: response.status };
  return response;
}
const auth = (web, path, method = 'GET', body) => request(web, '/api/auth/' + path, method, body);
function status(response, code, error) {
  if (lastHttp) {
    lastHttp.expectedStatus = code;
    const allowed = ['SIGNIN_NOT_ALLOWED', 'SIGNUP_NOT_ALLOWED', 'OAUTH_RESTART_REQUIRED', 'OAUTH_FLOW_INVALID',
      'OAUTH_EXPIRED', 'SIGNUP_UNAVAILABLE', 'MEMBER_UNAVAILABLE', 'OAUTH_LOGIN_METHOD_UNSUPPORTED',
      'AUTH_RATE_LIMITED', 'SERVICE_NOT_READY', 'VALIDATION_FAILED', 'CSRF_INVALID', 'MFA_REQUIRED', 'MFA_FRESH_REQUIRED', 'SESSION_INVALID'];
    lastHttp.errorCode = allowed.includes(response.body?.error?.code) ? response.body.error.code : null;
  }
  check(response.status === code);
  if (error) check(response.body?.error?.code === error);
}
async function fresh() {
  const web = fixture.browser();
  status(await auth(web, 'session'), 200);
  return web;
}
async function begin(web, options = {}, provided) {
  const response = provided ?? await auth(web, 'google/start', 'POST', {});
  status(response, 200);
  const url = new URL(response.body.authorizationUrl);
  for (const key of ['state', 'nonce', 'code_challenge']) remember(url.searchParams.get(key));
  const code = fixture.code(response.body.authorizationUrl, options);
  remember(code.subject);
  remember(code.callbackPath);
  const callback = new URL(code.callbackPath, 'http://127.0.0.1');
  remember(callback.searchParams.get('code'));
  return code;
}
async function callback(web, code, success = true) {
  const response = await request(web, code.callbackPath);
  status(response, 303);
  check(response.headers.get('location') === (success ? '/auth/google/complete' : '/auth/google/failed'));
  check(!response.headers.getSetCookie().some(value => value.startsWith('sh_session_')));
  return response;
}
async function profile(web, options = {}) {
  const code = await begin(web, options);
  await callback(web, code);
  const response = await auth(web, 'google/finish', 'POST', {});
  status(response, 200);
  check(response.body.nextAction === 'COMPLETE_PROFILE');
  return { code, response };
}
async function signup(web, value) {
  const email = value.response.body.profile.email;
  check(typeof email === 'string');
  return auth(web, 'google/signup', 'POST', { name: 'F12 합성 경계 회원', email });
}
async function newGoogle() {
  const web = await fresh();
  const value = await profile(web);
  status(await signup(web, value), 201);
  const user = await fixture.inspectSubject(value.code.subject);
  check(!!user);
  return { web, subject: value.code.subject, user, email: value.response.body.profile.email };
}
async function localLogin(web, user) {
  remember(user.password);
  return auth(web, 'login', 'POST', { email: user.email, password: user.password });
}
async function admin() {
  const user = await fixture.create({ role: 'SUPER_ADMIN' });
  const web = await fresh();
  status(await localLogin(web, user), 200);
  const started = await auth(web, 'mfa/enrollment/start', 'POST', { password: user.password });
  status(started, 200);
  status(await auth(web, 'mfa/enrollment/confirm', 'POST', {
    enrollmentId: started.body.enrollmentId, code: fixture.otp(started.body.secret)
  }), 200);
  return { web, user };
}
async function entered(release) {
  let timer;
  try {
    await Promise.race([release.entered, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('EXCHANGE_ENTRY_TIMEOUT')), 5000); })]);
    check(release.waiting());
  } finally { clearTimeout(timer); }
}
async function noSession(web) {
  const state = await auth(web, 'session');
  status(state, 200);
  check(state.body.user === null);
}
async function group(name, work) {
  if (['relogin', 'password-change'].includes(name) && only !== name) return;
  if (only && only !== name) return;
  phase = name + ':fixture';
  logs = [];
  fixture = await createGoogleAuthFixture();
  remember(fixture.config.encryptionKey);
  await fixture.startApi({ port: 0, sink: record => logs.push(record) });
  const before = await fixture.budget();
  check(before.start.remaining === 10 && before.signup.remaining === 10);
  observations.push({ group: name, stage: 'budget-before', ...before });
  try {
    await work();
    const after = await fixture.budget();
    check(after.start.remaining > 0 && after.signup.remaining > 0);
    observations.push({ group: name, stage: 'budget-after', ...after });
    const serializedLogs = JSON.stringify(logs);
    check([...secrets].every(value => !serializedLogs.includes(value)));
    check(logs.every(record => Object.keys(record).every(key => ['timestamp', 'requestId', 'method', 'route', 'status', 'durationMs', 'errorCode'].includes(key))
      && !record.route.includes('?')));
    observations.push({ group: name, stage: 'safe-log-schema', rawSecretsAbsent: true, fixedRoutesOnly: true });
    results.push({ group: name, result: 'PASS' });
  } finally {
    const workPhase = phase;
    phase = name + ':cleanup';
    await fixture.close();
    fixture = null;
    results.push({ group: name, result: 'CLEANUP_BASELINE_PASS' });
    phase = workPhase;
  }
}

try {
  await group('relogin', async () => {
    phase = 'relogin:valid-password-session-relogin-contract';
    const user = await fixture.create();
    const web = await fresh();
    status(await localLogin(web, user), 200);
    const old = fixture.browser(web);
    const response = await localLogin(web, user);
    const previousSession = await auth(old, 'me');
    const current = await auth(web, 'me');
    observations.push({ group: 'relogin', name: 'existing-password-session-contract',
      loginStatus: response.status,
      errorCode: ['SIGNIN_NOT_ALLOWED', 'OAUTH_RESTART_REQUIRED', 'SIGNUP_NOT_ALLOWED'].includes(response.body?.error?.code)
        ? response.body.error.code : null,
      oldSessionStatus: previousSession.status, currentSessionStatus: current.status,
      currentUserPreserved: current.body?.user?.id === user.id });
    status(response, 200);
    status(previousSession, 401);
    status(current, 200);
    phase = 'relogin:authenticated-bootstrap-and-read-idle';
    await fixture.expireContext(web);
    const restored = await auth(web, 'session');
    status(restored, 200);
    check(restored.body.user.id === user.id
      && restored.body.session.idleExpiresAt === current.body.session.idleExpiresAt
      && restored.body.session.absoluteExpiresAt === current.body.session.absoluteExpiresAt);
    const afterRead = await fixture.inspectBrowser(web);
    check(afterRead.context.present && !afterRead.context.expired);
    observations.push({ group: 'relogin', name: 'authenticated-context-bootstrap', restored: true, serviceIdleExtended: false });
    phase = 'relogin:old-session-revoked-after-observed-blocker';
    const totalBefore = (await fixture.inspectUser(user)).sessions.total;
    const release = await fixture.holdBrowserContext(web);
    const pending = localLogin(web, user).then(response => ({ response }), () => ({ failed: true }));
    let blocked = false;
    try {
      const until = Date.now() + 1200;
      while (Date.now() < until) {
        if (await release.waiting()) { blocked = true; break; }
        await delay(20);
      }
      check(blocked);
      await release({ revokeSession: true });
    } finally { await release(); }
    const completed = await pending;
    check(!completed.failed);
    status(completed.response, 401, 'SESSION_INVALID');
    check((await fixture.inspectUser(user)).sessions.total === totalBefore);
    observations.push({ group: 'relogin', name: 'mid-login-revocation', actualBlocker: blocked,
      finalStatus: completed.response.status, newSessionInserted: false });
  });
  await group('password-change', async () => {
    phase = 'password-change:successful-change-then-new-login';
    const user = await fixture.create();
    const web = await fresh();
    status(await localLogin(web, user), 200);
    const old = fixture.browser(web);
    const password = remember('F12 changed ' + randomUUID());
    status(await auth(web, 'password/change', 'POST', {
      currentPassword: user.password, newPassword: password, newPasswordConfirmation: password
    }), 200);
    const previous = await auth(old, 'me');
    const anonymous = await auth(web, 'session');
    const context = await fixture.inspectBrowser(web);
    const login = await auth(web, 'login', 'POST', { email: user.email, password });
    observations.push({ group: 'password-change', name: 'post-change-new-login-contract',
      oldSessionStatus: previous.status, anonymousUser: anonymous.body.user === null,
      browserPhaseAfterChange: context.context.phase, newLoginStatus: login.status,
      errorCode: ['SIGNIN_NOT_ALLOWED', 'OAUTH_RESTART_REQUIRED'].includes(login.body?.error?.code) ? login.body.error.code : null });
    status(previous, 401);
    status(anonymous, 200);
    status(login, 200);
  });
  await group('context', async () => {
    phase = 'context:cancel-during-observed-exchange';
    const web = await fresh();
    const first = await begin(web);
    const release = fixture.holdExchange();
    const pending = callback(web, first, false).then(() => true, () => false);
    await entered(release);
    const held = await fixture.inspectBrowser(web);
    check(held.flows.processing === 1 && !held.session.present);
    status(await auth(web, 'google/cancel', 'POST', {}), 204);
    release();
    check(await pending);
    const denied = await auth(web, 'google/finish', 'POST', {});
    check([400, 409].includes(denied.status));
    await noSession(web);
    phase = 'context:proof-cancel-and-new-start';
    const second = await profile(web);
    const oldCookies = web.snapshot().cookie;
    status(await auth(web, 'google/cancel', 'POST', {}), 204);
    check([400, 409].includes((await auth(web, 'google/finish', 'POST', {})).status));
    const third = await begin(web);
    const stale = observe(await web.auth('google/finish', 'POST', {}, { Cookie: oldCookies }));
    check([400, 409].includes(stale.status));
    await callback(web, second.code, false);
    await callback(web, third);
    status(await auth(web, 'google/cancel', 'POST', {}), 204);
    phase = 'context:concurrent-callback-one-claim';
    const pair = await fresh();
    const code = await begin(pair);
    const callbacks = await Promise.all([request(pair, code.callbackPath), request(pair, code.callbackPath)]);
    check(callbacks.every(value => value.status === 303)
      && callbacks.filter(value => value.headers.get('location') === '/auth/google/complete').length === 1
      && callbacks.filter(value => value.headers.get('location') === '/auth/google/failed').length === 1);
    const state = await fixture.inspectBrowser(pair);
    check(state.proof.present && state.proof.currentGeneration && state.flows.total === 0 && !state.session.present);
    phase = 'context:password-login-during-observed-exchange';
    const local = await fixture.create();
    const account = await fresh();
    const late = await begin(account);
    const gate = fixture.holdExchange();
    const delayed = callback(account, late, false).then(() => true, () => false);
    await entered(gate);
    status(await localLogin(account, local), 200);
    gate();
    check(await delayed);
    status(await auth(account, 'google/finish', 'POST', {}), 409);
    status(await auth(account, 'google/cancel', 'POST', {}), 204);
    const me = await auth(account, 'me');
    status(me, 200);
    check(me.body.user.id === local.id && me.body.authenticationMethod === 'PASSWORD');
    const final = await fixture.inspectBrowser(account);
    check(final.context.phase === 'SIGNED_IN' && final.session.authenticationMethod === 'PASSWORD' && !final.proof.present);
    observations.push({ group: 'context', exchangeEntryObserved: true, lateCallbackRejected: true, currentPasswordAccountPreserved: true });
  });

  await group('races', async () => {
    phase = 'races:same-sub-signup';
    const a = await fresh();
    const p = await profile(a);
    const b = await fresh();
    const q = await profile(b, { subject: p.code.subject, email: p.response.body.profile.email });
    const raced = await Promise.all([signup(a, p), signup(b, q)]);
    check(raced.filter(value => value.status === 201).length === 1 && raced.filter(value => value.status === 409).length === 1);
    const owner = await fixture.inspectSubject(p.code.subject);
    check(owner.reviews.length === 1 && owner.credentialCount === 0);
    phase = 'races:same-email-different-sub';
    const email = 'qa.' + randomUUID() + '@space-hub.invalid';
    const c = await fresh();
    const cp = await profile(c, { email });
    const d = await fresh();
    const dp = await profile(d, { email });
    const conflict = await Promise.all([signup(c, cp), signup(d, dp)]);
    check(conflict.filter(value => value.status === 201).length === 1 && conflict.filter(value => value.status === 409).length === 1);
    const states = await Promise.all([fixture.inspectSubject(cp.code.subject), fixture.inspectSubject(dp.code.subject)]);
    check(states.filter(Boolean).length === 1 && states.filter(Boolean)[0].reviews.length === 1);
    phase = 'races:password-login-versus-linked-finish';
    await fixture.setStatus(p.code.subject, 'ACTIVE');
    const local = await fixture.create();
    const same = await fresh();
    const code = await begin(same, { subject: p.code.subject });
    await callback(same, code);
    const before = (await fixture.inspectUser(owner.id)).sessions.total;
    const issued = await Promise.all([localLogin(same, local), auth(same, 'google/finish', 'POST', {})]);
    check(issued.filter(value => value.status === 200).length === 1 && issued.filter(value => value.status === 409).length === 1);
    const total = (await fixture.inspectUser(owner.id)).sessions.total + (await fixture.inspectUser(local)).sessions.total;
    check(total === before + 1);
    phase = 'races:password-login-versus-new-signup';
    const target = await fixture.create();
    const shared = await fresh();
    const ready = await profile(shared);
    const changes = await Promise.all([localLogin(shared, target), signup(shared, ready)]);
    check(changes.filter(value => [200, 201].includes(value.status)).length === 1
      && changes.filter(value => value.status === 409).length === 1);
    const context = await fixture.inspectBrowser(shared);
    check(context.context.phase === 'SIGNED_IN' && context.session.present);
    observations.push({ group: 'races', simultaneousRequests: true, exactOneSuccessfulSessionIntent: true,
      orderingNotAssumed: true, identityRaceSingleWinner: true });
  });

  await group('states', async () => {
    phase = 'states:real-reject-resubmit-approve';
    const member = await newGoogle();
    const staff = await admin();
    const own = await auth(member.web, 'me');
    status(own, 200);
    const current = await request(member.web, '/api/membership/application');
    status(current, 200);
    const application = current.body.current;
    status(await request(staff.web, '/api/admin/membership-applications/' + application.id + '/reject', 'POST', {
      expectedVersion: application.version, reason: 'F12 합성 Google 신청 반려'
    }), 200);
    const rejected = await fresh();
    const rejectedCode = await begin(rejected, { subject: member.subject });
    await callback(rejected, rejectedCode);
    const rejectedAuth = await auth(rejected, 'google/finish', 'POST', {});
    status(rejectedAuth, 200);
    check(rejectedAuth.body.auth.access === 'SELF_ONLY' && rejectedAuth.body.auth.user.status === 'REJECTED');
    const old = await request(rejected, '/api/membership/application');
    const resubmitted = await request(rejected, '/api/membership/application/resubmit', 'POST', {
      applicationId: old.body.current.id, expectedVersion: old.body.current.version, name: 'F12 합성 재신청'
    });
    status(resubmitted, 200);
    phase = 'states:resubmit-existing-browser-restart';
    const anonymous = await auth(rejected, 'session');
    status(anonymous, 200);
    const resubmitContext = await fixture.inspectBrowser(rejected);
    const restarted = await auth(rejected, 'google/start', 'POST', {});
    observations.push({ group: 'states', name: 'resubmit-restart-contract',
      anonymousUser: anonymous.body.user === null, browserPhase: resubmitContext.context.phase,
      startStatus: restarted.status, errorCode: ['SIGNIN_NOT_ALLOWED', 'OAUTH_RESTART_REQUIRED'].includes(restarted.body?.error?.code)
        ? restarted.body.error.code : null });
    status(restarted, 200);
    status(await request(staff.web, '/api/admin/membership-applications/' + resubmitted.body.applicationId + '/approve', 'POST', {
      expectedVersion: resubmitted.body.version
    }), 200);
    const active = rejected;
    const activeCode = await begin(active, { subject: member.subject }, restarted);
    await callback(active, activeCode);
    const signed = await auth(active, 'google/finish', 'POST', {});
    status(signed, 200);
    check(signed.body.auth.access === 'MEMBER' && signed.body.auth.authenticationMethod === 'GOOGLE'
      && signed.body.auth.mfa.verified === false && signed.body.auth.loginMethods.password === false);
    phase = 'states:suspension-during-observed-exchange';
    const suspended = await fresh();
    const suspendCode = await begin(suspended, { subject: member.subject });
    const release = fixture.holdExchange();
    const pending = callback(suspended, suspendCode).then(() => true, () => false);
    await entered(release);
    await fixture.setStatus(member.subject, 'SUSPENDED');
    release();
    check(await pending);
    status(await auth(suspended, 'google/finish', 'POST', {}), 403, 'MEMBER_UNAVAILABLE');
    await noSession(suspended);
    for (const mode of ['WITHDRAWN', 'ADMIN', 'TEMPORARY']) {
      phase = 'states:blocked-' + mode;
      if (mode === 'WITHDRAWN') await fixture.setStatus(member.subject, 'WITHDRAWN');
      else {
        await fixture.setStatus(member.subject, 'ACTIVE');
        await fixture.setRole(member.subject, mode === 'ADMIN' ? 'SUPER_ADMIN' : 'MEMBER');
        if (mode === 'TEMPORARY') {
          await fixture.addCredential(member.subject);
          const publicWeb = await fresh();
          status(await auth(publicWeb, 'password-reset-requests', 'POST', { email: member.email }), 202);
          const list = await request(staff.web, '/api/admin/password-reset-requests/search', 'POST', { status: 'PENDING', limit: 50 });
          status(list, 200);
          const row = list.body.items.find(value => value.target.id === member.user.id);
          check(!!row);
          status(await request(staff.web, '/api/admin/password-reset-requests/' + row.id + '/approve', 'POST', {
            expectedVersion: row.version, identityConfirmed: true, reason: 'F12 합성 F11 제한 구성', operationId: randomUUID()
          }), 200);
          check((await fixture.inspectUser(member.user.id)).mustChangePassword);
        }
      }
      const web = await fresh();
      const code = await begin(web, { subject: member.subject });
      await callback(web, code);
      status(await auth(web, 'google/finish', 'POST', {}), 403,
        mode === 'WITHDRAWN' ? 'MEMBER_UNAVAILABLE' : 'OAUTH_LOGIN_METHOD_UNSUPPORTED');
      await noSession(web);
    }
    const final = await fixture.inspectUser(member.user.id);
    check(final.mustChangePassword && final.resetRequestPresent && final.factorState === 'NONE');
    observations.push({ group: 'states', realMembershipRejectResubmitApprove: true,
      observedExchangeThenStatusChange: true, googleAdminAndF11BypassDenied: true,
      legacyDualCredentialSyntheticPrecondition: true });
  });
} catch (failure) {
  process.exitCode = 1;
  if (lastHttp) observations.push({ name: 'last-http-safe-metadata', ...lastHttp });
  results.push({ stage: phase, result: 'FAIL', category: failure?.name === 'AssertionError' ? 'BOOLEAN_ASSERTION'
    : failure?.message === 'EXCHANGE_ENTRY_TIMEOUT' ? 'EXCHANGE_ENTRY_TIMEOUT' : 'FIXTURE_OR_HTTP', rawValues: 'hidden' });
} finally {
  if (fixture) {
    try { await fixture.close(); fixture = null; results.push({ result: 'CLEANUP_BASELINE_PASS' }); }
    catch { process.exitCode = 1; results.push({ result: 'CLEANUP_FAIL', rawValues: 'hidden' }); }
  }
  mkdirSync(new URL('../reports/F12/', import.meta.url), { recursive: true });
  const report = { feature: 'F12', scope: 'independent-protocol-test-postgres', attempt: Number(attempt), only: only ?? 'all',
    timestamp: new Date().toISOString(), retry: 0, results, observations, remoteGoogle: false, signedOidc: true, realTestDatabase: true };
  const serialized = JSON.stringify(report, null, 2) + '\n';
  check([...secrets].every(value => !serialized.includes(value)));
  writeFileSync(new URL(`../reports/F12/protocol-${only ?? 'all'}-${attempt}.json`, import.meta.url), serialized);
  console.log(serialized);
}
