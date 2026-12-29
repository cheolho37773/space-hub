import assert from 'node:assert/strict';
import { createReviewFixture, createReviewBrowser } from './f08-qa-fixture.mjs';

let fixture;
let step = 'arguments';

async function login(web, user) {
  assert.equal((await web.auth('session')).status, 200);
  const result = await web.auth('login', 'POST', { email: user.email, password: user.password });
  assert.equal(result.status, 200);
  return result.body;
}

async function operator(web, user) {
  await login(web, user);
  const pending = await web.auth('mfa/enrollment/start', 'POST', { password: user.password });
  assert.equal(pending.status, 200);
  const confirmed = await web.auth('mfa/enrollment/confirm', 'POST', {
    enrollmentId: pending.body.enrollmentId,
    code: fixture.otp(pending.body.secret)
  });
  assert.equal(confirmed.status, 200);
}

try {
  const args = process.argv.slice(2).filter(value => value !== '--');
  if (args.length !== 2 || args[1] !== 'test' || !['smoke', 'budget'].includes(args[0])) throw new Error();
  fixture = await createReviewFixture();
  let result = {};
  if (args[0] === 'smoke') {
    step = 'operator-fixture-mfa';
    const admin = await fixture.createOperator();
    const staff = createReviewBrowser();
    await operator(staff, admin);

    step = 'actual-signup';
    const candidate = await fixture.candidate({ department: ' Original department ' });
    const member = createReviewBrowser();
    await member.auth('session');
    assert.equal((await member.auth('signup', 'POST', candidate)).status, 201);
    const initial = await fixture.inspect(candidate);
    assert.equal(initial.memberStatus, 'PENDING');
    assert.equal(initial.memberRole, 'MEMBER');
    assert.equal(initial.passwordOriginalMatches, true);
    assert.equal(initial.originalMemberEventCount, 1);
    assert.deepEqual(initial.reviewEventKinds, ['SUBMITTED']);
    assert.equal(initial.reviews.length, 1);
    const id = initial.reviews[0].id;

    step = 'self-and-admin-list';
    await login(member, candidate);
    assert.equal((await member.request('/api/admin/membership-applications')).status, 403);
    const list = await staff.request('/api/admin/membership-applications');
    assert.equal(list.status, 200);
    assert.ok(list.body.items.some(item => item.id === id));
    assert.equal((await member.request('/api/membership/application')).body.current.id, id);

    step = 'reject-reason-session-revocation';
    const reason = '<synthetic>\nPlease revise the synthetic profile.';
    const rejected = await staff.request('/api/admin/membership-applications/' + id + '/reject', 'POST', {
      expectedVersion: 1, reason: reason.replace(/\n/g, '\r\n')
    });
    assert.equal(rejected.status, 200);
    assert.equal(rejected.body.memberStatus, 'REJECTED');
    assert.equal((await member.auth('me')).status, 401);
    await login(member, candidate);
    const self = await member.request('/api/membership/application');
    assert.equal(self.body.current.rejectionReason, reason);
    assert.equal(Object.hasOwn(self.body.current, 'reviewer'), false);
    assert.equal(Object.hasOwn(self.body.current, 'applicant'), false);
    const rejectedList = await staff.request('/api/admin/membership-applications?status=REJECTED');
    assert.equal(rejectedList.body.items.find(item => item.id === id).rejectionReason, null);
    assert.equal((await staff.request('/api/admin/membership-applications/' + id)).body.application.rejectionReason, reason);

    step = 'resubmit-profile-only';
    const submitted = await member.request('/api/membership/application/resubmit', 'POST', {
      applicationId: id, expectedVersion: 2, name: 'Updated synthetic applicant', department: ''
    });
    assert.equal(submitted.status, 200);
    assert.equal(submitted.body.round, 2);
    assert.equal(submitted.body.nextAction, 'LOGIN');
    assert.ok(submitted.headers.getSetCookie().some(value => value.startsWith('sh_session_test=;')));
    await login(member, candidate);
    const latest = await member.request('/api/membership/application');
    assert.equal(latest.body.current.round, 2);
    assert.equal(latest.body.current.snapshot.department, null);
    const history = await member.request('/api/membership/application/history');
    assert.equal(history.body.items.length, 2);
    assert.equal(history.body.items.find(item => item.id === id).rejectionReason, reason);
    assert.equal(history.body.items.find(item => item.id === id).snapshot.name, candidate.name);

    step = 'approve-new-round';
    const approved = await staff.request('/api/admin/membership-applications/' + latest.body.current.id + '/approve', 'POST', { expectedVersion: 1 });
    assert.equal(approved.status, 200);
    assert.equal(approved.body.memberStatus, 'ACTIVE');
    assert.equal((await member.auth('me')).status, 401);
    const active = await login(member, candidate);
    assert.equal(active.user.status, 'ACTIVE');
    assert.equal(active.access, 'MEMBER');
    const stale = await staff.request('/api/admin/membership-applications/' + id + '/approve', 'POST', { expectedVersion: 2 });
    assert.equal(stale.status, 409);

    step = 'concurrent-one-decision';
    const other = await fixture.directPending();
    const otherState = await fixture.inspect(other);
    const otherId = otherState.reviews[0].id;
    const outcomes = await Promise.all([
      staff.request('/api/admin/membership-applications/' + otherId + '/approve', 'POST', { expectedVersion: 1 }),
      staff.request('/api/admin/membership-applications/' + otherId + '/reject', 'POST', { expectedVersion: 1, reason: 'Synthetic alternate decision' })
    ]);
    assert.deepEqual(outcomes.map(item => item.status).sort(), [200, 409]);
    const final = await fixture.inspect(other);
    assert.equal(final.reviews[0].version, 2);
    assert.equal(final.reviewEventKinds.length, 2);
    const stable = await fixture.inspect(candidate);
    assert.equal(stable.passwordOriginalMatches, true);
    assert.equal(stable.originalMemberEventCount, 1);
    result = {
      signupAtomicReviewAndEvents: true, normalMemberAdminDenied: true, mfaAdminListDetail: true,
      listReasonRedacted: true, selfDtoNoReviewer: true, rejectionReasonAndSessionRevocation: true,
      resubmitNewRoundProfileOnly: true, oldSnapshotAndReasonPreserved: true,
      approvalReloginActive: true, staleDecisionConflict: true, simultaneousDecisionSingleWinner: true
    };
  }
  const budget = await fixture.budget();
  await fixture.close();
  fixture = undefined;
  console.log(JSON.stringify({
    event: 'F08_QA_RESULT', target: 'test', command: args[0], timestamp: new Date().toISOString(),
    result, budget, ownFixturesCleanedAndBaselinePreserved: true, values: 'hidden'
  }));
} catch (error) {
  console.log(JSON.stringify({
    event: 'F08_QA_FAILED', step, reason: error?.name === 'AssertionError' ? 'ASSERTION' : 'FIXTURE_OR_REQUEST',
    ...(typeof error?.actual === 'number' ? { actualStatus: error.actual } : {}), values: 'hidden'
  }));
  process.exitCode = 1;
} finally {
  if (fixture) await fixture.close().catch(() => {
    console.error('F08 own synthetic cleanup failed; values hidden');
    process.exitCode = 1;
  });
}
