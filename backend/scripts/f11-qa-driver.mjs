import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { createPasswordResetFixture, createPasswordResetBrowser } from './f11-qa-fixture.mjs';

let fixture;
let step = 'arguments';

async function login(web, user, password = user.password) {
  assert.equal((await web.auth('session')).status, 200);
  const result = await web.auth('login', 'POST', { email: user.email, password });
  assert.equal(result.status, 200);
  return result.body;
}

try {
  const args = process.argv.slice(2).filter(value => value !== '--');
  if (args.length !== 2 || args[0] !== 'smoke' || args[1] !== 'test') throw new Error();
  fixture = await createPasswordResetFixture();
  step = 'owned-operator-member-and-identity-baseline';
  const admin = await fixture.create({ role: 'SUPER_ADMIN', name: 'F11 synthetic operator' });
  const member = await fixture.create({ name: 'F11 synthetic member' });
  const excluded = await fixture.create({ status: 'SUSPENDED', name: 'F11 excluded synthetic member' });
  const staff = createPasswordResetBrowser();
  const browser = createPasswordResetBrowser();
  const requester = createPasswordResetBrowser();
  await login(staff, admin);
  const started = await staff.auth('mfa/enrollment/start', 'POST', { password: admin.password });
  assert.equal(started.status, 200);
  assert.equal((await staff.auth('mfa/enrollment/confirm', 'POST', {
    enrollmentId: started.body.enrollmentId, code: fixture.otp(started.body.secret)
  })).status, 200);
  await login(browser, member);
  const original = await fixture.inspect(member);
  await requester.auth('session');

  step = 'same-public-response-and-common-normal-response-floor';
  const elapsed = [];
  for (const email of [`f11.unknown.${randomUUID()}@space-hub.invalid`, member.email, member.email, excluded.email]) {
    const before = performance.now();
    const accepted = await requester.auth('password-reset-requests', 'POST', { email });
    elapsed.push(performance.now() - before);
    assert.equal(accepted.status, 202);
    assert.deepEqual(accepted.body, { accepted: true });
  }
  assert.ok(elapsed.every(value => value >= 140));
  const pending = await fixture.inspect(member);
  assert.equal(pending.resetRequests.length, 1);
  assert.equal((await fixture.inspect(excluded)).resetRequests.length, 0);
  const id = pending.resetRequests[0].id;

  step = 'approve-private-response-hash-only-and-global-session-revocation';
  const listed = await staff.request('/api/admin/password-reset-requests/search', 'POST', { status: 'PENDING' });
  assert.equal(listed.status, 200);
  assert.ok(listed.body.items.some(value => value.id === id));
  const issued = await staff.request('/api/admin/password-reset-requests/' + id + '/approve', 'POST', {
    expectedVersion: 1, reason: 'Synthetic identity confirmed outside this test application',
    identityConfirmed: true, operationId: randomUUID()
  });
  assert.equal(issued.status, 200);
  assert.equal(issued.headers.get('cache-control'), 'no-store, no-cache');
  const temporary = issued.body.temporaryPassword;
  assert.equal(typeof temporary === 'string' && /^[A-Za-z0-9_-]{32}$/.test(temporary), true);
  assert.equal(await fixture.credentialMatches(member, temporary), true);
  const afterIssue = await fixture.inspect(member);
  assert.equal(afterIssue.authVersion, original.authVersion + 1);
  assert.equal(afterIssue.statusVersion, original.statusVersion);
  assert.equal(afterIssue.status, original.status);
  assert.equal(afterIssue.role, original.role);
  assert.equal(afterIssue.mfaDigest, original.mfaDigest);
  assert.equal(afterIssue.activeSessions, 0);
  const detail = await staff.request('/api/admin/password-reset-requests/' + id);
  assert.equal(detail.status, 200);
  assert.equal(JSON.stringify(detail.body).includes(temporary), false);
  assert.equal(Object.hasOwn(detail.body, 'temporaryPassword'), false);
  assert.equal((await browser.auth('me')).status, 401);

  step = 'temporary-limited-login-and-current-password-error-without-session-loss';
  const restricted = await login(browser, member, temporary);
  assert.equal(restricted.access, 'PASSWORD_CHANGE_ONLY');
  assert.equal(restricted.passwordChangeRequired, true);
  assert.equal(restricted.passwordChangeExpiresAt, afterIssue.temporaryExpiresAt);
  assert.equal(restricted.session.absoluteExpiresAt, afterIssue.temporaryExpiresAt);
  assert.equal(restricted.mfa.verified, false);
  assert.equal(restricted.mfa.freshUntil, null);
  assert.equal((await browser.request('/api/membership/application')).body.error.code, 'PASSWORD_CHANGE_REQUIRED');
  assert.equal((await browser.auth('mfa/status')).body.error.code, 'PASSWORD_CHANGE_REQUIRED');
  const permanent = 'Synthetic F11 chosen password ' + randomBytes(16).toString('base64url');
  const wrong = await browser.auth('password/change', 'POST', {
    currentPassword: 'Wrong synthetic temporary value', newPassword: permanent, newPasswordConfirmation: permanent
  });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.body.error.code, 'INVALID_CREDENTIALS');
  assert.equal((await browser.auth('session')).body.access, 'PASSWORD_CHANGE_ONLY');

  step = 'first-change-clears-temporary-state-and-forces-new-login';
  const changed = await browser.auth('password/change', 'POST', {
    currentPassword: temporary, newPassword: permanent, newPasswordConfirmation: permanent
  });
  assert.equal(changed.status, 200);
  assert.deepEqual(changed.body, { changed: true, nextAction: 'LOGIN' });
  assert.ok(changed.headers.getSetCookie().some(value => value.startsWith('sh_session_test=;')));
  const afterChange = await fixture.inspect(member);
  assert.equal(afterChange.mustChangePassword, false);
  assert.equal(afterChange.temporaryExpiresAt, null);
  assert.equal(afterChange.resetRequestId, null);
  assert.equal(afterChange.activeSessions, 0);
  assert.equal(afterChange.authVersion, afterIssue.authVersion + 1);
  assert.equal(afterChange.resetRequests[0].status, 'COMPLETED');
  assert.equal(afterChange.mfaDigest, original.mfaDigest);
  assert.equal(await fixture.credentialMatches(member, temporary), false);
  assert.equal(await fixture.credentialMatches(member, permanent), true);
  const normal = await login(browser, member, permanent);
  assert.equal(normal.access, 'MEMBER');
  assert.equal(normal.passwordChangeRequired, false);
  assert.equal(normal.passwordChangeExpiresAt, null);

  step = 'normal-self-change-with-three-fields-preserves-member-and-mfa';
  const next = '  Synthetic F11 direct password 🙂 ' + randomBytes(12).toString('base64url') + '  ';
  assert.equal((await browser.auth('password/change', 'POST', {
    currentPassword: permanent, newPassword: next, newPasswordConfirmation: next
  })).status, 200);
  assert.equal((await login(browser, member, next)).user.status, 'ACTIVE');
  const final = await fixture.inspect(member);
  assert.equal(final.status, original.status);
  assert.equal(final.role, original.role);
  assert.equal(final.statusVersion, original.statusVersion);
  assert.equal(final.mfaDigest, original.mfaDigest);
  assert.equal(final.resetEvents.filter(value => value.action === 'PASSWORD_CHANGED').length, 2);
  const budget = await fixture.budget();
  await fixture.close();
  fixture = undefined;
  console.log(JSON.stringify({
    event: 'F11_HTTP_VERIFIED', timestamp: new Date().toISOString(), target: 'test',
    normalPublicSame202AndMinimumResponseFloor: true,
    duplicateAndExcludedDoNotCreateRequests: true,
    commitOnlySecretResponseAndHashMatchWithoutGetExposure: true,
    singleAuthEpochAndOldSessionRevocation: true,
    restrictedLoginDeadlineAndDefaultCapabilityDeny: true,
    invalidCurrentPasswordDistinctFromSessionAndCookiePreserved: true,
    firstChangeCompletesRequestClearsMetadataAndRequiresLogin: true,
    normalSelfChangePreservesStatusRoleMfa: true,
    ownFixturesCleanedAndExistingBaselinePreserved: true,
    budget, values: 'hidden'
  }));
} catch (error) {
  console.log(JSON.stringify({
    event: 'F11_HTTP_FAILED', step,
    reason: error?.name === 'AssertionError' ? 'ASSERTION' : 'FIXTURE_OR_REQUEST',
    ...(typeof error?.actual === 'number' ? { actualStatus: error.actual } : {}),
    values: 'hidden'
  }));
  process.exitCode = 1;
} finally {
  if (fixture) await fixture.close().catch(() => {
    console.error('F11 own synthetic cleanup failed; values hidden');
    process.exitCode = 1;
  });
}
