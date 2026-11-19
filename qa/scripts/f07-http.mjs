import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createSignupFixture, createSignupBrowser } from '../../backend/scripts/f07-qa-fixture.mjs';

const scope = process.argv[2] ?? 'core', results = [], fixture = await createSignupFixture();
let step = 'start';
async function scenario(name,
  run) {
  try {
    step = name;
    await run();
    results.push({ name, result: 'PASS' });
  } catch {
    results.push({ name, result: 'FAIL', step, values: 'hidden' });
    process.exitCode = 1;
  }
}
const check = value => assert.equal(Boolean(value), true);
function fixed(r) {
  check(r.headers.get('cache-control') === 'no-store');
  check(typeof r.body?.error?.code === 'string');
  check(typeof r.body?.requestId === 'string');
}
try {
  if (scope === 'core') {
    await scenario('signup-security-invalid-input-reserves-no-budget',
      async () => {
        const c = fixture.candidate(), b = createSignupBrowser();
        await b.request('session');
        const before = await fixture.budget(c);
        for (const Origin of ['null', 'http://127.0.0.1:5173', 'http://localhost:5174', 'https://evil.invalid']) {
          const r = await b.request('signup', 'POST', c, { Origin });
          check(r.status === 403 && r.body.error.code === 'ORIGIN_FORBIDDEN');
          fixed(r);
        }
        const badCsrf = await b.request('signup', 'POST', c, { 'X-CSRF-Token': 'forged' });
        check(badCsrf.status === 403 && badCsrf.body.error.code === 'CSRF_INVALID');
        const cases = [{ ...c, role: 'SUPER_ADMIN' },
        { ...c, status: 'ACTIVE' },
        { ...c, confirmation: c.password },
        { ...c, email: { '$ne': null } },
        { ...c, name: { nested: true } },
        { ...c, department: ['A'] },
        { ...c, name: 'unsafe\nvalue' },
        { ...c, noticeVersion: 'forged' },
        { ...c, password: 'a'.repeat(14) },
        { ...c, password: 'a'.repeat(129) },
        { ...c, password: 'passwordpassword' },
        { ...c, password: 'unicode-safe\ud800broken' },
        { ...c, password: 'unicode-safe\0broken' }];
        for (const body of cases) {
          const r = await b.request('signup', 'POST', body);
          check(r.status === 400);
          fixed(r);
          check(!JSON.stringify(r.body).includes(c.email) && !JSON.stringify(r.body).includes(c.password));
        }
        const after = await fixture.budget(c);
        check(before.signupIpCount === after.signupIpCount && before.signupEmailCount === after.signupEmailCount
          && before.loginIpCount === after.loginIpCount);
        check(!(await fixture.inspect(c)).created);
        check(await fixture.preserved());
      });
    await scenario('normalized-email-three-concurrent-one-atomic-set-and-email-limit',
      async () => {
        const c = fixture.candidate(), b = createSignupBrowser();
        await b.request('session');
        const before = await fixture.budget(c);
        check(before.signupIpRemaining >= 4 && Date.parse(before.resetAt) - Date.now() > 20000);
        const variants = [c,
          { ...c, email: '  ' + c.email.toUpperCase() + '  ', name: 'F07 competing synthetic name' },
          { ...c, email: c.email.toUpperCase(), name: 'F07 other synthetic name' }];
        const response = await Promise.all(variants.map(body => b.request('signup', 'POST', body)));
        check(response.filter(r => r.status === 201).length === 1
          && response.filter(r => r.status === 409 && r.body.error.code === 'SIGNUP_UNAVAILABLE').length === 2);
        check(response.every(r => r.headers.get('cache-control') === 'no-store' && !r.headers.has('set-cookie')) && !b.hasSession());
        const success = response.find(r => r.status === 201);
        check(Object.keys(success.body).sort().join(',') === 'nextAction,status' && success.body.status === 'PENDING'
          && success.body.nextAction === 'LOGIN');
        const stored = await fixture.inspect(c);
        check(stored.created && stored.status === 'PENDING' && stored.role === 'MEMBER' && stored.credentialPresent && stored.argon2id
          && stored.passwordOriginalMatches
          && stored.noticeEventCorrect
          && stored.eventCount === 1
          && stored.sessions === 0
          && !stored.departmentPresent);
        const fourth = await b.request('signup', 'POST', c);
        check(fourth.status === 429 && fourth.body.error.code === 'AUTH_RATE_LIMITED'
          && /^\d+$/.test(fourth.headers.get('retry-after') ?? ''));
        const unchanged = await fixture.inspect(c);
        check(JSON.stringify(stored) === JSON.stringify(unchanged));
        const after = await fixture.budget(c);
        check(after.signupEmailCount === 4 && after.signupIpCount === before.signupIpCount + 4
          && after.loginIpCount === before.loginIpCount);
        check(await fixture.preserved());
      });
  }
  if (scope === 'ip-limit') await scenario('signup-ip-concurrent-boundary-and-login-isolation',
    async () => {
      const budget = await fixture.budget();
      check(Date.parse(budget.resetAt) - Date.now() > 15000);
      const b = createSignupBrowser();
      await b.request('session');
      const boundaryAllowed = Math.min(2, budget.signupIpRemaining), pre = Math.max(0, budget.signupIpRemaining - 2);
      for (let i = 0; i < pre; i++) {
        const r = await b.request('signup', 'POST', fixture.candidate());
        check(r.status === 201);
      }
      const responses = await Promise.all(Array.from({ length: 4 }, () => b.request('signup', 'POST', fixture.candidate())));
      check(responses.filter(r => r.status === 201).length === boundaryAllowed
        && responses.filter(r => r.status === 429).length === 4 - boundaryAllowed);
      check(responses.filter(r => r.status === 429).every(r => r.body.error.code === 'AUTH_RATE_LIMITED' && /^\d+$/.test(r.headers.get('retry-after') ?? '')));
      const after = await fixture.budget();
      check(after.loginIpCount === budget.loginIpCount);
      const unknown = await b.request('login', 'POST', { email: 'f07.login-isolation@space-hub.invalid', password: 'synthetic-unused-password' });
      check(unknown.status === 401 && unknown.body.error.code === 'INVALID_CREDENTIALS');
      results.push({
        name: 'budget-evidence',
        result: 'PASS',
        signupInitial: budget.signupIpCount,
        preBoundaryAllowed: pre,
        concurrentAllowed: boundaryAllowed,
        concurrentBlocked: 4 - boundaryAllowed,
        resetAt: budget.resetAt,
        loginDomainUnaffected: true
      });
      check(await fixture.preserved());
    });
} finally {
  try {
    const budget = await fixture.budget();
    check(await fixture.preserved());
    await fixture.close();
    results.push({ name: 'cleanup-existing-baseline-preserved', result: 'PASS', budget });
  } catch {
    results.push({ name: 'cleanup-existing-baseline-preserved', result: 'FAIL', values: 'hidden' });
    process.exitCode = 1;
  }
}
mkdirSync(new URL('../reports/F07/', import.meta.url), { recursive: true });
const out = { scope, at: new Date().toISOString(), retry: 0, results };
writeFileSync(new URL(`../reports/F07/http-${scope}.json`, import.meta.url), JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify(out));
