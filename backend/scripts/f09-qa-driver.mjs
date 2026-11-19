import assert from 'node:assert/strict';
import { createMemberAdminFixture, createMemberAdminBrowser } from './f09-qa-fixture.mjs';
import { createReviewFixture } from './f08-qa-fixture.mjs';

let fixture;
let reviewFixture;
let step = 'arguments';

async function login(web, user) {
  assert.equal((await web.auth('session')).status, 200);
  const response = await web.auth('login', 'POST', { email: user.email, password: user.password });
  assert.equal(response.status, 200);
  return response.body;
}

async function enroll(web, user, owner) {
  await login(web, user);
  const started = await web.auth('mfa/enrollment/start', 'POST', { password: user.password });
  assert.equal(started.status, 200);
  const confirmed = await web.auth('mfa/enrollment/confirm', 'POST', {
    enrollmentId: started.body.enrollmentId,
    code: owner.otp(started.body.secret)
  });
  assert.equal(confirmed.status, 200);
  return started.body.secret;
}

const path = user => '/api/admin/members/' + user.id;
const change = (web, user, action, expectedVersion, reason = 'Synthetic status reason') => web.request(
  path(user) + '/' + action,
  'POST',
  { expectedVersion, reason }
);

try {
  const args = process.argv.slice(2).filter(value => value !== '--');
  if (args.length !== 2 || args[0] !== 'smoke' || args[1] !== 'test') throw new Error();
  fixture = await createMemberAdminFixture();
  step = 'owned-operator-and-members';
  const admin = await fixture.create({ role: 'SUPER_ADMIN' });
  const otherAdmin = await fixture.create({ role: 'SUPER_ADMIN' });
  const member = await fixture.create({ name: 'F09_%\\literal' });
  const control = await fixture.create({ name: 'F09 plain member' });
  const unknown = await fixture.create({ status: 'SUSPENDED' });
  const pending = await fixture.create({ status: 'PENDING' });
  const staff = createMemberAdminBrowser();
  const otherStaff = createMemberAdminBrowser();
  const browser = createMemberAdminBrowser();
  await enroll(staff, admin, fixture);
  const otherSeed = await enroll(otherStaff, otherAdmin, fixture);
  await login(browser, member);
  const oldSession = browser.snapshot();
  const memberIdentity = await fixture.identityDigest(member);
  const adminIdentity = await fixture.identityDigest(otherAdmin);

  step = 'literal-search-and-private-cursor';
  for (const q of ['_%', '%\\', '\\l', 'f09_%\\LITERAL']) {
    const result = await staff.request('/api/admin/members/search', 'POST', { q });
    assert.equal(result.status, 200);
    assert.equal(result.headers.get('cache-control'), 'no-store');
    assert.ok(result.body.items.some(item => item.id === member.id));
    assert.equal(result.body.items.some(item => item.id === control.id), false);
    assert.deepEqual(Object.keys(result.body.items[0]).sort(), ['createdAt', 'department', 'email', 'id', 'name', 'role', 'status', 'statusVersion'].sort());
  }
  const first = await staff.request('/api/admin/members/search', 'POST', { q: 'F09', limit: 1 });
  assert.equal(first.status, 200);
  assert.ok(first.body.nextCursor);
  const decoded = JSON.parse(Buffer.from(first.body.nextCursor, 'base64url').toString());
  assert.deepEqual(Object.keys(decoded).sort(), ['at', 'id', 'scope']);
  assert.match(decoded.scope, /^[A-Za-z0-9_-]{43}$/);
  const second = await staff.request('/api/admin/members/search', 'POST', { q: 'F09', limit: 1, cursor: first.body.nextCursor });
  assert.equal(second.status, 200);
  assert.notEqual(first.body.items[0].id, second.body.items[0].id);
  assert.equal((await staff.request('/api/admin/members/search', 'POST', { q: 'F09', status: 'ACTIVE', cursor: first.body.nextCursor })).status, 400);
  assert.equal((await browser.request('/api/admin/members/search', 'POST', {})).status, 403);
  assert.equal((await staff.request('/api/admin/members/search', 'POST', {}, { Origin: 'http://127.0.0.1:5173' })).status, 403);
  assert.equal((await staff.request('/api/admin/members/search', 'POST', {}, { 'X-CSRF-Token': '' })).status, 403);

  step = 'state-protection-and-unknown-origin';
  assert.equal((await change(staff, admin, 'suspend', 1)).body.error.code, 'SELF_SUSPENSION_FORBIDDEN');
  assert.equal((await change(staff, pending, 'suspend', 1)).body.error.code, 'MEMBER_STATE_INVALID');
  const unknownDetail = await staff.request(path(unknown));
  assert.equal(unknownDetail.body.member.suspensionOrigin, 'UNKNOWN');
  assert.deepEqual(unknownDetail.body.member.allowedActions, []);
  assert.equal((await change(staff, unknown, 'reactivate', 1)).body.error.code, 'STATUS_ORIGIN_UNKNOWN');
  assert.equal((await staff.request(path(unknown) + '/status-history')).body.originKnown, false);
  assert.equal((await change(staff, member, 'suspend', 1, '')).status, 400);

  step = 'member-suspend-session-revoke-and-reactivate';
  const reason = '<Synthetic>\n' + '🙂'.repeat(488);
  assert.equal([...reason].length, 500);
  const suspended = await change(staff, member, 'suspend', 1, reason);
  assert.equal(suspended.status, 200);
  assert.equal(suspended.body.member.statusVersion, 2);
  assert.equal(suspended.body.member.suspensionOrigin, 'F09');
  assert.equal(Object.hasOwn(suspended.body.member, 'reason'), false);
  assert.equal((await browser.auth('me')).status, 401);
  const freshAttempt = createMemberAdminBrowser();
  await freshAttempt.auth('session');
  assert.equal((await freshAttempt.auth('login', 'POST', { email: member.email, password: member.password })).status, 403);
  const reactivated = await change(staff, member, 'reactivate', 2);
  assert.equal(reactivated.status, 200);
  assert.equal(reactivated.body.member.status, 'ACTIVE');
  assert.equal(reactivated.body.member.statusVersion, 3);
  assert.equal((await createMemberAdminBrowser().auth('me', 'GET', undefined, { Cookie: oldSession.cookie })).status, 401);
  assert.equal((await login(browser, member)).user.status, 'ACTIVE');
  assert.equal(await fixture.identityDigest(member), memberIdentity);
  assert.equal((await fixture.inspect(member)).passwordOriginalMatches, true);
  const history = await staff.request(path(member) + '/status-history?limit=1');
  assert.equal(history.status, 200);
  assert.equal(history.body.items[0].action, 'REACTIVATED');
  assert.ok(history.body.nextCursor);
  assert.deepEqual(Object.keys(history.body.items[0].actor).sort(), ['id', 'name']);
  const previous = await staff.request(path(member) + '/status-history?limit=1&cursor=' + history.body.nextCursor);
  assert.equal(previous.body.items[0].reason, reason);
  assert.equal((await change(staff, member, 'suspend', 1)).body.error.code, 'MEMBER_STATUS_CONFLICT');

  step = 'concurrent-single-state-event';
  const outcomes = await Promise.all([
    change(staff, member, 'suspend', 3),
    change(staff, member, 'suspend', 3)
  ]);
  assert.deepEqual(outcomes.map(item => item.status).sort(), [200, 409]);
  const state = await fixture.inspect(member);
  assert.equal(state.statusVersion, 4);
  assert.equal(state.events.length, 3);

  step = 'other-admin-preserves-mfa-and-requires-new-login';
  assert.equal((await change(staff, otherAdmin, 'suspend', 1)).status, 200);
  assert.equal((await otherStaff.auth('me')).status, 401);
  assert.equal((await change(staff, otherAdmin, 'reactivate', 2)).status, 200);
  assert.equal(await fixture.identityDigest(otherAdmin), adminIdentity);
  const newAdminLogin = await login(otherStaff, otherAdmin);
  assert.equal(newAdminLogin.mfa.required, true);
  assert.equal(newAdminLogin.mfa.verified, false);
  assert.equal((await otherStaff.auth('mfa/verify', 'POST', { code: fixture.otp(otherSeed, 1) })).status, 200);

  step = 'mutual-admin-suspension-single-winner';
  const mutual = await Promise.all([
    change(staff, otherAdmin, 'suspend', 3),
    change(otherStaff, admin, 'suspend', 1)
  ]);
  assert.equal(mutual.filter(item => item.status === 200).length, 1);
  assert.ok(mutual.filter(item => item.status !== 200).every(item => [401, 403].includes(item.status)));
  const finalAdmins = await Promise.all([fixture.inspect(admin), fixture.inspect(otherAdmin)]);
  assert.equal(finalAdmins.filter(item => item.status === 'ACTIVE').length, 1);
  assert.equal(finalAdmins.filter(item => item.status === 'SUSPENDED').length, 1);
  assert.ok(finalAdmins.every(item => item.passwordOriginalMatches));
  await fixture.close();
  fixture = undefined;

  step = 'affected-f08-common-helper-and-status-version';
  reviewFixture = await createReviewFixture();
  const reviewAdmin = await reviewFixture.createOperator();
  const reviewer = createMemberAdminBrowser();
  await enroll(reviewer, reviewAdmin, reviewFixture);
  const applicant = await reviewFixture.directPending();
  const review = (await reviewFixture.inspect(applicant)).reviews[0];
  const approved = await reviewer.request('/api/admin/membership-applications/' + review.id + '/approve', 'POST', { expectedVersion: 1 });
  assert.equal(approved.status, 200);
  const applicantId = approved.body.application.applicant.id;
  const current = await reviewer.request('/api/admin/members/' + applicantId);
  assert.equal(current.body.member.status, 'ACTIVE');
  assert.equal(current.body.member.statusVersion, 2);
  const stale = await reviewer.request('/api/admin/members/' + applicantId + '/suspend', 'POST', { expectedVersion: 1, reason: 'Synthetic stale state' });
  assert.equal(stale.body.error.code, 'MEMBER_STATUS_CONFLICT');
  assert.equal((await reviewFixture.inspect(applicant)).reviews[0].version, 2);
  await reviewFixture.close();
  reviewFixture = undefined;

  console.log(JSON.stringify({
    event: 'F09_HTTP_VERIFIED', timestamp: new Date().toISOString(), target: 'test',
    literalPercentUnderscoreBackslashAndCaseInsensitive: true,
    minimumDtoScopedHmacCursorAndCsrf: true,
    selfPendingUnknownOriginDenied: true,
    memberSuspendReactivationOldSessionsRemainInvalid: true,
    reason500CodepointsAndPagedHistory: true,
    simultaneousChangeOneEvent: true,
    otherAdminMfaPreservedAndNewMfaRequired: true,
    mutualAdminSuspensionExactlyOneWinner: true,
    affectedF08HelperAndStatusVersionStaleGuard: true,
    ownCleanupAndExistingBaselinePreserved: true,
    values: 'hidden'
  }));
} catch (error) {
  console.log(JSON.stringify({
    event: 'F09_HTTP_FAILED', step,
    reason: error?.name === 'AssertionError' ? 'ASSERTION' : 'FIXTURE_OR_REQUEST',
    ...(typeof error?.actual === 'number' ? { actualStatus: error.actual } : {}),
    values: 'hidden'
  }));
  process.exitCode = 1;
} finally {
  if (fixture) await fixture.close().catch(() => {
    console.error('F09 owned fixture cleanup failed; values hidden');
    process.exitCode = 1;
  });
  if (reviewFixture) await reviewFixture.close().catch(() => {
    console.error('F09 affected review fixture cleanup failed; values hidden');
    process.exitCode = 1;
  });
}
