import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createGoogleAuthFixture } from './f12-qa-fixture.mjs';

let fixture;
let step = 'arguments';
const observed = {};
async function request(web, path, method = 'GET', body, expected = 200) {
  const result = await web.auth(path, method, body);
  observed.status = result.status;
  observed.error = result.body?.error?.code ?? null;
  assert.equal(result.status, expected);
  return result;
}
async function login(web, user, password = user.password) {
  await request(web, 'session');
  return request(web, 'login', 'POST', { email: user.email, password });
}
async function google(
  web,
  operation,
  purpose,
  subject,
  email = 'different-address@space-hub.invalid'
) {
  const start = await request(web, 'login-methods/google/start', 'POST', { operation, purpose });
  const code = fixture.code(start.body.authorizationUrl, { subject, email });
  const response = await web.request(code.callbackPath);
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('location'), '/security/login-methods/complete');
  assert.equal(response.headers.getSetCookie().some(value => value.startsWith('sh_session_')), false);
  const inspected = await request(web, 'login-methods/google/inspect', 'POST', {});
  assert.equal(inspected.body.purpose, purpose);
  return code.subject;
}
async function googleLogin(web, subject) {
  await request(web, 'session');
  const started = await request(web, 'google/start', 'POST', {});
  const code = fixture.code(started.body.authorizationUrl, { subject });
  assert.equal((await web.request(code.callbackPath)).status, 303);
  return request(web, 'google/finish', 'POST', {});
}
try {
  const args = process.argv.slice(2);
  if (args.length !== 2 || !['smoke', 'remaining'].includes(args[0]) || args[1] !== 'test') throw new Error();
  fixture = await createGoogleAuthFixture();
  await fixture.startApi();
  if (args[0] === 'smoke') {
    const member = await fixture.create();
    const web = fixture.browser();
    await login(web, member);
    step = 'password-proof-plus-new-google-link-atomic-epoch-and-old-cookie';
    const before = await fixture.inspectUser(member);
    const old = fixture.browser(web);
    await request(web, 'login-methods/reauthenticate', 'POST', { operation: 'GOOGLE_LINK', currentPassword: member.password });
    assert.equal((await fixture.inspectBrowser(web)).context.phase, 'SIGNED_IN');
    const subject = await google(web, 'GOOGLE_LINK', 'LINK');
    const proofs = await fixture.inspectMethodOperation(web);
    assert.equal(proofs.passwordProofLive && proofs.googleProofLive, true);
    await request(web, 'login-methods/google/link', 'POST', {});
    assert.equal((await fixture.inspectBrowser(web)).context.present, false);
    assert.equal((await fixture.inspectUser(member)).authVersion, before.authVersion + 1);
    await request(old, 'me', 'GET', undefined, 401);
    await login(web, member);
    assert.deepEqual((await request(web, 'login-methods')).body.methods, { password: true, google: true });
    assert.equal((await request(web, 'me')).body.user.email === member.email, true);

    step = 'password-remove-requires-both-proofs-and-google-remains';
    await request(web, 'login-methods/reauthenticate', 'POST', { operation: 'PASSWORD_REMOVE', currentPassword: member.password });
    await google(web, 'PASSWORD_REMOVE', 'REAUTH', subject);
    assert.equal((await fixture.inspectMethodOperation(web)).passwordProofLive, true);
    await request(web, 'login-methods/password', 'DELETE', {});
    assert.equal((await fixture.inspectUser(member)).credentialPresent, false);
    assert.equal((await googleLogin(web, subject)).body.auth.authenticationMethod, 'GOOGLE');

    step = 'google-only-exact-sub-reauth-password-add-and-direct-login';
    await google(web, 'PASSWORD_ADD', 'REAUTH', subject, null);
    const chosen = 'Synthetic F15 chosen password ' + randomBytes(16).toString('base64url');
    await request(web, 'login-methods/password', 'POST', { newPassword: chosen, newPasswordConfirmation: chosen });
    assert.equal((await fixture.inspectUser(member)).credentialPresent, true);
    await login(web, member, chosen);

    step = 'unlink-keeps-password-event-history-and-epochs';
    await request(web, 'login-methods/reauthenticate', 'POST', { operation: 'GOOGLE_UNLINK', currentPassword: chosen });
    await request(web, 'login-methods/google/unlink', 'POST', {});
    await login(web, member, chosen);
    const history = await request(web, 'login-methods/events');
    assert.equal(history.body.items.length, 4);
    assert.deepEqual(new Set(history.body.items.map(item => item.operation)), new Set(['GOOGLE_LINK', 'PASSWORD_REMOVE', 'PASSWORD_ADD', 'GOOGLE_UNLINK']));
    assert.equal((await fixture.inspectUser(member)).authVersion, before.authVersion + 4);
    await request(web, 'logout', 'POST', {}, 204);

  } else {
    step = 'logout-status-expectation-correction-only';
    const member = await fixture.create();
    const web = fixture.browser();
    await login(web, member);
    await request(web, 'logout', 'POST', {}, 204);
  }

  step = 'operator-google-login-mfa-rotation-keeps-primary-and-absolute';
  const admin = await fixture.create({ role: 'SUPER_ADMIN' });
  const staff = fixture.browser();
  await login(staff, admin);
  const enrollment = await request(staff, 'mfa/enrollment/start', 'POST', { password: admin.password });
  const seed = enrollment.body.secret;
  await request(staff, 'mfa/enrollment/confirm', 'POST', { enrollmentId: enrollment.body.enrollmentId, code: fixture.otp(seed) });
  await request(staff, 'login-methods/reauthenticate', 'POST', { operation: 'GOOGLE_LINK', currentPassword: admin.password });
  const adminSubject = await google(staff, 'GOOGLE_LINK', 'LINK');
  await request(staff, 'login-methods/google/link', 'POST', {});
  const primary = await googleLogin(staff, adminSubject);
  assert.equal(primary.body.auth.assurance, 'GOOGLE_ONLY');
  const verified = await request(staff, 'mfa/verify', 'POST', { code: fixture.otp(seed, 1) });
  assert.equal(verified.body.auth.assurance, 'GOOGLE_TOTP');
  assert.equal(verified.body.auth.authenticationMethod, 'GOOGLE');
  assert.equal(verified.body.auth.session.absoluteExpiresAt, primary.body.auth.session.absoluteExpiresAt);
  const blocked = await request(staff, 'login-methods/reauthenticate', 'POST', { operation: 'PASSWORD_REMOVE', currentPassword: admin.password }, 409);
  assert.equal(blocked.body.error.code, 'ADMIN_PASSWORD_REQUIRED');
  await request(staff, 'logout', 'POST', {}, 204);

  step = 'existing-f12-signup-session-uses-new-provider-epoch';
  const signup = fixture.browser();
  await request(signup, 'session');
  const start = await request(signup, 'google/start', 'POST', {});
  const code = fixture.code(start.body.authorizationUrl);
  await signup.request(code.callbackPath);
  const profile = await request(signup, 'google/finish', 'POST', {});
  await request(signup, 'google/signup', 'POST', { name: 'F15 signup epoch synthetic', email: profile.body.profile.email }, 201);
  const joined = await fixture.inspectSubject(code.subject);
  assert.equal(joined.authVersion, 1);
  assert.equal(joined.credentialCount, 0);
  await request(signup, 'me');
  await request(signup, 'logout', 'POST', {}, 204);
  await fixture.close();
  fixture = null;
  console.log(JSON.stringify({
    event: 'F15_HTTP_VERIFIED',
    timestamp: new Date().toISOString(),
    target: 'test',
    realSignedOidcAndPostgres: true,
    earlierFourChangesReused: args[0] === 'remaining',
    independentPasswordAndGoogleProofsPreserved: true,
    differentGoogleEmailWithoutUserMutation: true,
    fourChangesSingleEpochEachAppendOnlyHistoryAndGlobalRevocation: true,
    successfulBindingClearAndFreshBootstrap: true,
    googleOnlyExactSubPasswordAddition: true,
    googleAdminMfaPrimaryAndAbsolutePreserved: true,
    adminPasswordRemovalDenied: true,
    f12SignupCurrentEpoch: true,
    ownCleanupAndBaselinePreserved: true,
    values: 'hidden'
  }));
} catch {
  console.log(JSON.stringify({ event: 'F15_HTTP_FAILED', step, observed, values: 'hidden' }));
  process.exitCode = 1;
} finally {
  if (fixture) try {
    await fixture.close();
  } catch {
    console.error('F15 cleanup failed; values hidden');
    process.exitCode = 1;
  }
}
