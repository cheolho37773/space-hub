import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createGoogleAuthFixture } from './f12-qa-fixture.mjs';

let fixture;
let step = 'arguments';
const observed = {};
async function call(web, path, method = 'GET', body, expected = 200) {
  const result = await web.auth(path, method, body);
  observed.status = result.status;
  observed.code = result.body?.error?.code ?? null;
  assert.equal(result.status, expected);
  return result;
}
async function login(web, user) {
  await call(web, 'session');
  return call(web, 'login', 'POST', { email: user.email, password: user.password });
}
async function currentFamily(web) {
  const list = await call(web, 'account/sessions');
  const row = list.body.items.find(item => item.current);
  assert.ok(row);
  return row.id;
}
try {
  if (process.argv.slice(2).join(' ') !== 'smoke test') throw new Error();
  fixture = await createGoogleAuthFixture();
  await fixture.startApi();
  const member = await fixture.create();
  const otherUser = await fixture.create();
  const web = fixture.browser();
  const second = fixture.browser();
  const foreign = fixture.browser();
  await login(web, member);
  await login(second, member);
  await login(foreign, otherUser);

  step = 'profile-and-family-list-private-dto-readonly-times';
  const beforeState = (await call(web, 'session')).body;
  const before = await fixture.accountState(member);
  const profile = (await call(web, 'account/profile')).body.profile;
  const list = (await call(web, 'account/sessions')).body;
  assert.equal(list.items.length, 2);
  assert.equal(list.items.filter(item => item.current).length, 1);
  const current = list.items.find(item => item.current).id;
  for (const item of list.items) {
    assert.deepEqual(Object.keys(item).sort(), ['id', 'current', 'issuedAt', 'lastSeenAt', 'idleExpiresAt', 'absoluteExpiresAt', 'authenticationMethod'].sort());
  }
  const page1 = (await call(web, 'account/sessions?limit=1')).body;
  assert.equal(page1.items.length, 1);
  assert.ok(page1.nextCursor);
  const page2 = (await call(web, 'account/sessions?limit=1&cursor=' + encodeURIComponent(page1.nextCursor))).body;
  assert.equal(page2.items.length, 1);
  assert.notEqual(page1.items[0].id, page2.items[0].id);
  assert.deepEqual((await call(web, 'session')).body.session, beforeState.session);

  step = 'profile-change-noop-stale-noop-and-version-epochs';
  const body = {
    name: '  F16 synthetic profile  ',
    department: '  F16 synthetic department  ',
    expectedVersion: profile.profileVersion
  };
  const changed = (await call(web, 'account/profile', 'PATCH', body)).body.profile;
  assert.equal(changed.profileVersion, profile.profileVersion + 1);
  assert.equal(changed.name, body.name.trim());
  const next = { name: changed.name, department: changed.department, expectedVersion: changed.profileVersion };
  assert.deepEqual((await call(web, 'account/profile', 'PATCH', next)).body.profile, changed);
  assert.equal((await call(web, 'account/profile', 'PATCH', { ...next, expectedVersion: profile.profileVersion }, 409)).body.error.code, 'ACCOUNT_PROFILE_CONFLICT');
  const after = await fixture.accountState(member);
  assert.equal(after.authVersion, before.authVersion);
  assert.equal(after.statusVersion, before.statusVersion);
  assert.equal(after.events.filter(event => event.operation === 'PROFILE_UPDATED').length, 1);
  assert.deepEqual(after.events[0].fields, ['name', 'department']);
  const afterState = (await call(web, 'session')).body;
  assert.equal(afterState.user.name, changed.name);
  assert.deepEqual(afterState.session, beforeState.session);

  step = 'revoke-others-counts-only-live-families-and-keeps-current';
  const expired = fixture.browser();
  await login(expired, member);
  await fixture.expireFamily(member, await currentFamily(expired));
  const revoked = await call(web, 'account/sessions/revoke-others', 'POST', {});
  assert.deepEqual(revoked.body, { revokedCount: 1 });
  await call(second, 'me', 'GET', undefined, 401);
  assert.deepEqual((await call(web, 'session')).body.session, beforeState.session);
  assert.equal((await currentFamily(web)), current);
  assert.deepEqual((await call(web, 'account/sessions/revoke-others', 'POST', {})).body, { revokedCount: 0 });

  step = 'own-family-delete-foreign-unknown-idempotent-and-no-extra-audit';
  const another = fixture.browser();
  await login(another, member);
  const target = await currentFamily(another);
  await call(web, 'account/sessions/' + target, 'DELETE', undefined, 204);
  await call(another, 'me', 'GET', undefined, 401);
  const auditCount = (await fixture.accountState(member)).events.length;
  await call(web, 'account/sessions/' + target, 'DELETE', undefined, 204);
  await call(web, 'account/sessions/' + await currentFamily(foreign), 'DELETE', undefined, 204);
  await call(web, 'account/sessions/' + randomUUID(), 'DELETE', undefined, 204);
  assert.equal((await fixture.accountState(member)).events.length, auditCount);
  assert.equal((await call(foreign, 'session')).body.user.id, otherUser.id);

  step = 'current-and-all-delete-clear-cookie-bootstrap-and-relogin';
  const self = await call(web, 'account/sessions/' + current, 'DELETE', undefined, 204);
  for (const name of ['sh_session_test', 'sh_browser_test', 'sh_method_test', 'sh_method_error_test']) {
    assert.equal(self.headers.getSetCookie().some(value => value.startsWith(name + '=;')), true);
  }
  assert.equal((await call(web, 'session')).body.user, null);
  await login(web, member);
  assert.notEqual(await currentFamily(web), current);
  const extra = fixture.browser();
  await login(extra, member);
  await call(web, 'account/sessions/revoke-all', 'POST', {}, 204);
  await call(extra, 'me', 'GET', undefined, 401);
  assert.equal((await call(web, 'session')).body.user, null);
  await login(web, member);
  assert.equal((await fixture.accountState(member)).authVersion, before.authVersion);

  step = 'google-admin-mfa-family-rotation-and-current-proof-preservation';
  const admin = await fixture.create({ role: 'SUPER_ADMIN' });
  const issuer = fixture.browser();
  await call(issuer, 'session');
  const preconditionStart = await call(issuer, 'google/start', 'POST', {});
  const seedIdentity = fixture.code(preconditionStart.body.authorizationUrl);
  await fixture.attachIdentity(admin, seedIdentity.subject);
  const staff = fixture.browser();
  await call(staff, 'session');
  const start = await call(staff, 'google/start', 'POST', {});
  const code = fixture.code(start.body.authorizationUrl, { subject: seedIdentity.subject });
  await staff.request(code.callbackPath);
  const primary = (await call(staff, 'google/finish', 'POST', {})).body.auth;
  const stable = await currentFamily(staff);
  const adminProfile = (await call(staff, 'account/profile')).body.profile;
  await call(staff, 'account/profile', 'PATCH', { name: 'F16 operator profile', department: null, expectedVersion: adminProfile.profileVersion }, 403);
  const enrollment = (await call(staff, 'mfa/enrollment/start', 'POST', { password: admin.password })).body;
  await call(staff, 'mfa/enrollment/confirm', 'POST', { enrollmentId: enrollment.enrollmentId, code: fixture.otp(enrollment.secret) });
  assert.equal(await currentFamily(staff), stable);
  const mfaState = (await call(staff, 'session')).body;
  assert.equal(mfaState.assurance, 'GOOGLE_TOTP');
  assert.equal(mfaState.authenticationMethod, 'GOOGLE');
  assert.equal(mfaState.session.absoluteExpiresAt, primary.session.absoluteExpiresAt);
  assert.ok((await fixture.accountState(admin)).families.find(row => row.id === stable).rows >= 2);
  await call(staff, 'account/profile', 'PATCH', { name: 'F16 operator profile', department: null, expectedVersion: adminProfile.profileVersion });
  const passwordStaff = fixture.browser();
  await login(passwordStaff, admin);
  assert.deepEqual((await call(staff, 'account/sessions/revoke-others', 'POST', {})).body, { revokedCount: 1 });
  const kept = (await call(staff, 'session')).body;
  assert.equal(kept.assurance, 'GOOGLE_TOTP');
  assert.deepEqual(kept.mfa, mfaState.mfa);
  assert.deepEqual(kept.session, mfaState.session);
  await call(staff, 'account/sessions/' + stable, 'DELETE', undefined, 204);
  assert.equal((await call(staff, 'session')).body.user, null);
  await fixture.close();
  fixture = null;
  console.log(JSON.stringify({
    event: 'F16_HTTP_VERIFIED',
    timestamp: new Date().toISOString(),
    target: 'test',
    profileSingleIncrementNoopAndStaleConflict: true,
    authStatusEpochsAndReadonlyDeadlinesPreserved: true,
    familyOnlySafeDtoAndSignedPages: true,
    revokeOthersCountsLiveFamiliesAndKeepsCurrent: true,
    foreignMissingEnded204NoAudit: true,
    currentAndAllCookieClearFreshBootstrap: true,
    googleMfaFamilyMethodAndAbsolutePreserved: true,
    adminWritesFreshMfaRequired: true,
    ownCleanupAndBaselinePreserved: true,
    values: 'hidden'
  }));
} catch {
  console.log(JSON.stringify({ event: 'F16_HTTP_FAILED', step, observed, values: 'hidden' }));
  process.exitCode = 1;
} finally {
  if (fixture) try {
    await fixture.close();
  } catch {
    console.error('F16 cleanup failed; values hidden');
    process.exitCode = 1;
  }
}
