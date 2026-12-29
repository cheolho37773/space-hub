import assert from 'node:assert/strict';
import { createSignupFixture, createSignupBrowser } from './f07-qa-fixture.mjs';
const args = process.argv.slice(2).filter(arg => arg !== '--');
let fixture, step = 'arguments';
try {
  if (args.length !== 2 || args[1] !== 'test' || !['smoke', 'budget'].includes(args[0])) throw new Error();
  fixture = await createSignupFixture();
  let result = {};
  if (args[0] === 'smoke') {
    const candidate = fixture.candidate({ department: '  ' }), web = createSignupBrowser();
    step = 'anonymous';
    assert.equal((await web.request('session')).status, 200);
    step = 'signup';
    const signup = await web.request('signup', 'POST', candidate);
    assert.equal(signup.status, 201);
    assert.deepEqual(signup.body, { status: 'PENDING', nextAction: 'LOGIN' });
    assert.equal(signup.headers.get('cache-control'), 'no-store');
    assert.equal(signup.headers.has('set-cookie'), false);
    assert.equal(web.hasSession(), false);
    step = 'database';
    const stored = await fixture.inspect(candidate);
    assert.equal(stored.status, 'PENDING');
    assert.equal(stored.role, 'MEMBER');
    for (const key of ['departmentMatches', 'credentialPresent', 'argon2id', 'passwordOriginalMatches', 'noticeEventCorrect']) assert.equal(stored[key], true);
    assert.equal(stored.departmentPresent, false);
    assert.equal(stored.sessions, 0);
    step = 'self-only';
    const login = await web.request('login', 'POST', { email: candidate.email, password: candidate.password });
    assert.equal(login.status, 200);
    assert.equal(login.body.access, 'SELF_ONLY');
    const id = login.body.user.id;
    step = 'authenticated-signup';
    const rejected = await web.request('signup', 'POST', candidate);
    assert.equal(rejected.status, 409);
    assert.equal(rejected.body.error.code, 'SIGNUP_NOT_ALLOWED');
    const session = await web.request('session');
    assert.equal(session.body.user.id, id);
    assert.equal(session.body.session.idleExpiresAt, login.body.session.idleExpiresAt);
    assert.equal((await web.request('logout', 'POST')).status, 204);
    assert.equal(await fixture.preserved(), true);
    result = {
      pendingMember: true,
      atomicCredentialEvent: true,
      noSignupSession: true,
      blankDepartmentOmitted: true,
      selfOnlyLogin: true,
      authenticatedSignupRejected: true,
      existingSessionUntouched: true,
      baselinePreserved: true
    };
  }
  const budget = await fixture.budget();
  await fixture.close();
  fixture = undefined;
  console.log(JSON.stringify({
    event: 'F07_QA_RESULT',
    target: 'test',
    command: args[0],
    result,
    budget,
    values: 'hidden'
  }));
} catch {
  console.log(JSON.stringify({
    event: 'F07_QA_FAILED',
    target: 'test-only',
    step,
    values: 'hidden'
  }));
  process.exitCode = 1;
}
finally {
  if (fixture) await fixture.close().catch(() => {
    console.error('F07 synthetic cleanup failed; values hidden');
    process.exitCode = 1;
  });
}
