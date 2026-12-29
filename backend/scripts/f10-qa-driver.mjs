import assert from 'node:assert/strict';
import { createRoleAdminFixture, createRoleAdminBrowser } from './f10-qa-fixture.mjs';

let fixture;
let step = 'arguments';
const path = user => '/api/admin/members/' + user.id;

async function login(web, user) {
  assert.equal((await web.auth('session')).status, 200);
  const result = await web.auth('login', 'POST', { email: user.email, password: user.password });
  assert.equal(result.status, 200);
  return result.body;
}

async function enroll(web, user) {
  const started = await web.auth('mfa/enrollment/start', 'POST', { password: user.password });
  assert.equal(started.status, 200);
  const confirmed = await web.auth('mfa/enrollment/confirm', 'POST', {
    enrollmentId: started.body.enrollmentId,
    code: fixture.otp(started.body.secret)
  });
  assert.equal(confirmed.status, 200);
  return started.body.secret;
}

function role(web, user, expectedVersion, nextRole, reason = 'Synthetic role reason') {
  return web.request(path(user) + '/role', 'POST', { expectedVersion, role: nextRole, reason });
}

try {
  const args = process.argv.slice(2).filter(value => value !== '--');
  if (args.length !== 2 || args[0] !== 'smoke' || args[1] !== 'test') throw new Error();
  fixture = await createRoleAdminFixture();
  step = 'owned-fixtures-and-mfa';
  const admin = await fixture.create({ role: 'SUPER_ADMIN' });
  const otherAdmin = await fixture.create({ role: 'SUPER_ADMIN' });
  const member = await fixture.create();
  const noCredential = await fixture.create({ credential: false });
  const pending = await fixture.create({ status: 'PENDING' });
  const raceMember = await fixture.create();
  const mixedMember = await fixture.create();
  const staff = createRoleAdminBrowser();
  const otherStaff = createRoleAdminBrowser();
  const browser = createRoleAdminBrowser();
  await login(staff, admin);
  await enroll(staff, admin);
  await login(otherStaff, otherAdmin);
  await enroll(otherStaff, otherAdmin);
  await login(browser, member);
  const oldMemberSession = browser.snapshot();
  const originalIdentity = await fixture.identityDigest(member);

  step = 'availability-and-input-boundaries';
  assert.deepEqual((await staff.request(path(member))).body.member.allowedRoleChanges, ['SUPER_ADMIN']);
  assert.deepEqual((await staff.request(path(admin) + '/role-history')).body.items, []);
  assert.equal((await role(staff, admin, 1, 'MEMBER')).body.error.code, 'SELF_ROLE_CHANGE_FORBIDDEN');
  assert.equal((await role(staff, pending, 1, 'SUPER_ADMIN')).body.error.code, 'MEMBER_STATE_INVALID');
  const unsupported = await staff.request(path(noCredential));
  assert.deepEqual(unsupported.body.member.allowedRoleChanges, []);
  assert.equal(unsupported.body.member.roleRestrictionCode, 'ADMIN_LOGIN_METHOD_UNSUPPORTED');
  assert.equal((await role(staff, noCredential, 1, 'SUPER_ADMIN')).body.error.code, 'ADMIN_LOGIN_METHOD_UNSUPPORTED');
  assert.equal((await role(staff, member, 1, 'BUILDING_ADMIN')).status, 400);
  assert.equal((await staff.request(path(member) + '/role', 'POST', {
    expectedVersion: 1, role: 'SUPER_ADMIN', reason: 'Synthetic', buildingIds: []
  })).status, 400);
  assert.equal((await staff.request(path(member) + '/role?flag=1', 'POST', {
    expectedVersion: 1, role: 'SUPER_ADMIN', reason: 'Synthetic'
  })).status, 400);
  assert.equal((await staff.request(path(member) + '/role', 'POST', {
    expectedVersion: 1, role: 'SUPER_ADMIN', reason: 'Synthetic'
  }, { 'X-CSRF-Token': '' })).status, 403);
  assert.equal((await browser.request(path(member) + '/role-history')).status, 403);

  step = 'grant-old-session-revoked-and-new-admin-mfa-required';
  const reason = '<Synthetic>\n' + '🙂'.repeat(488);
  assert.equal([...reason].length, 500);
  const granted = await role(staff, member, 1, 'SUPER_ADMIN', reason.replace(/\n/g, '\r\n'));
  assert.equal(granted.status, 200);
  assert.equal(granted.body.member.role, 'SUPER_ADMIN');
  assert.equal(granted.body.member.status, 'ACTIVE');
  assert.equal(granted.body.member.statusVersion, 2);
  assert.equal(Object.hasOwn(granted.body.member, 'authVersion'), false);
  assert.equal(await fixture.identityDigest(member), originalIdentity);
  assert.equal((await browser.auth('me')).status, 401);
  const newAdmin = await login(browser, member);
  assert.equal(newAdmin.mfa.required, true);
  assert.equal(newAdmin.mfa.factorState, 'NONE');
  assert.equal(newAdmin.mfa.verified, false);
  assert.equal((await browser.request(path(admin) + '/role-history')).status, 403);
  const targetSeed = await enroll(browser, member);
  assert.equal((await browser.request(path(admin) + '/role-history')).status, 200);
  const registeredIdentity = await fixture.identityDigest(member);
  const oldAdminSession = browser.snapshot();

  step = 'revoke-preserves-credential-factor-and-all-old-sessions-invalid';
  const revoked = await role(staff, member, 2, 'MEMBER');
  assert.equal(revoked.status, 200);
  assert.equal(revoked.body.member.role, 'MEMBER');
  assert.equal(revoked.body.member.statusVersion, 3);
  assert.equal(await fixture.identityDigest(member), registeredIdentity);
  assert.equal((await createRoleAdminBrowser().auth('me', 'GET', undefined, { Cookie: oldMemberSession.cookie })).status, 401);
  assert.equal((await createRoleAdminBrowser().request(path(admin) + '/role-history', 'GET', undefined, { Cookie: oldAdminSession.cookie })).status, 401);
  const ordinary = await login(browser, member);
  assert.equal(ordinary.user.role, 'MEMBER');
  assert.equal(ordinary.mfa.required, false);
  assert.equal((await browser.request(path(admin) + '/role-history')).status, 403);

  step = 'regrant-preserves-factor-and-requires-verification';
  assert.equal((await role(staff, member, 3, 'SUPER_ADMIN')).status, 200);
  assert.equal(await fixture.identityDigest(member), registeredIdentity);
  const returned = await login(browser, member);
  assert.equal(returned.mfa.factorState, 'ACTIVE');
  assert.equal(returned.mfa.verified, false);
  assert.equal((await browser.request(path(admin))).status, 403);
  assert.equal((await browser.auth('mfa/verify', 'POST', { code: fixture.otp(targetSeed, 1) })).status, 200);
  assert.equal((await browser.request(path(admin))).status, 200);

  step = 'history-reason-cursor-and-role-conflicts';
  const first = await staff.request(path(member) + '/role-history?limit=1');
  assert.equal(first.status, 200);
  assert.equal(first.body.items[0].action, 'GRANTED');
  assert.ok(first.body.nextCursor);
  assert.deepEqual(Object.keys(first.body.items[0].actor).sort(), ['id', 'name']);
  const second = await staff.request(path(member) + '/role-history?limit=1&cursor=' + first.body.nextCursor);
  assert.equal(second.body.items[0].action, 'REVOKED');
  const original = await staff.request(path(member) + '/role-history');
  assert.equal(original.body.items.find(item => item.previousVersion === 1).reason, reason);
  assert.equal((await otherStaff.request(path(member) + '/role-history?cursor=' + first.body.nextCursor)).status, 400);
  assert.equal((await staff.request(path(admin) + '/role-history?cursor=' + first.body.nextCursor)).status, 400);
  assert.equal((await role(staff, member, 4, 'SUPER_ADMIN')).body.error.code, 'MEMBER_ROLE_CONFLICT');
  assert.equal((await role(staff, member, 1, 'MEMBER')).body.error.code, 'MEMBER_ROLE_CONFLICT');
  const stable = await fixture.inspect(member);
  assert.equal(stable.status, 'ACTIVE');
  assert.equal(stable.passwordOriginalMatches, true);
  assert.equal(stable.roleEvents.length, 3);
  assert.equal(stable.events.length, 0);

  step = 'concurrent-same-role-single-event';
  const duplicate = await Promise.all([
    role(staff, raceMember, 1, 'SUPER_ADMIN'),
    role(staff, raceMember, 1, 'SUPER_ADMIN')
  ]);
  assert.deepEqual(duplicate.map(item => item.status).sort(), [200, 409]);
  assert.equal((await fixture.inspect(raceMember)).roleEvents.length, 1);

  step = 'f09-suspension-versus-role-and-origin-preserved';
  const mixed = await Promise.all([
    role(staff, mixedMember, 1, 'SUPER_ADMIN'),
    staff.request(path(mixedMember) + '/suspend', 'POST', { expectedVersion: 1, reason: 'Synthetic suspension' })
  ]);
  assert.deepEqual(mixed.map(item => item.status).sort(), [200, 409]);
  let mixedState = await fixture.inspect(mixedMember);
  if (mixedState.status === 'ACTIVE') {
    assert.equal((await staff.request(path(mixedMember) + '/suspend', 'POST', {
      expectedVersion: mixedState.statusVersion, reason: 'Synthetic suspension after role'
    })).status, 200);
    mixedState = await fixture.inspect(mixedMember);
  }
  const beforeBlockedRole = await fixture.inspect(mixedMember);
  const oppositeRole = mixedState.role === 'SUPER_ADMIN' ? 'MEMBER' : 'SUPER_ADMIN';
  assert.equal((await role(staff, mixedMember, mixedState.statusVersion, oppositeRole)).body.error.code, 'MEMBER_STATE_INVALID');
  const stillSuspended = await staff.request(path(mixedMember));
  assert.equal(stillSuspended.body.member.suspensionOrigin, 'F09');
  assert.equal(stillSuspended.body.member.statusVersion, beforeBlockedRole.statusVersion);
  assert.equal((await staff.request(path(mixedMember) + '/reactivate', 'POST', {
    expectedVersion: mixedState.statusVersion, reason: 'Synthetic restoration'
  })).status, 200);
  assert.equal((await fixture.inspect(mixedMember)).role, beforeBlockedRole.role);

  step = 'mutual-role-revoke-single-winner';
  const mutual = await Promise.all([
    role(staff, otherAdmin, 1, 'MEMBER'),
    role(otherStaff, admin, 1, 'MEMBER')
  ]);
  assert.equal(mutual.filter(item => item.status === 200).length, 1);
  assert.ok(mutual.filter(item => item.status !== 200).every(item => [401, 403].includes(item.status)));
  const finalAdmins = await Promise.all([fixture.inspect(admin), fixture.inspect(otherAdmin)]);
  assert.equal(finalAdmins.filter(item => item.role === 'SUPER_ADMIN').length, 1);
  assert.ok(finalAdmins.every(item => item.status === 'ACTIVE' && item.passwordOriginalMatches));
  await fixture.close();
  fixture = undefined;
  console.log(JSON.stringify({
    event: 'F10_HTTP_VERIFIED', timestamp: new Date().toISOString(), target: 'test',
    activeOtherCredentialAndSelfGuards: true,
    oldSessionsAlwaysInvalidAfterGrantRevoke: true,
    newAdminRequiresMfaEnrollmentBeforeManagement: true,
    revokeAndRegrantPreserveCredentialAndFactor: true,
    reason500PlainAndActorSubjectCursor: true,
    duplicateRoleOneEvent: true,
    f09RoleSuspensionRaceAndSuspensionOriginPreserved: true,
    mutualRevokeOneWinnerAndAdminRetained: true,
    ownFixturesCleanedAndExistingBaselinePreserved: true,
    values: 'hidden'
  }));
} catch (error) {
  console.log(JSON.stringify({
    event: 'F10_HTTP_FAILED', step,
    reason: error?.name === 'AssertionError' ? 'ASSERTION' : 'FIXTURE_OR_REQUEST',
    ...(typeof error?.actual === 'number' ? { actualStatus: error.actual } : {}),
    values: 'hidden'
  }));
  process.exitCode = 1;
} finally {
  if (fixture) await fixture.close().catch(() => {
    console.error('F10 own synthetic cleanup failed; values hidden');
    process.exitCode = 1;
  });
}
