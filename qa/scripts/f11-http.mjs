import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { createF11Client } from './lib/f11-client.mjs';

// Final owner fixture/DTO adapter, isolated real test service only.
const attempt = process.argv[2];
if (!/^[123]$/.test(attempt ?? '')) throw new Error('Explicit F11 attempt required');
const prefix = '/api/admin/password-reset-requests';
const results = [];
const privateValues = [];
const observations = [];
const testClient = () => createF11Client(value => privateValues.push(value));
let fixture;
let step = 'owner-fixture-adapter';
const check = value => assert.equal(Boolean(value), true);
function status(response, expected, code) {
  check(response.status === expected);
  check(/no-store/.test(response.headers.get('cache-control') ?? ''));
  if (code) check(response.body?.error?.code === code);
}
function secretAbsent(value) {
  return !/temporaryPassword|passwordHash|csrfToken|encryptionKey|ciphertext/.test(JSON.stringify(value));
}
async function scenario(name, work) {
  step = name;
  await work();
  results.push({ name, result: 'PASS' });
}
async function login(user, password = user.password) {
  privateValues.push(password);
  const web = testClient();
  status(await web.auth('session'), 200);
  const response = await web.auth('login', 'POST', { email: user.email, password });
  status(response, 200);
  return { web, state: response.body };
}
async function operator() {
  const user = await fixture.create({ role: 'SUPER_ADMIN' });
  const { web } = await login(user);
  const enrollment = await web.auth('mfa/enrollment/start', 'POST', { password: user.password });
  status(enrollment, 200);
  status(await web.auth('mfa/enrollment/confirm', 'POST', {
    enrollmentId: enrollment.body.enrollmentId, code: fixture.otp(enrollment.body.secret)
  }), 200);
  return { user, web };
}
async function publicRequest(user) {
  const web = testClient();
  status(await web.auth('session'), 200);
  const response = await web.auth('password-reset-requests', 'POST', { email: user.email });
  status(response, 202);
  check(JSON.stringify(response.body) === JSON.stringify({ accepted: true }));
}
async function requestFor(staff, user) {
  const response = await staff.web.request(prefix + '/search', 'POST', { status: 'PENDING', limit: 50 });
  status(response, 200);
  const request = response.body.items.find(item => item.target.id === user.id);
  check(!!request && secretAbsent(response.body));
  return request;
}
const decide = (staff, request, action, operationId = randomUUID()) => staff.web.request(
  prefix + '/' + request.id + '/' + action, 'POST', {
    expectedVersion: request.version, reason: 'F11 합성 독립 검증 사유', operationId,
    ...(action === 'reject' ? {} : { identityConfirmed: true })
  }
);

try {
  const owner = await import('../../backend/scripts/f11-qa-fixture.mjs');
  fixture = await owner.createPasswordResetFixture();
  const beforeBudget = await fixture.budget();
  check(beforeBudget.requestIpRemaining >= 9 && beforeBudget.actionIpRemaining >= 15 && beforeBudget.changeIpRemaining >= 8);
  observations.push({ name: 'shared-ip-budget-before', ...beforeBudget, quotaExhaustionScenario: false });
  const staff = await operator();
  const user = await fixture.create();
  const original = await login(user);
  await scenario('self-processing-and-mfa-boundaries', async () => {
    await publicRequest(user);
    await publicRequest(staff.user);
    const own = await requestFor(staff, staff.user);
    for (const action of ['approve', 'reject', 'reissue']) {
      status(await decide(staff, own, action), 409, 'SELF_RESET_FORBIDDEN');
    }
    status(await original.web.request(prefix + '/search', 'POST', { status: 'PENDING' }), 403);
    const noMfa = await login(await fixture.create({ role: 'SUPER_ADMIN' }));
    status(await noMfa.web.request(prefix + '/search', 'POST', { status: 'PENDING' }), 403, 'MFA_REQUIRED');
    const stale = await operator();
    await fixture.ageFresh(stale.user, 301);
    status(await decide(stale, await requestFor(staff, user), 'approve'), 403, 'MFA_FRESH_REQUIRED');
  });

  await scenario('response-discard-operation-replay-and-explicit-reissue', async () => {
    let request = await requestFor(staff, user);
    const operation = randomUUID();
    const issued = await decide(staff, request, 'approve', operation);
    status(issued, 200);
    check(/^[A-Za-z0-9_-]{32}$/.test(issued.body.temporaryPassword));
    // Deliberately discard the successful response secret; this is not packet-loss injection.
    delete issued.body.temporaryPassword;
    request = issued.body.request;
    const before = await fixture.inspect(user);
    const replay = await decide(staff, { ...request, version: request.version - 1 }, 'approve', operation);
    status(replay, 409, 'RESET_ALREADY_PROCESSED');
    check(secretAbsent(replay.body));
    const crossActionReplay = await decide(staff, request, 'reissue', operation);
    status(crossActionReplay, 409, 'RESET_ALREADY_PROCESSED');
    check(secretAbsent(crossActionReplay.body));
    const after = await fixture.inspect(user);
    check(before.credentialDigest === after.credentialDigest && before.authVersion === after.authVersion
      && before.resetEvents.length === after.resetEvents.length);
    const detail = await staff.web.request(prefix + '/' + request.id);
    const history = await staff.web.request(prefix + '/' + request.id + '/history');
    status(detail, 200);
    status(history, 200);
    check(secretAbsent(detail.body) && secretAbsent(history.body));
    const replaced = await decide(staff, detail.body.request, 'reissue');
    status(replaced, 200);
    check(/^[A-Za-z0-9_-]{32}$/.test(replaced.body.temporaryPassword));
    const afterReissue = await fixture.inspect(user);
    check(afterReissue.credentialDigest !== before.credentialDigest && afterReissue.authVersion === before.authVersion + 1
      && afterReissue.mfaDigest === before.mfaDigest && afterReissue.status === before.status && afterReissue.role === before.role);
    check(await fixture.credentialMatches(user, replaced.body.temporaryPassword));
    status(await original.web.auth('me'), 401);
    const expiring = await login(user, replaced.body.temporaryPassword);
    await fixture.expireTemporary(user);
    status(await expiring.web.auth('me'), 401);
    const expired = testClient();
    status(await expired.auth('session'), 200);
    status(await expired.auth('login', 'POST', { email: user.email, password: replaced.body.temporaryPassword }), 401, 'INVALID_CREDENTIALS');
  });

  await scenario('temporary-capability-reissue-and-concurrent-first-change', async () => {
    const target = await fixture.create({ role: 'SUPER_ADMIN' });
    // Register a real synthetic factor once; keep its identity through reset/change.
    const normal = await login(target);
    const enrollment = await normal.web.auth('mfa/enrollment/start', 'POST', { password: target.password });
    status(enrollment, 200);
    status(await normal.web.auth('mfa/enrollment/confirm', 'POST', {
      enrollmentId: enrollment.body.enrollmentId, code: fixture.otp(enrollment.body.secret)
    }), 200);
    const mfaBefore = (await fixture.inspect(target)).mfaDigest;
    await publicRequest(target);
    const issued = await decide(staff, await requestFor(staff, target), 'approve');
    status(issued, 200);
    status(await normal.web.auth('me'), 401);
    let temporary = issued.body.temporaryPassword;
    const first = await login(target, temporary);
    check(first.state.access === 'PASSWORD_CHANGE_ONLY' && first.state.passwordChangeRequired === true
      && first.state.mfa.verified === false && first.state.mfa.freshUntil === null);
    const reissued = await decide(staff, issued.body.request, 'reissue');
    status(reissued, 200);
    check(reissued.body.temporaryPassword !== temporary);
    status(await first.web.auth('me'), 401);
    const stale = testClient();
    status(await stale.auth('session'), 200);
    status(await stale.auth('login', 'POST', { email: target.email, password: temporary }), 401, 'INVALID_CREDENTIALS');
    temporary = reissued.body.temporaryPassword;
    const limited = await login(target, temporary);
    const second = await login(target, temporary);
    check(limited.state.session.absoluteExpiresAt === second.state.session.absoluteExpiresAt);
    const logoutOnly = await login(target, temporary);
    status(await logoutOnly.web.auth('logout', 'POST'), 204);
    status(await logoutOnly.web.auth('me'), 401, 'SESSION_REQUIRED');
    const blocked = [
      ['/api/membership/application'], ['/api/membership/application/history'],
      ['/api/membership/application/resubmit', 'POST', { applicationId: randomUUID(), expectedVersion: 1, name: '합성' }],
      ['/api/admin/membership-applications'], ['/api/admin/members/search', 'POST', {}],
      [prefix + '/search', 'POST', { status: 'PENDING' }],
      [prefix + '/' + reissued.body.request.id],
      [prefix + '/' + reissued.body.request.id + '/history'],
      ...['approve', 'reject', 'reissue'].map(action => [prefix + '/' + reissued.body.request.id + '/' + action, 'POST', {
        expectedVersion: reissued.body.request.version, reason: '합성 capability 경계 사유', operationId: randomUUID(),
        ...(action === 'reject' ? {} : { identityConfirmed: true })
      }]),
      ['/api/auth/mfa/status'], ['/api/auth/mfa/security'],
      ['/api/auth/mfa/enrollment/start', 'POST', { password: temporary }],
      ['/api/auth/mfa/enrollment/confirm', 'POST', { enrollmentId: randomUUID(), code: '000000' }],
      ['/api/auth/mfa/enrollment/cancel', 'POST', { enrollmentId: randomUUID() }],
      ['/api/auth/mfa/verify', 'POST', { code: '000000' }],
      ['/api/auth/mfa/reauth', 'POST', { password: temporary, code: '000000' }],
      ['/api/auth/mfa/recover', 'POST', { password: temporary, recoveryCode: Array(8).fill('ABCDE').join('-') }],
      ['/api/auth/mfa/recover-offline', 'POST', { password: temporary, grant: 'A'.repeat(43) }],
      ['/api/auth/mfa/recovery-codes/rotate', 'POST', {}]
    ];
    for (const [path, method = 'GET', body] of blocked) {
      status(await limited.web.request(path, method, body), 403, 'PASSWORD_CHANGE_REQUIRED');
    }
    check((await fixture.inspect(target)).mfaDigest === mfaBefore);
    const next = 'F11 new ' + randomBytes(24).toString('base64url');
    privateValues.push(next);
    const change = (web, currentPassword, newPassword = next, newPasswordConfirmation = next, extra = {}) => web.auth('password/change', 'POST', {
      currentPassword, newPassword, newPasswordConfirmation, ...extra
    });
    status(await change(limited.web, temporary, next, next + 'x'), 400, 'PASSWORD_CONFIRMATION_MISMATCH');
    status(await change(limited.web, temporary, next, next, { userId: staff.user.id }), 400, 'VALIDATION_FAILED');
    const race = await Promise.all([change(limited.web, temporary), change(second.web, temporary)]);
    check(race.filter(value => value.status === 200).length === 1
      && race.filter(value => [401, 409].includes(value.status)).length === 1);
    status(await limited.web.auth('me'), 401);
    status(await second.web.auth('me'), 401);
    const fresh = await login(target, next);
    check(fresh.state.access === 'MEMBER' && fresh.state.passwordChangeRequired === false
      && fresh.state.mfa.required === true && fresh.state.mfa.verified === false && fresh.state.mfa.factorState === 'ACTIVE');
    const completed = await fixture.inspect(target);
    check(completed.mfaDigest === mfaBefore && completed.mustChangePassword === false
      && completed.resetEvents.filter(value => value.action === 'COMPLETED').length === 1
      && completed.resetEvents.filter(value => value.action === 'PASSWORD_CHANGED').length === 1);
    status(await change(fresh.web, next, next + ' different', next + ' different'), 403, 'MFA_REQUIRED');
    status(await decide(staff, reissued.body.request, 'reissue'), 409);
  });

  await scenario('explicit-rejection-preserves-normal-credential-and-session', async () => {
    const target = await fixture.create();
    const normal = await login(target);
    await publicRequest(target);
    const before = await fixture.inspect(target);
    const rejected = await decide(staff, await requestFor(staff, target), 'reject');
    status(rejected, 200);
    check(rejected.body.request.status === 'REJECTED' && secretAbsent(rejected.body));
    const after = await fixture.inspect(target);
    check(after.credentialDigest === before.credentialDigest && after.authVersion === before.authVersion
      && after.mfaDigest === before.mfaDigest && after.mustChangePassword === false
      && after.resetEvents.filter(value => value.action === 'REJECTED').length === 1);
    status(await normal.web.auth('me'), 200);
  });

  const other = await operator();
  await scenario('concurrent-approvals-commit-one-credential-and-one-audit', async () => {
    const target = await fixture.create();
    await publicRequest(target);
    const request = await requestFor(staff, target);
    const before = await fixture.inspect(target);
    const responses = await Promise.all([decide(staff, request, 'approve'), decide(other, request, 'approve')]);
    check(responses.filter(value => value.status === 200).length === 1
      && responses.filter(value => value.status === 409).length === 1);
    const issued = responses.find(value => value.status === 200);
    const conflict = responses.find(value => value.status === 409);
    status(issued, 200);
    status(conflict, 409);
    check(secretAbsent(conflict.body) && await fixture.credentialMatches(target, issued.body.temporaryPassword));
    const after = await fixture.inspect(target);
    check(after.authVersion === before.authVersion + 1 && after.mustChangePassword
      && after.resetEvents.filter(value => value.action === 'APPROVED').length === 1);
  });

  await scenario('none-and-recovery-factor-states-survive-reset-and-first-change', async () => {
    for (const mode of ['NONE', 'RECOVERY_REQUIRED']) {
      const target = await fixture.create({ role: 'SUPER_ADMIN' });
      if (mode === 'RECOVERY_REQUIRED') {
        const original = await login(target);
        const enrollment = await original.web.auth('mfa/enrollment/start', 'POST', { password: target.password });
        status(enrollment, 200);
        const confirmed = await original.web.auth('mfa/enrollment/confirm', 'POST', {
          enrollmentId: enrollment.body.enrollmentId, code: fixture.otp(enrollment.body.secret)
        });
        status(confirmed, 200);
        const recovered = await original.web.auth('mfa/recover', 'POST', {
          password: target.password, recoveryCode: confirmed.body.recoveryCodes[0]
        });
        status(recovered, 200);
        check(recovered.body.auth.assurance === 'RECOVERY_ONLY');
        const next = 'F11 recovery denial ' + randomBytes(24).toString('base64url');
        privateValues.push(next);
        status(await original.web.auth('password/change', 'POST', {
          currentPassword: target.password, newPassword: next, newPasswordConfirmation: next
        }), 403, 'MFA_RECOVERY_RESTRICTED');
      }
      const before = await fixture.inspect(target);
      await publicRequest(target);
      const issued = await decide(other, await requestFor(other, target), 'approve');
      status(issued, 200);
      const limited = await login(target, issued.body.temporaryPassword);
      check(limited.state.access === 'PASSWORD_CHANGE_ONLY' && limited.state.assurance === 'PASSWORD_ONLY'
        && limited.state.mfa.factorState === mode && limited.state.mfa.verified === false);
      const next = 'F11 factor state ' + randomBytes(24).toString('base64url');
      privateValues.push(next);
      status(await limited.web.auth('password/change', 'POST', {
        currentPassword: issued.body.temporaryPassword, newPassword: next, newPasswordConfirmation: next
      }), 200);
      const fresh = await login(target, next);
      check(fresh.state.mfa.factorState === mode && fresh.state.mfa.required && !fresh.state.mfa.verified
        && fresh.state.assurance === 'PASSWORD_ONLY' && fresh.state.access === 'MEMBER');
      status(await fresh.web.request(prefix + '/search', 'POST', { status: 'PENDING' }), 403, 'MFA_REQUIRED');
      const mfa = await fresh.web.auth('mfa/status');
      status(mfa, 200);
      check(mfa.body.factorState === mode && mfa.body.enrollmentRequired === true);
      const after = await fixture.inspect(target);
      check(after.mfaDigest === before.mfaDigest && after.status === before.status && after.role === before.role);
      observations.push({ name: 'post-change-mfa-state', factorState: mode, newProofRequired: true, preserved: true });
    }
  });

  await scenario('scope-lock-wait-rechecks-current-actor', async () => {
    const actor = await operator();
    const target = await fixture.create();
    await publicRequest(target);
    const request = await requestFor(actor, target);
    const release = await fixture.holdAdministration();
    const pending = decide(actor, request, 'approve').then(response => ({ response }), failure => ({ failure }));
    let waiting = false;
    try {
      for (let index = 0; index < 100; index++) {
        if (await release.waiting()) { waiting = true; break; }
        await delay(50);
      }
    } finally { await release({ user: actor.user, role: 'MEMBER' }); }
    check(waiting);
    const completed = await pending;
    if (completed.failure) throw new Error('Scope request failed');
    const response = completed.response;
    check([401, 403].includes(response.status));
    const state = await fixture.inspect(target);
    check(state.mustChangePassword === false && state.resetEvents.filter(value => value.action === 'APPROVED').length === 0);
    observations.push({ name: 'owned-advisory-wait-observed', waiting: true, latestActorDenied: true });
  });
  observations.push({ name: 'shared-ip-budget-after', ...await fixture.budget() });
} catch (error) {
  process.exitCode = 1;
  results.push({ name: step, result: 'FAIL', category: error?.name === 'AssertionError' ? 'ASSERTION' : 'FIXTURE_OR_ENVIRONMENT', values: 'hidden' });
} finally {
  if (fixture) {
    try { await fixture.close(); results.push({ name: 'owned-cleanup-baseline-preserved', result: 'PASS' }); }
    catch { process.exitCode = 1; results.push({ name: 'owned-cleanup', result: 'FAIL', values: 'hidden' }); }
  }
  mkdirSync(new URL('../reports/F11/', import.meta.url), { recursive: true });
  const report = { feature: 'F11', scope: 'independent-real-http-test-db', attempt: Number(attempt), retry: 0,
    timestamp: new Date().toISOString(), results, observations, syntheticOwnedOnly: true, secretsPersisted: false };
  const serialized = JSON.stringify(report, null, 2) + '\n';
  check(privateValues.every(value => !serialized.includes(value)));
  writeFileSync(new URL(`../reports/F11/http-${attempt}.json`, import.meta.url), serialized);
  console.log(serialized);
}
