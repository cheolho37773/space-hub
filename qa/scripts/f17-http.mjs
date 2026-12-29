import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { createMfaFixture, createMfaBrowser } from '../../backend/scripts/f17-qa-fixture.mjs';
const scope = process.argv[2] ?? 'fault', results = [], fixture = await createMfaFixture();
let step = 'setup';
const check = v => assert.equal(Boolean(v), true);
function expect(r,
  status,
  code) {
  if (r.status !== status) throw Object.assign(new Error('Unexpected HTTP status'), { actualStatus: r.status, expectedStatus: status });
  if (code) check(r.body?.error?.code === code);
  check(r.headers.get('cache-control') === 'no-store');
}
async function scenario(name,
  run) {
  step = name;
  try {
    await run();
    results.push({ name, result: 'PASS' });
  } catch (e) {
    process.exitCode = 1;
    results.push({
      name,
      result: 'FAIL',
      step,
      ...(Number.isInteger(e.actualStatus) ? { actualStatus: e.actualStatus, expectedStatus: e.expectedStatus } : {}),
      reason: e.message === 'Unexpected HTTP status' ? 'HTTP_STATUS' : 'ASSERTION_OR_FIXTURE',
      values: 'hidden'
    });
  }
}
async function login(u,
  b = createMfaBrowser()) {
  expect(await b.request('session'), 200);
  expect(await b.request('login', 'POST', { email: u.email, password: u.password }), 200);
  return b;
}
async function enroll(u,
  b) {
  const start = await b.request('mfa/enrollment/start', 'POST', { password: u.password });
  expect(start, 200);
  const confirm = await b.request('mfa/enrollment/confirm',
    'POST',
    { enrollmentId: start.body.enrollmentId, code: fixture.otp(start.body.secret) });
  expect(confirm, 200);
  return { seed: start.body.secret, codes: confirm.body.recoveryCodes, auth: confirm.body.auth };
}
async function replay(snapshot,
  path,
  method = 'GET',
  body) { return createMfaBrowser().request(path, method, body, { Cookie: snapshot.cookie, 'X-CSRF-Token': snapshot.csrf }); }
try {
  if (scope === 'fault') await scenario('actual-envelope-faults-fail-closed-and-audit-persists',
    async () => {
      const u = await fixture.create(),
        b = await login(u),
        e = await enroll(u, b),
        before = await fixture.budget(u),
        original = b.snapshot();
      for (const field of ['ciphertext', 'nonce', 'tag', 'keyId', 'factorVersion']) {
        step = `fault-${field}`;
        const restore = await fixture.corruptFactor(u, field);
        try {
          const r = await b.request('mfa/reauth', 'POST', { password: u.password, code: fixture.otp(e.seed, 1) });
          expect(r, 503, 'SERVICE_NOT_READY');
          check(!r.headers.has('set-cookie'));
        } finally { await restore(); }
      }
      expect(await b.request('mfa/security'), 200);
      check(b.token() === original.cookie.split('; ').find(x => x.startsWith('sh_session_test='))?.slice(16));
      const after = await fixture.budget(u), stored = await fixture.inspect(u);
      check(after.mfaAccountCount === 5 && after.mfaIpCount === before.mfaIpCount + 5
        && stored.auditKinds.filter(x => x === 'MFA_FAILED').length >= 5);
      check(await fixture.plaintextAbsent(u, [e.seed, ...e.codes]));
    });
  if (scope === 'boundaries') {
    await scenario('pending-session-binding-expiry-and-member-version',
      async () => {
        const u = await fixture.create(),
          b = await login(u),
          other = await login(u),
          s = await b.request('mfa/enrollment/start', 'POST', { password: u.password });
        expect(s, 200);
        expect(await other.request('mfa/enrollment/confirm', 'POST', { enrollmentId: s.body.enrollmentId, code: fixture.otp(s.body.secret) }),
          409,
          'MFA_ENROLLMENT_EXPIRED');
        check((await fixture.inspect(u)).factorState === 'NONE');
        await fixture.expirePending(u);
        expect(await b.request('mfa/enrollment/confirm', 'POST', { enrollmentId: s.body.enrollmentId, code: fixture.otp(s.body.secret) }),
          409,
          'MFA_ENROLLMENT_EXPIRED');
        const next = await b.request('mfa/enrollment/start', 'POST', { password: u.password });
        expect(next, 200);
        await fixture.change(u, { role: 'MEMBER' });
        await fixture.change(u, { role: 'SUPER_ADMIN' });
        expect(await b.request('mfa/enrollment/confirm',
          'POST',
          { enrollmentId: next.body.enrollmentId, code: fixture.otp(next.body.secret) }),
          401);
        check((await fixture.inspect(u)).factorState === 'NONE');
      });
    await scenario('readonly-fresh-boundary-factor-version-and-safe-requests',
      async () => {
        const u = await fixture.create(),
          b = await login(u),
          e = await enroll(u, b),
          before = (await b.request('session')).body.session.idleExpiresAt;
        expect(await b.request('mfa/status'), 200);
        expect(await b.request('mfa/security'), 200);
        check((await b.request('session')).body.session.idleExpiresAt === before);
        const budget = await fixture.budget(u);
        expect(await b.request('mfa/enrollment/start', 'POST', { password: u.password }, { Origin: 'https://evil.invalid' }),
          403,
          'ORIGIN_FORBIDDEN');
        expect(await b.request('mfa/enrollment/start', 'POST', { password: u.password }, { 'X-CSRF-Token': 'forged' }),
          403,
          'CSRF_INVALID');
        expect(await b.request('mfa/reauth', 'POST', { password: u.password, code: { injected: true } }), 400);
        expect(await b.request('mfa/reauth', 'POST', { password: u.password, code: '000000', verified: true }), 400);
        check((await fixture.budget(u)).mfaIpCount === budget.mfaIpCount);
        await fixture.ageFresh(u);
        expect(await b.request('mfa/security'), 200);
        expect(await b.request('mfa/recovery-codes/rotate', 'POST'), 403, 'MFA_FRESH_REQUIRED');
        expect(await b.request('mfa/enrollment/start', 'POST', { password: u.password }), 403, 'MFA_FRESH_REQUIRED');
        const restore = await fixture.corruptFactor(u, 'factorVersion');
        try { expect(await b.request('mfa/security'), 403, 'MFA_REQUIRED'); } finally { await restore(); }
        expect(await b.request('mfa/security'), 200);
        check(await fixture.plaintextAbsent(u, [e.seed, ...e.codes]));
        await fixture.change(u, { password: 'F17 Synthetic changed ' + Date.now() });
        await fixture.change(u, { password: u.password });
        expect(await b.request('mfa/security'), 401);
      });
    await scenario('registration-rotation-capped-by-near-absolute-deadline',
      async () => {
        const u = await fixture.create(),
          b = await login(u),
          start = await b.request('mfa/enrollment/start', 'POST', { password: u.password });
        expect(start, 200);
        await fixture.nearAbsolute(u);
        const c = await b.request('mfa/enrollment/confirm',
          'POST',
          { enrollmentId: start.body.enrollmentId, code: fixture.otp(start.body.secret) });
        expect(c, 200);
        check(c.body.auth.session.idleExpiresAt === c.body.auth.session.absoluteExpiresAt);
        await delay(5100);
        expect(await b.request('mfa/security'), 401);
      });
  }
  if (scope === 'recovery') {
    await scenario('concurrent-code-single-use-recovery-expiry-and-restart',
      async () => {
        const u = await fixture.create(),
          setup = await login(u),
          e = await enroll(u, setup),
          a = await login(u),
          b = await login(u);
        const outcomes = await Promise.all([a.request('mfa/recover', 'POST', { password: u.password, recoveryCode: e.codes[0] }),
        b.request('mfa/recover', 'POST', { password: u.password, recoveryCode: e.codes[0] })]);
        check(outcomes.map(r => r.status).sort().join(',') === '200,401');
        const winner = outcomes[0].status === 200 ? a : b;
        check((await fixture.inspect(u)).unusedCurrentCodes === 9);
        await fixture.expireRecovery(u);
        expect(await winner.request('mfa/status'), 401);
        const fresh = await login(u);
        expect(await fresh.request('mfa/enrollment/start', 'POST', { password: u.password }), 403, 'MFA_RECOVERY_RESTRICTED');
        const restarted = await fresh.request('mfa/recover', 'POST', { password: u.password, recoveryCode: e.codes[1] });
        expect(restarted, 200);
        check(restarted.body.auth.assurance === 'RECOVERY_ONLY');
        expect(await fresh.request('mfa/reauth', 'POST', { password: u.password, code: fixture.otp(e.seed, 1) }),
          403,
          'MFA_RECOVERY_RESTRICTED');
        const next = await enroll(u, fresh), old = await login(u);
        expect(await old.request('mfa/recover', 'POST', { password: u.password, recoveryCode: e.codes[2] }), 401, 'MFA_INVALID');
        expect(await old.request('mfa/verify', 'POST', { code: fixture.otp(e.seed, 1) }), 401, 'MFA_INVALID');
        const verified = await old.request('mfa/verify', 'POST', { code: fixture.otp(next.seed, 1) });
        expect(verified, 200);
        check((await fixture.inspect(u)).unusedCurrentCodes === 10);
        check(await fixture.plaintextAbsent(u, [e.seed, ...e.codes, next.seed, ...next.codes]));
      });
    await scenario('code-generation-rotation-preserves-other-verified-session',
      async () => {
        const u = await fixture.create(), a = await login(u), e = await enroll(u, a), b = await login(u);
        expect(await b.request('mfa/verify', 'POST', { code: fixture.otp(e.seed, 1) }), 200);
        const oldA = a.snapshot(), oldB = b.snapshot();
        const rotated = await a.request('mfa/recovery-codes/rotate', 'POST');
        expect(rotated, 200);
        check(rotated.body.recoveryCodes.length === 10 && a.snapshot().cookie === oldA.cookie && b.snapshot().cookie === oldB.cookie);
        expect(await b.request('mfa/security'), 200);
        const c = await login(u);
        expect(await c.request('mfa/recover', 'POST', { password: u.password, recoveryCode: e.codes[0] }), 401, 'MFA_INVALID');
        expect(await b.request('mfa/security'), 200);
        check(await fixture.plaintextAbsent(u, [e.seed, ...e.codes, ...rotated.body.recoveryCodes]));
      });
  }
  if (scope === 'races') await scenario('reauth-member-state-role-credential-races-cannot-restore-proof',
    async () => {
      for (const kind of ['status', 'role', 'password']) {
        step = `race-${kind}`;
        const u = await fixture.create(), b = await login(u), e = await enroll(u, b), old = b.snapshot();
        const change = async () => {
          if (kind === 'status') {
            await fixture.change(u, { status: 'SUSPENDED' });
            await fixture.change(u, { status: 'ACTIVE' });
          }
          if (kind === 'role') {
            await fixture.change(u, { role: 'MEMBER' });
            await fixture.change(u, { role: 'SUPER_ADMIN' });
          }
          if (kind === 'password') {
            await fixture.change(u, { password: 'F17 changed synthetic ' + Date.now() });
            await fixture.change(u, { password: u.password });
          }
        };
        const [r] = await Promise.all([b.request('mfa/reauth', 'POST', { password: u.password, code: fixture.otp(e.seed, 1) }), change()]);
        check([200, 401].includes(r.status));
        expect(await b.request('mfa/security'), 401);
        expect(await replay(old, 'mfa/security'), 401);
      }
    });
  if (scope === 'throttle') {
    await scenario('atomic-account-five-limit-and-failure-audit',
      async () => {
        const u = await fixture.create(), b = await login(u), before = await fixture.budget(u);
        const r = await Promise.all(Array.from({ length: 8 }, () => b.request('mfa/verify', 'POST', { code: '000000' })));
        check(r.filter(x => x.status === 403 && x.body.error.code === 'MFA_REQUIRED').length === 5
          && r.filter(x => x.status === 429).length === 3);
        check(r.filter(x => x.status === 429).every(x => /^\d+$/.test(x.headers.get('retry-after') ?? '')));
        const after = await fixture.budget(u), stored = await fixture.inspect(u);
        check(after.mfaAccountCount === 6 && after.mfaIpCount === before.mfaIpCount + 8
          && stored.auditKinds.filter(x => x === 'MFA_FAILED').length === 8);
      });
    await scenario('mfa-ip-concurrent-boundary-with-separate-account-budgets',
      async () => {
        const before = await fixture.budget();
        check(Date.parse(before.resetAt) - Date.now() > 30000 && before.mfaIpRemaining >= 2);
        const pre = before.mfaIpRemaining - 2;
        let b;
        for (let i = 0; i < pre; i++) {
          if (i % 4 === 0) b = await login(await fixture.create());
          expect(await b.request('mfa/verify', 'POST', { code: '000000' }), 403, 'MFA_REQUIRED');
        }
        const browsers = [];
        for (let i = 0; i < 4; i++)browsers.push(await login(await fixture.create()));
        const r = await Promise.all(browsers.map(c => c.request('mfa/verify', 'POST', { code: '000000' })));
        check(r.filter(x => x.status === 403).length === 2 && r.filter(x => x.status === 429).length === 2);
        results.push({
          name: 'ip-budget-evidence',
          result: 'PASS',
          initialCount: before.mfaIpCount,
          preBoundary: pre,
          concurrentAllowed: 2,
          concurrentBlocked: 2,
          resetAt: before.resetAt
        });
      });
  }
} finally {
  try {
    check(await fixture.preserved());
    const budget = await fixture.budget();
    await fixture.close();
    results.push({ name: 'synthetic-cleanup-preservation', result: 'PASS', budget });
  } catch {
    process.exitCode = 1;
    results.push({ name: 'synthetic-cleanup-preservation', result: 'FAIL', values: 'hidden' });
  }
}
mkdirSync(new URL('../reports/F17/', import.meta.url), { recursive: true });
const out = { scope, at: new Date().toISOString(), retry: 0, results };
writeFileSync(new URL(`../reports/F17/http-${scope}.json`, import.meta.url), JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify(out));
