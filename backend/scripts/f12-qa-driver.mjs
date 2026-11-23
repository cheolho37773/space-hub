import assert from 'node:assert/strict';
import { createGoogleAuthFixture } from './f12-qa-fixture.mjs';

let fixture;
let step = 'arguments';
const observed = {};
try {
  if (process.argv.slice(2).join(' ') !== 'smoke test') throw new Error();
  fixture = await createGoogleAuthFixture();
  await fixture.startApi();
  const web = fixture.browser();
  step = 'anonymous-bootstrap-and-provider';
  const anonymous = await web.auth('session');
  assert.equal(anonymous.status, 200);
  assert.equal(anonymous.body.authenticationMethod, null);
  assert.deepEqual(anonymous.body.loginMethods, { password: false, google: false });
  assert.equal((await web.auth('providers')).body.google.enabled, true);
  const started = await web.auth('google/start', 'POST', {});
  assert.equal(started.status, 200);
  const code = fixture.code(started.body.authorizationUrl);
  step = 'real-signed-callback-proof-only-and-profile';
  const callback = await web.request(code.callbackPath);
  observed.callbackStatus = callback.status;
  observed.callbackComplete = callback.headers.get('location') === '/auth/google/complete';
  assert.equal(callback.status, 303);
  assert.equal(callback.headers.get('location'), '/auth/google/complete');
  assert.equal(callback.headers.get('cache-control'), 'no-store, no-cache');
  assert.equal(callback.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(callback.headers.getSetCookie().some(value => value.startsWith('sh_session_')), false);
  const profile = await web.auth('google/finish', 'POST', {});
  observed.finishStatus = profile.status;
  observed.finishError = profile.body?.error?.code ?? null;
  assert.equal(profile.status, 200);
  observed.profileAction = profile.body.nextAction;
  observed.emailReadOnly = profile.body.profile?.emailReadOnly;
  assert.equal(profile.body.nextAction, 'COMPLETE_PROFILE');
  assert.equal(profile.body.profile.emailReadOnly, true);
  step = 'atomic-google-pending-no-credential-and-review-source';
  const joined = await web.auth('google/signup', 'POST', { name: 'F12 synthetic member', email: profile.body.profile.email });
  observed.signupStatus = joined.status;
  observed.signupError = joined.body?.error?.code ?? null;
  assert.equal(joined.status, 201);
  assert.equal(joined.body.nextAction, 'PENDING');
  assert.equal(joined.body.auth.access, 'SELF_ONLY');
  assert.equal(joined.body.auth.authenticationMethod, 'GOOGLE');
  assert.equal(joined.body.auth.assurance, 'GOOGLE_ONLY');
  assert.deepEqual(joined.body.auth.loginMethods, { password: false, google: true });
  const inspect = await fixture.inspectSubject(code.subject);
  assert.equal(inspect.status, 'PENDING');
  assert.equal(inspect.role, 'MEMBER');
  assert.equal(inspect.credentialCount, 0);
  assert.deepEqual(inspect.reviews, [{ source: 'GOOGLE_SIGNUP', status: 'PENDING', round: 1 }]);
  assert.equal(inspect.authVersion, 0);
  assert.equal((await web.auth('google/finish', 'POST', {})).status, 409);
  step = 'logout-with-expired-short-context-and-existing-sub-login';
  await fixture.expireContext(web);
  assert.equal((await web.auth('logout', 'POST', {})).status, 204);
  assert.equal((await web.auth('session')).body.user, null);
  await fixture.setStatus(code.subject, 'ACTIVE');
  const second = await web.auth('google/start', 'POST', {});
  assert.equal(second.status, 200);
  const same = fixture.code(second.body.authorizationUrl, { subject: code.subject, email: 'provider-changed@space-hub.invalid' });
  assert.equal((await web.request(same.callbackPath)).status, 303);
  const signed = await web.auth('google/finish', 'POST', {});
  observed.existingStatus = signed.status;
  observed.existingError = signed.body?.error?.code ?? null;
  assert.equal(signed.status, 200);
  assert.equal(signed.body.nextAction, 'SIGNED_IN');
  assert.equal(signed.body.auth.user.email === profile.body.profile.email, true);
  assert.equal(signed.body.auth.access, 'MEMBER');
  assert.equal(signed.body.auth.mfa.verified, false);
  assert.equal((await web.auth('logout', 'POST', {})).status, 204);
  step = 'existing-password-login-remains-password-and-no-google-link';
  const member = await fixture.create();
  await web.auth('session');
  const password = await web.auth('login', 'POST', { email: member.email, password: member.password });
  observed.passwordStatus = password.status;
  observed.passwordError = password.body?.error?.code ?? null;
  assert.equal(password.status, 200);
  assert.equal(password.body.authenticationMethod, 'PASSWORD');
  assert.deepEqual(password.body.loginMethods, { password: true, google: false });
  assert.equal((await web.auth('logout', 'POST', {})).status, 204);
  await fixture.close();
  fixture = null;
  console.log(JSON.stringify({
    event: 'F12_HTTP_VERIFIED',
    timestamp: new Date().toISOString(),
    target: 'test',
    signedOidcAndPostgres: true,
    callbackSessionCookie: false,
    signupPendingNoCredentialGoogleSource: true,
    existingSubLoginNoEmailSync: true,
    shortContextExpiryDoesNotBlockLogout: true,
    passwordLoginPreserved: true,
    ownCleanupAndBaselinePreserved: true,
    values: 'hidden'
  }));
} catch {
  console.log(JSON.stringify({ event: 'F12_HTTP_FAILED', step, observed, values: 'hidden' }));
  process.exitCode = 1;
} finally {
  if (fixture) try {
    await fixture.close();
  } catch {
    console.error('F12 cleanup failed; values hidden');
    process.exitCode = 1;
  }
}
