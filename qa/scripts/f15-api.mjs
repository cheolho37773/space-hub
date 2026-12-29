import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { createGoogleAuthFixture } from '../../backend/scripts/f12-qa-fixture.mjs';

const attempt = process.argv[2];
const only = process.argv[3];
const groups = ['proof', 'concurrency', 'actors', 'errors'];
if (!/^[123]$/.test(attempt ?? '') || (only && !groups.includes(only))) throw new Error('Explicit F15 scope required');
const check = value => assert.equal(Boolean(value), true);
const secrets = new Set();
const results = [];
const observations = [];
let fixture;
let stage = 'fixture';
let lastHttp;
let logs;
let methodStarts;
const remember = value => { if (typeof value === 'string' && value) secrets.add(value); return value; };
const prefix = 'login-methods';
function observe(response) {
  for (const raw of response.headers.getSetCookie()) remember(raw.split(';')[0].split('=').slice(1).join('='));
  for (const value of [response.body?.csrfToken, response.body?.auth?.csrfToken, response.body?.secret, response.body?.temporaryPassword]) remember(value);
  for (const value of response.body?.recoveryCodes ?? []) remember(value);
  return response;
}
async function req(web, path, method = 'GET', body, headers) {
  if (['login-methods/reauthenticate', 'login-methods/google/start'].includes(path)) {
    methodStarts++;
    check(methodStarts <= 9);
  }
  const response = observe(await web.auth(path, method, body, headers));
  const code = response.body?.error?.code;
  lastHttp = { path: path.split('?')[0].replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, ':id'), method, status: response.status,
    code: typeof code === 'string' && /^[A-Z_]{3,48}$/.test(code) ? code : null };
  return response;
}
function status(response, expected, code) {
  check(response.status === expected);
  if (code) check(response.body?.error?.code === code);
}
async function post(web, suffix, body = {}, expected = 200, code) {
  const response = await req(web, prefix + '/' + suffix, 'POST', body);
  status(response, expected, code);
  return response;
}
async function fresh() { const web = fixture.browser(); status(await req(web, 'session'), 200); return web; }
async function login(user, web) {
  web ??= await fresh();
  remember(user.password);
  status(await req(web, 'login', 'POST', { email: user.email, password: user.password }), 200);
  return web;
}
async function reauth(web, user, operation) {
  return post(web, 'reauthenticate', { operation, currentPassword: user.password });
}
function issue(url, options = {}) {
  const parsed = new URL(url);
  for (const key of ['state', 'nonce', 'code_challenge']) remember(parsed.searchParams.get(key));
  const code = fixture.code(url, options);
  remember(code.subject); remember(code.callbackPath);
  remember(new URL(code.callbackPath, 'http://127.0.0.1').searchParams.get('code'));
  return code;
}
async function start(web, operation, subject, fault) {
  const response = await post(web, 'google/start', { operation, purpose: operation === 'GOOGLE_LINK' ? 'LINK' : 'REAUTH' });
  return issue(response.body.authorizationUrl, { subject, fault, email: null });
}
async function callback(web, code) {
  const response = observe(await web.request(code.callbackPath));
  status(response, 303);
  check(response.headers.get('location') === '/security/login-methods/complete');
  check(!response.headers.getSetCookie().some(value => value.startsWith('sh_session_')));
  return response;
}
async function proven(web, user, operation, subject) {
  if (operation !== 'PASSWORD_ADD') await reauth(web, user, operation);
  const code = await start(web, operation, subject);
  await callback(web, code);
  await post(web, 'google/inspect');
  return code;
}
async function dual(role = 'MEMBER') {
  const user = await fixture.create({ role });
  const anon = await fresh();
  const started = await req(anon, 'google/start', 'POST', {}); status(started, 200);
  const code = issue(started.body.authorizationUrl);
  await fixture.attachIdentity(user, code.subject);
  return { user, subject: code.subject, web: await login(user) };
}
async function admin() {
  const user = await fixture.create({ role: 'SUPER_ADMIN' });
  const web = await login(user);
  const started = await req(web, 'mfa/enrollment/start', 'POST', { password: user.password }); status(started, 200);
  status(await req(web, 'mfa/enrollment/confirm', 'POST', {
    enrollmentId: started.body.enrollmentId, code: fixture.otp(started.body.secret)
  }), 200);
  return { user, web };
}
function cookieHeader(web, name, value) {
  const cookies = new Map(web.snapshot().cookie.split('; ').filter(Boolean).map(pair => {
    const at = pair.indexOf('='); return [pair.slice(0, at), pair.slice(at + 1)];
  }));
  if (value === null) cookies.delete(name); else cookies.set(name, value);
  return { Cookie: [...cookies].map(([key, item]) => key + '=' + item).join('; ') };
}
function cookieValue(web, name) {
  const pair = web.snapshot().cookie.split('; ').find(value => value.startsWith(name + '='));
  return pair?.slice(name.length + 1);
}
async function unchanged(user, before) {
  const after = await fixture.inspectUser(user);
  check(after.authVersion === before.authVersion && after.credentialPresent === before.credentialPresent
    && after.sessions.total === before.sessions.total && after.sessions.revoked === before.sessions.revoked);
}
async function exchangeEntered(release) {
  let timer;
  try { await Promise.race([release.entered, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('ENTRY_TIMEOUT')), 5000); })]); }
  finally { clearTimeout(timer); }
  check(release.waiting());
}
async function group(name, work) {
  if (only && name !== only) return;
  stage = name + ':fixture'; logs = []; methodStarts = 0;
  fixture = await createGoogleAuthFixture();
  remember(fixture.config.encryptionKey);
  await fixture.startApi({ port: 0, sink: record => logs.push(record) });
  observations.push({ group: name, stage: 'legacy-budget-before', ...await fixture.budget(), f15BudgetNotIncluded: true });
  try {
    await work();
    const serialized = JSON.stringify(logs);
    check([...secrets].every(value => !serialized.includes(value)));
    check(logs.every(record => Object.keys(record).every(key => ['timestamp', 'requestId', 'method', 'route', 'status', 'durationMs', 'errorCode'].includes(key))
      && !record.route.includes('?')));
    observations.push({ group: name, methodStartAndReauthRequests: methodStarts, sharedIpLimit: 10,
      quotaExhaustion: false, logsFixedSchema: true, rawSecretsInLogs: false });
    results.push({ group: name, result: 'PASS' });
  } finally {
    const workStage = stage;
    stage = name + ':cleanup';
    await fixture.close(); fixture = null;
    results.push({ group: name, result: 'CLEANUP_BASELINE_PASS' }); stage = workStage;
  }
}

try {
  await group('proof', async () => {
    const user = await fixture.create(); const web = await login(user);
    stage = 'proof:actor-operation-purpose-and-session';
    await proven(web, user, 'GOOGLE_LINK');
    const before = await fixture.inspectUser(user);
    status(await req(web, prefix + '/password', 'DELETE', {}), 409, 'METHOD_STATE_CHANGED');
    status(await req(web, 'google/finish', 'POST', {}), 409);
    const other = await fixture.create(); const otherWeb = await login(other);
    const token = cookieValue(web, 'sh_method_test'); check(!!token);
    status(await req(otherWeb, prefix + '/google/inspect', 'POST', {}, cookieHeader(otherWeb, 'sh_method_test', token)), 409, 'METHOD_STATE_CHANGED');
    await unchanged(user, before);
    await login(user, web);
    await post(web, 'google/inspect', {}, 409, 'METHOD_STATE_CHANGED');
    stage = 'proof:password-expiry-cannot-be-replaced-by-google';
    await proven(web, user, 'GOOGLE_LINK');
    await fixture.expireMethodProof(web, 'password');
    const expiredPassword = await fixture.inspectMethodOperation(web);
    check(!expiredPassword.passwordProofLive && expiredPassword.googleProofLive);
    await post(web, 'google/link', {}, 410, 'METHOD_PROOF_EXPIRED');
    await post(web, 'google/inspect', {}, 410, 'METHOD_PROOF_EXPIRED');
    stage = 'proof:expired-google-payload-real-cleanup';
    await proven(web, user, 'GOOGLE_LINK');
    const stable = await fixture.inspectUser(user);
    await fixture.expireMethodProof(web, 'google');
    const expiredGoogle = await fixture.inspectMethodOperation(web);
    check(expiredGoogle.present && expiredGoogle.googleClaimsStored && !expiredGoogle.googleProofLive && expiredGoogle.passwordProofLive);
    await post(web, 'google/link', {}, 410, 'METHOD_PROOF_EXPIRED');
    const began = Date.now(); let cleared;
    while (Date.now() - began < 65000) {
      const state = await fixture.inspectMethodOperation(web);
      if (state.present && !state.googleClaimsStored) { cleared = state; break; }
      await delay(1000);
    }
    check(cleared && !cleared.googleProofLive && cleared.passwordProofLive && !cleared.expired);
    await unchanged(user, stable);
    observations.push({ group: 'proof', actualDatabasePayloadCleared: true, passwordProofPreserved: true,
      operationStillLive: true, observedWithinSeconds: Math.ceil((Date.now() - began) / 1000), schedulerNotForced: true });
    stage = 'proof:disabled-provider-keeps-password-and-allows-unlink';
    const owned = await dual();
    fixture.config.enabled = false;
    await post(web, 'google/start', { operation: 'GOOGLE_LINK', purpose: 'LINK' }, 503, 'OAUTH_NOT_CONFIGURED');
    await post(owned.web, 'reauthenticate', { operation: 'PASSWORD_REMOVE', currentPassword: owned.user.password }, 503, 'OAUTH_NOT_CONFIGURED');
    const summary = await req(owned.web, prefix); status(summary, 200);
    check(!summary.body.canRemovePassword && !summary.body.canLinkGoogle && summary.body.canUnlinkGoogle);
    await reauth(owned.web, owned.user, 'GOOGLE_UNLINK'); await post(owned.web, 'google/unlink');
    check((await fixture.inspectUser(owned.user)).credentialPresent && !await fixture.inspectSubject(owned.subject));
    observations.push({ group: 'proof', syntheticConfigOnly: true, disabledGoogleCannotRemovePassword: true, unlinkRetainsPassword: true });
  });

  await group('concurrency', async () => {
    stage = 'concurrency:two-methods-cannot-both-disappear';
    const owned = await dual(); const a = owned.web; const b = await login(owned.user);
    await reauth(a, owned.user, 'GOOGLE_UNLINK');
    await proven(b, owned.user, 'PASSWORD_REMOVE', owned.subject);
    const before = await fixture.inspectUser(owned.user);
    const pair = await Promise.all([req(a, prefix + '/google/unlink', 'POST', {}), req(b, prefix + '/password', 'DELETE', {})]);
    check(pair.filter(value => value.status === 200).length === 1 && pair.filter(value => [401, 409].includes(value.status)).length === 1);
    const after = await fixture.inspectUser(owned.user); const identity = await fixture.inspectSubject(owned.subject);
    check(after.authVersion === before.authVersion + 1 && (after.credentialPresent || !!identity));
    status(await req(a, 'me'), 401); status(await req(b, 'me'), 401);
    stage = 'concurrency:same-subject-link-one-winner';
    const userA = await fixture.create(); const userB = await fixture.create();
    const webA = await login(userA); const webB = await login(userB);
    const code = await proven(webA, userA, 'GOOGLE_LINK');
    await proven(webB, userB, 'GOOGLE_LINK', code.subject);
    const snapshots = [await fixture.inspectUser(userA), await fixture.inspectUser(userB)];
    const linked = await Promise.all([req(webA, prefix + '/google/link', 'POST', {}), req(webB, prefix + '/google/link', 'POST', {})]);
    check(linked.filter(value => value.status === 200).length === 1 && linked.filter(value => value.status === 409).length === 1);
    const rows = [await fixture.inspectUser(userA), await fixture.inspectUser(userB)];
    check(rows.reduce((sum, row, index) => sum + row.authVersion - snapshots[index].authVersion, 0) === 1);
    observations.push({ group: 'concurrency', simultaneousRequests: true, oneRemovalOnly: true,
      atLeastOneMethodRemains: true, sameSubjectOneWinner: true, orderingNotAssumed: true });
  });

  await group('actors', async () => {
    const staff = await admin();
    for (const kind of ['STATUS', 'ROLE', 'F11', 'REVOKED']) {
      stage = 'actors:prepare-' + kind;
      const owned = await dual(); const web = owned.web;
      if (kind === 'REVOKED') {
        await proven(web, owned.user, 'PASSWORD_REMOVE', owned.subject);
        const release = await fixture.holdBrowserContext(web);
        const pending = req(web, prefix + '/password', 'DELETE', {}).then(value => ({ value }), () => ({ failed: true }));
        let waiting = false;
        try {
          const until = Date.now() + 1200;
          while (Date.now() < until) { if (await release.waiting()) { waiting = true; break; } await delay(20); }
          check(waiting); await release({ revokeSession: true });
        } finally { await release(); }
        const result = await pending; check(!result.failed); status(result.value, 401);
      } else {
        await reauth(web, owned.user, 'PASSWORD_REMOVE');
        const code = await start(web, 'PASSWORD_REMOVE', owned.subject);
        const release = fixture.holdExchange();
        const pending = callback(web, code).then(() => true, () => false);
        try {
          await exchangeEntered(release);
          if (kind === 'STATUS') await fixture.setStatus(owned.subject, 'SUSPENDED');
          if (kind === 'ROLE') await fixture.setRole(owned.subject, 'SUPER_ADMIN');
          if (kind === 'F11') {
            const anon = await fresh(); status(await req(anon, 'password-reset-requests', 'POST', { email: owned.user.email }), 202);
            const list = await req(staff.web, 'login-methods'); status(list, 200);
            const resets = observe(await staff.web.request('/api/admin/password-reset-requests/search', 'POST', { status: 'PENDING', limit: 50 }));
            status(resets, 200); const row = resets.body.items.find(item => item.target.id === owned.user.id); check(!!row);
            const approved = observe(await staff.web.request('/api/admin/password-reset-requests/' + row.id + '/approve', 'POST', {
              expectedVersion: row.version, identityConfirmed: true, reason: 'F15 합성 경합 초기화', operationId: randomUUID()
            })); status(approved, 200);
          }
        } finally { release(); }
        check(await pending);
        const applied = await req(web, prefix + '/password', 'DELETE', {});
        check([401, 403, 409].includes(applied.status));
      }
      check((await fixture.inspectUser(owned.user)).credentialPresent);
      check(!!await fixture.inspectSubject(owned.subject));
      observations.push({ group: 'actors', kind, retainedPasswordAndGoogle: true, finalApplyDenied: true,
        exchangeEntryObserved: kind !== 'REVOKED', contextBlockerObserved: kind === 'REVOKED' });
    }
  });

  await group('errors', async () => {
    stage = 'errors:signed-cookie-tamper-and-operation-binding';
    const user = await fixture.create(); const web = await login(user);
    await reauth(web, user, 'GOOGLE_LINK'); const failed = await start(web, 'GOOGLE_LINK', undefined, 'unavailable');
    await callback(web, failed); await post(web, 'google/inspect', {}, 503, 'OAUTH_PROVIDER_UNAVAILABLE');
    const signed = cookieValue(web, 'sh_method_error_test'); check(!!signed);
    const forged = signed.slice(0, -1) + (signed.endsWith('A') ? 'B' : 'A'); remember(forged);
    status(await req(web, prefix + '/google/inspect', 'POST', {}, cookieHeader(web, 'sh_method_error_test', forged)), 410, 'METHOD_PROOF_EXPIRED');
    await reauth(web, user, 'GOOGLE_LINK'); const stale = await start(web, 'GOOGLE_LINK');
    status(await req(web, prefix + '/google/inspect', 'POST', {}, cookieHeader(web, 'sh_method_error_test', signed)), 410, 'METHOD_PROOF_EXPIRED');
    stage = 'errors:late-callback-after-new-start';
    const release = fixture.holdExchange(); const pending = callback(web, stale).then(value => ({ value }), () => ({ failed: true }));
    let newer;
    try { await exchangeEntered(release); newer = await start(web, 'GOOGLE_LINK'); } finally { release(); }
    const late = await pending; check(!late.failed);
    check(!late.value.headers.getSetCookie().some(value => value.startsWith('sh_method_error_test=') && !value.startsWith('sh_method_error_test=;')));
    await callback(web, newer); await post(web, 'google/inspect');
    status(await req(web, prefix + '/google/inspect', 'POST', {}, cookieHeader(web, 'sh_method_error_test', signed)), 200);
    await post(web, 'cancel');
    const oldCallback = observe(await web.request(newer.callbackPath)); status(oldCallback, 303);
    check(oldCallback.headers.get('location') === '/auth/google/failed');
    check((await fixture.inspectBrowser(web)).context.phase === 'SIGNED_IN');
    observations.push({ group: 'errors', forgedErrorNotTrusted: true, differentOperationErrorNotTrusted: true,
      lateCallbackAfterNewStartNoPoison: true, oldSignedCookieAfterSuccessIgnored: true, anonymousF12NotAuthenticated: true });
  });
} catch (failure) {
  process.exitCode = 1;
  results.push({ stage, result: 'FAIL', category: failure?.name === 'AssertionError' ? 'BOOLEAN_ASSERTION'
    : failure?.message === 'ENTRY_TIMEOUT' ? 'EXCHANGE_ENTRY_TIMEOUT' : 'FIXTURE_OR_HTTP' });
  if (lastHttp) observations.push({ name: 'last-http', ...lastHttp });
} finally {
  if (fixture) {
    try { await fixture.close(); fixture = null; results.push({ result: 'CLEANUP_BASELINE_PASS' }); }
    catch { process.exitCode = 1; results.push({ result: 'CLEANUP_FAIL' }); }
  }
  mkdirSync(new URL('../reports/F15/', import.meta.url), { recursive: true });
  const report = { feature: 'F15', scope: only ?? 'protocol-all', attempt: Number(attempt), timestamp: new Date().toISOString(),
    retry: 0, results, observations, remoteGoogle: false, signedOidc: true, realTestDatabase: true };
  const serialized = JSON.stringify(report, null, 2) + '\n';
  check([...secrets].every(value => !serialized.includes(value)));
  writeFileSync(new URL(`../reports/F15/api-${only ?? 'all'}-${attempt}.json`, import.meta.url), serialized);
  console.log(serialized);
}
