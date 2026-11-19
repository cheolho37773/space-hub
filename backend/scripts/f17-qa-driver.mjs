import assert from 'node:assert/strict';
import { createMfaFixture, createMfaBrowser } from './f17-qa-fixture.mjs';
const args = process.argv.slice(2).filter(arg => arg !== '--');
let fixture, step = 'arguments';
async function login(browser, user) {
  step = 'login-bootstrap';
  assert.equal((await browser.request('session')).status, 200);
  step = 'password-login';
  const result = await browser.request('login', 'POST', { email: user.email, password: user.password });
  assert.equal(result.status, 200);
  assert.equal(result.body.assurance, 'PASSWORD_ONLY');
  return result.body;
}
async function enroll(browser, user) {
  step = 'enrollment-start';
  const start = await browser.request('mfa/enrollment/start', 'POST', { password: user.password });
  assert.equal(start.status, 200);
  step = 'enrollment-confirm';
  const confirm = await browser.request(
    'mfa/enrollment/confirm',
    'POST',
    { enrollmentId: start.body.enrollmentId, code: fixture.otp(start.body.secret) }
  );
  assert.equal(confirm.status, 200);
  assert.equal(confirm.body.auth.assurance, 'PASSWORD_TOTP');
  assert.equal(confirm.body.recoveryCodes.length, 10);
  return { seed: start.body.secret, ...confirm.body };
}
try {
  if (args.length !== 2 || args[1] !== 'test' || !['smoke', 'reauth', 'budget'].includes(args[0])) throw new Error();
  fixture = await createMfaFixture();
  let result = {};
  if (args[0] === 'smoke') {
    step = 'initial';
    const user = await fixture.create(), web = createMfaBrowser(), passwordState = await login(web, user);
    assert.equal((await web.request('mfa/security')).status, 403);
    const enrolled = await enroll(web, user);
    assert.equal(enrolled.auth.session.absoluteExpiresAt, passwordState.session.absoluteExpiresAt);
    assert.equal((await web.request('mfa/security')).status, 200);
    const stored = await fixture.inspect(user);
    assert.equal(stored.hashOnly, true);
    assert.equal(stored.unusedCurrentCodes, 10);
    assert.equal(stored.encryptedSeedStored, true);
    step = 'codes-generation';
    const codes = await web.request('mfa/recovery-codes/rotate', 'POST');
    assert.equal(codes.status, 200);
    assert.equal(codes.body.recoveryCodes.length, 10);
    assert.equal((await web.request('mfa/security')).status, 200);
    step = 'replacement-cancel';
    const cancelled = await web.request('mfa/enrollment/start', 'POST', { password: user.password });
    assert.equal(cancelled.status, 200);
    assert.equal((await web.request('mfa/enrollment/cancel', 'POST', { enrollmentId: cancelled.body.enrollmentId })).status, 204);
    assert.equal((await web.request('mfa/security')).status, 200);
    step = 'recovery';
    const recovered = await web.request('mfa/recover', 'POST', { password: user.password, recoveryCode: codes.body.recoveryCodes[0] });
    assert.equal(recovered.status, 200);
    assert.equal(recovered.body.auth.assurance, 'RECOVERY_ONLY');
    assert.equal((await web.request('mfa/security')).status, 403);
    const recoveredEnrollment = await enroll(web, user);
    assert.equal(recoveredEnrollment.recoveryCodes.length, 10);
    step = 'new-login-mfa';
    assert.equal((await web.request('logout', 'POST')).status, 204);
    const newPassword = await login(web, user);
    assert.equal(newPassword.mfa.verified, false);
    const verified = await web.request('mfa/verify', 'POST', { code: fixture.otp(recoveredEnrollment.seed, 1) });
    assert.equal(verified.status, 200);
    assert.equal(verified.body.auth.assurance, 'PASSWORD_TOTP');
    assert.equal(verified.body.auth.session.absoluteExpiresAt, newPassword.session.absoluteExpiresAt);
    step = 'offline';
    const offline = await fixture.prepareOffline(user);
    await fixture.approveOffline(offline.path);
    assert.equal((await web.request('me')).status, 401);
    await login(web, user);
    const restricted = await web.request('mfa/recover-offline', 'POST', { password: user.password, grant: offline.grant });
    assert.equal(restricted.status, 200);
    assert.equal(restricted.body.auth.assurance, 'RECOVERY_ONLY');
    await enroll(web, user);
    assert.equal((await web.request('logout', 'POST')).status, 204);
    step = 'same-otp-concurrency';
    const second = await fixture.create(), setup = createMfaBrowser();
    await login(setup, second);
    const secondEnrollment = await enroll(setup, second);
    const first = createMfaBrowser(), other = createMfaBrowser();
    await login(first, second);
    await login(other, second);
    const same = fixture.otp(secondEnrollment.seed, 1);
    const outcomes = await Promise.all([first.request('mfa/verify', 'POST', { code: same }), other.request('mfa/verify', 'POST', { code: same })]);
    assert.deepEqual(outcomes.map(item => item.status).sort(), [200, 401]);
    assert.equal(await fixture.preserved(), true);
    result = {
      initialEnrollment: true,
      encryptedSeedHashOnlyCodes: true,
      guardProtectedSecurity: true,
      recoveryCodeGeneration: true,
      cancelKeepsFactor: true,
      recoveryOnlyThenReenroll: true,
      loginRequiresMfaAgain: true,
      absoluteDeadlinePreserved: true,
      offlineApprovedGrant: true,
      sameOtpSingleUse: true,
      baselinePreserved: true
    };
  }
  if (args[0] === 'reauth') {
    step = 'reauth-fixture';
    const user = await fixture.create(), web = createMfaBrowser();
    await login(web, user);
    const enrolled = await enroll(web, user), absolute = enrolled.auth.session.absoluteExpiresAt;
    step = 'existing-proof-verify-blocked';
    const next = fixture.otp(enrolled.seed, 1), blocked = await web.request('mfa/verify', 'POST', { code: next });
    assert.equal(blocked.status, 409);
    assert.equal(blocked.body.error.code, 'MFA_STATE_CONFLICT');
    step = 'password-otp-reauth';
    const reauth = await web.request('mfa/reauth', 'POST', { password: user.password, code: next });
    assert.equal(reauth.status, 200);
    assert.equal(reauth.body.auth.assurance, 'PASSWORD_TOTP');
    assert.equal(reauth.body.auth.session.absoluteExpiresAt, absolute);
    assert.equal((await web.request('mfa/security')).status, 200);
    assert.equal((await web.request('logout', 'POST')).status, 204);
    assert.equal(await fixture.preserved(), true);
    result = {
      existingMfaCannotUseVerify: true,
      passwordAndNewOtpReauth: true,
      absoluteDeadlinePreserved: true,
      baselinePreserved: true
    };
  }
  const budget = await fixture.budget();
  await fixture.close();
  fixture = undefined;
  console.log(JSON.stringify({
    event: 'F17_QA_RESULT',
    target: 'test',
    command: args[0],
    result,
    budget,
    values: 'hidden'
  }));
} catch (error) {
  console.log(JSON.stringify({
    event: 'F17_QA_FAILED',
    step,
    reason: error?.name === 'AssertionError' ? 'ASSERTION' : 'FIXTURE_OR_REQUEST',
    ...(typeof error?.actual === 'number' ? { actualStatus: error.actual } : {}),
    ...(/^[A-Z0-9]{5}$/.test(error?.code ?? '') ? { code: error.code } : {}),
    values: 'hidden'
  }));
  process.exitCode = 1;
} finally {
  if (fixture) await fixture.close().catch(() => {
    console.error('F17 synthetic cleanup failed; values hidden');
    process.exitCode = 1;
  });
}
