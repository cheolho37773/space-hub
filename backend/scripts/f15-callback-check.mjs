import assert from 'node:assert/strict';
import { createGoogleAuthFixture } from './f12-qa-fixture.mjs';
let fixture;
let step = 'arguments';
const observed = {};
async function post(web, path, body = {}, expected = 200) {
  const result = await web.auth(path, 'POST', body);
  observed.status = result.status;
  observed.code = result.body?.error?.code ?? null;
  assert.equal(result.status, expected);
  return result;
}
async function begin(web, user) {
  await post(web, 'login-methods/reauthenticate', { operation: 'GOOGLE_LINK', currentPassword: user.password });
  return post(web, 'login-methods/google/start', { operation: 'GOOGLE_LINK', purpose: 'LINK' });
}
try {
  if (process.argv.slice(2).join(' ') !== 'test') throw new Error();
  fixture = await createGoogleAuthFixture();
  await fixture.startApi();
  const user = await fixture.create();
  const other = await fixture.create();
  const web = fixture.browser();
  await web.auth('session');
  await post(web, 'login', { email: user.email, password: user.password });
  step = 'other-owner-callback-retains-safe-409-in-inspect-and-password-proof';
  const start = await begin(web, user);
  const code = fixture.code(start.body.authorizationUrl);
  await fixture.attachIdentity(other, code.subject);
  const rejected = await web.request(code.callbackPath);
  assert.equal(rejected.status, 303);
  assert.equal(rejected.headers.get('location'), '/security/login-methods/complete');
  const unavailable = await post(web, 'login-methods/google/inspect', {}, 409);
  assert.equal(unavailable.body.error.code, 'IDENTITY_UNAVAILABLE');
  const proof = await fixture.inspectMethodOperation(web);
  assert.equal(proof.passwordProofLive, true);
  assert.equal(proof.googleProofLive, false);
  assert.equal(proof.errorCookiePresent, true);

  step = 'new-start-and-successful-callback-clear-old-error-without-applying-method';
  const next = await post(web, 'login-methods/google/start', { operation: 'GOOGLE_LINK', purpose: 'LINK' });
  assert.equal((await fixture.inspectMethodOperation(web)).errorCookiePresent, false);
  const success = fixture.code(next.body.authorizationUrl, { email: null });
  const completed = await web.request(success.callbackPath);
  assert.equal(completed.headers.getSetCookie().some(value => value.startsWith('sh_method_error_test=;')), true);
  const inspected = await post(web, 'login-methods/google/inspect');
  assert.equal(inspected.body.googleEmail, null);
  assert.equal((await fixture.inspectMethodOperation(web)).passwordProofLive, true);
  assert.equal((await fixture.inspectMethodOperation(web)).errorCookiePresent, false);
  assert.equal((await fixture.inspectUser(user)).sessions.revoked, 0);
  await post(web, 'login-methods/cancel');

  step = 'provider-failure-retains-safe-503-and-cancel-clears-error';
  const failedStart = await begin(web, user);
  const failedCode = fixture.code(failedStart.body.authorizationUrl, { fault: 'unavailable' });
  await web.request(failedCode.callbackPath);
  const provider = await post(web, 'login-methods/google/inspect', {}, 503);
  assert.equal(provider.body.error.code, 'OAUTH_PROVIDER_UNAVAILABLE');
  assert.equal((await fixture.inspectMethodOperation(web)).passwordProofLive, true);
  await post(web, 'login-methods/cancel');
  assert.equal((await fixture.inspectMethodOperation(web)).present, false);
  await fixture.close();
  fixture = null;
  console.log(JSON.stringify({
    event: 'F15_CALLBACK_ERRORS_VERIFIED',
    timestamp: new Date().toISOString(),
    ownerConflict409: true,
    providerFailure503: true,
    passwordProofPreserved: true,
    signedErrorIsNotProof: true,
    startCallbackSuccessAndCancelClear: true,
    nullGoogleEmail: true,
    noMethodAppliedOrSessionsRevoked: true,
    ownCleanupAndBaselinePreserved: true,
    values: 'hidden'
  }));
} catch {
  console.log(JSON.stringify({ event: 'F15_CALLBACK_ERRORS_FAILED', step, observed, values: 'hidden' }));
  process.exitCode = 1;
} finally {
  if (fixture) try {
    await fixture.close();
  } catch {
    console.error('F15 callback cleanup failed; values hidden');
    process.exitCode = 1;
  }
}
