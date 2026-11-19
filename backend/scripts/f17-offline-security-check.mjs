// Additional offline attack boundaries only; never prints grants, seeds or OTPs.
import assert from 'node:assert/strict';
import { createMfaFixture, createMfaBrowser } from './f17-qa-fixture.mjs';
let fixture, step = 'arguments';
async function login(web, user) {
  assert.equal((await web.request('session')).status, 200);
  assert.equal((await web.request('login', 'POST', { email: user.email, password: user.password })).status, 200);
}
async function setup() {
  const user = await fixture.create(), web = createMfaBrowser();
  await login(web, user);
  const pending = await web.request('mfa/enrollment/start', 'POST', { password: user.password });
  assert.equal(pending.status, 200);
  const confirmed = await web.request(
    'mfa/enrollment/confirm',
    'POST',
    { enrollmentId: pending.body.enrollmentId, code: fixture.otp(pending.body.secret) }
  );
  assert.equal(confirmed.status, 200);
  return {
    user,
    web,
    codes: confirmed.body.recoveryCodes
  };
}
async function refused(work) {
  let rejected = false;
  try {
    await work();
  } catch {
    rejected = true;
  }
  assert.equal(rejected, true);
}
try {
  const args = process.argv.slice(2).filter(arg => arg !== '--');
  if (args.length !== 1 || args[0] !== 'test') throw new Error();
  fixture = await createMfaFixture();
  step = 'unapproved-grant';
  const first = await setup(), grant = await fixture.prepareOffline(first.user);
  assert.equal((await first.web.request('mfa/recover-offline', 'POST', { password: first.user.password, grant: grant.grant })).status, 401);
  step = 'approve-once';
  await fixture.approveOffline(grant.path);
  await refused(() => fixture.approveOffline(grant.path));
  step = 'cross-member-grant';
  const second = await setup();
  assert.equal((await second.web.request('mfa/recover', 'POST', { password: second.user.password, recoveryCode: second.codes[0] })).status, 200);
  assert.equal((await second.web.request('mfa/recover-offline', 'POST', { password: second.user.password, grant: grant.grant })).status, 401);
  step = 'same-grant-concurrency';
  await login(first.web, first.user);
  const results = await Promise.all([first.web.request('mfa/recover-offline', 'POST', { password: first.user.password, grant: grant.grant }), first.web.request('mfa/recover-offline', 'POST', { password: first.user.password, grant: grant.grant })]);
  assert.deepEqual(results.map(result => result.status).sort(), [200, 401]);
  assert.equal((await first.web.request('mfa/recover-offline', 'POST', { password: first.user.password, grant: grant.grant })).status, 401);
  step = 'expired-approval';
  const third = await setup(), expired = await fixture.prepareOffline(third.user);
  await fixture.expireOffline(expired.path);
  await refused(() => fixture.approveOffline(expired.path));
  step = 'expired-approved-consumption';
  const approved = await fixture.prepareOffline(third.user);
  await fixture.approveOffline(approved.path);
  await fixture.expireOffline(approved.path);
  await login(third.web, third.user);
  assert.equal((await third.web.request('mfa/recover-offline', 'POST', { password: third.user.password, grant: approved.grant })).status, 401);
  step = 'prepared-version-role-restore';
  const fourth = await setup(), stale = await fixture.prepareOffline(fourth.user);
  await fixture.change(fourth.user, { role: 'MEMBER' });
  await fixture.change(fourth.user, { role: 'SUPER_ADMIN' });
  await refused(() => fixture.approveOffline(stale.path));
  step = 'preservation-cleanup';
  assert.equal(await fixture.preserved(), true);
  const budget = await fixture.budget();
  await fixture.close();
  fixture = undefined;
  console.log(JSON.stringify({
    event: 'F17_OFFLINE_SECURITY_RESULT',
    scope: 'additional-offline-boundaries',
    attempt: 1,
    target: 'test',
    timestamp: new Date().toISOString(),
    result: {
      unapprovedGrantRejected: true,
      otherMemberGrantRejected: true,
      duplicateApprovalRejected: true,
      expiredApprovalRejected: true,
      expiredApprovedGrantRejected: true,
      restoredRoleInvalidatesPreparedApproval: true,
      concurrentGrantSingleUse: true,
      usedGrantRejected: true,
      baselinePreserved: true,
      ownRowsAndRequestFilesCleaned: true
    },
    budget,
    values: 'hidden'
  }));
} catch (error) {
  console.log(JSON.stringify({
    event: 'F17_OFFLINE_SECURITY_FAILED',
    scope: 'additional-offline-boundaries',
    attempt: 1,
    step,
    reason: error?.name === 'AssertionError' ? 'ASSERTION' : 'FIXTURE_OR_REQUEST',
    ...(typeof error?.actual === 'number' ? { actualStatus: error.actual } : {}),
    values: 'hidden'
  }));
  process.exitCode = 1;
}
finally {
  if (fixture) await fixture.close().catch(() => {
    console.error('F17 offline synthetic cleanup failed; values hidden');
    process.exitCode = 1;
  });
}
