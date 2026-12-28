// B8 release check, part 1: core flow in a browser (A), direct server requests for AC-S01..S10/S13 (B), leftovers (C), browser extras (X).
// Usage: node qa/scripts/b8-release-check.mjs [--backend img] [--frontend img] [--phase A,B,C,X] [--hold] [--attach]
//   --hold    leave the environment running and write .cache/runs/B8/hold-state.json (mode 600) for the screen survey
//   phases: A core flow, B security, C leftovers, X browser extras, S seed data only (fixture building, members, reservations)
//   --attach  reuse the environment of a previous --hold / b8-env-up run (API-onboarded dev admin, UI resumes with a login)
// Everything runs in disposable space-hub-b8-* containers. Synthetic data, random credentials, nothing external is called.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { LOG_DIR, ROOT, attachEnvironment, startEnvironment, writeHoldState, fakeMessages, hex, key43, shutdown } from './lib/b8-env.mjs';
import * as api from './lib/b8-api.mjs';
import { makeRunner, expectError, expectOk } from './lib/b8-checks.mjs';
import { buildFixture } from './lib/b8-fixture.mjs';
import { openBrowser, flowSteps, runSteps, compareWithDatabase } from './lib/b8-flow.mjs';
import * as s1 from './lib/b8-security.mjs';
import * as s2 from './lib/b8-security2.mjs';
import * as lo from './lib/b8-leftovers.mjs';
import * as ex from './lib/b8-extras.mjs';

const arg = (name, fallback) => { const at = process.argv.indexOf(`--${name}`); return at > 0 ? process.argv[at + 1] : fallback; };
const flag = name => process.argv.includes(`--${name}`);
const phases = new Set(arg('phase', 'A,B,C,X').split(','));
const log = text => console.log(`[${new Date().toISOString().slice(11, 19)}] ${text}`);
mkdirSync(LOG_DIR, { recursive: true });
const artifacts = join(ROOT, 'qa/artifacts/B8');
let env, exitCode = 0;

try {
  env = flag('attach') ? attachEnvironment() : await startEnvironment({ backend: arg('backend', 'space-hub-backend:b8'), frontend: arg('frontend', 'space-hub-frontend:b8'), log });
  const R = makeRunner(env, 'B8');
  let admin;
  const data = {};
  if (flag('attach')) {
    admin = JSON.parse(readFileSync(join(LOG_DIR, 'data-dev.json'), 'utf8'));
    admin.mfaState = { lastStep: Math.floor(Date.now() / 30000) };
    data.resume = true;
  } else {
    admin = api.newAdmin(env);
    api.bootstrap(env, admin);
    // C-REISSUE: an old administrator session after BOOTSTRAP_REISSUE (password changed, MFA not enrolled)
    await R.check('C-REISSUE', 'old administrator session gets 401 after BOOTSTRAP_REISSUE=true (password already changed, MFA not enrolled); old password dead; new temporary password works and forces a change', async () => {
      const oldPw = `Synth-${hex(10)}-old`; env.run.remember(oldPw);
      const first = env.web(api.nextIp());
      expectOk(await api.login(first, admin.email, admin.temp), 'temporary login');
      expectOk(await first.request('auth/password/change', 'POST', { currentPassword: admin.temp, newPassword: oldPw, newPasswordConfirmation: oldPw }), 'change');
      const session = env.web(api.nextIp());
      expectOk(await api.login(session, admin.email, oldPw), 'login with the changed password');
      expectOk(await session.request('auth/me'), 'session alive before the reissue');
      const before = env.ownerSql(`SELECT count(*) FROM app.sessions WHERE "revokedAt" IS NULL`).trim();
      admin.temp = env.run.remember(key43());
      const reissue = api.bootstrap(env, admin, true);
      assert.equal(reissue.code, 'REISSUED');
      expectError(await session.request('auth/me'), 401, null, 'old session after reissue');
      expectError(await api.login(env.web(api.nextIp()), admin.email, oldPw), 401, 'INVALID_CREDENTIALS', 'old password');
      const fresh = env.web(api.nextIp());
      expectOk(await api.login(fresh, admin.email, admin.temp), 'new temporary password');
      expectError(await fresh.request('admin/buildings'), 403, 'PASSWORD_CHANGE_REQUIRED', 'temporary session limited');
      return `active sessions before ${before}, after ${env.ownerSql(`SELECT count(*) FROM app.sessions WHERE "revokedAt" IS NULL`).trim()}`;
    });
    admin.pw = `Synth-${hex(10)}-adm`; env.run.remember(admin.pw);
  }
  data.admin = admin;
  data.imagePath = join(LOG_DIR, 'room-b8.jpg');
  if (!existsSync(data.imagePath)) {
    const { dockerRun } = await import('./lib/b7-containers.mjs');
    writeFileSync(data.imagePath, Buffer.from(dockerRun(['run', '--rm', '--entrypoint', 'node', env.backend, '-e', `require('sharp')({create:{width:800,height:600,channels:3,noise:{type:'gaussian',mean:128,sigma:50}}}).jpeg({quality:85}).toBuffer().then(b=>process.stdout.write(b.toString('base64')))`]).stdout, 'base64'));
  }
  const person = label => api.person(env, label);
  Object.assign(data, { building: { name: `UI-${hex(2)}`, floor: '1F', meeting: `MR-${hex(2)}`, counsel: `CR-${hex(2)}` }, memberA: person('ma'), memberB: { ...person('mb'), name2: `Qa mb renamed ${hex(2)}` },
    blockReason: `QA maintenance ${hex(3)}`, forceReason: `QA forced cancel ${hex(3)}`, rejectReason: `QA reject reason ${hex(3)}`, day: api.seoulDay(4), title: `UI booking ${hex(3)}`, guest: { name: `Guest ${hex(3)}`, affiliation: `Org ${hex(2)}` } });
  env.run.remember(data.memberB.name2, 'personal'); for (const v of [data.guest.name, data.guest.affiliation, data.title]) env.run.remember(v, 'personal');

  // ===================== A: core flow ====================================================================================
  if (phases.has('A')) {
    log('phase A: browser flow');
    const opts = { port: env.edgePort, fakePort: env.fakePort, spki: env.SPKI ?? env.spki };
    const ui = await openBrowser({ ...opts, artifacts: join(artifacts, 'admin') });
    const mA = await openBrowser({ ...opts, artifacts: join(artifacts, 'ma') });
    const mB = await openBrowser({ ...opts, artifacts: join(artifacts, 'mb') });
    const steps = flowSteps({ ui, mA, mB, env, data });
    const outcome = await runSteps(steps, (name, status, detail) => R.record('A-UI', name, status, detail), { ui, others: [['memberA', mA], ['memberB', mB]] });
    const problems = { csp: [...ui.problems.csp, ...mA.problems.csp, ...mB.problems.csp], exceptions: [...ui.problems.exceptions, ...mA.problems.exceptions, ...mB.problems.exceptions],
      console: [...ui.problems.console, ...mA.problems.console, ...mB.problems.console], network: [...ui.problems.network, ...mA.problems.network, ...mB.problems.network] };
    R.record('A-UI', 'browser health over the whole flow: CSP violations, uncaught exceptions, console errors, failed requests', problems.csp.length + problems.exceptions.length + problems.console.length === 0 ? 'PASS' : 'FAIL',
      `csp ${problems.csp.length}, exceptions ${problems.exceptions.length}, console errors ${problems.console.length}, failed requests ${problems.network.length}: ${[...new Set(problems.network)].slice(0, 8).join(' ; ')}`);
    R.record('A-UI', 'time-conflict screen: submitting a slot that was taken meanwhile shows a conflict message', data.conflictSeen ? 'PASS' : 'FAIL', data.conflictSeen ? `"${(data.conflictText ?? '').slice(0, 120)}"` : 'no conflict wording on screen after the lost race');
    await ui.shot('admin-last'); await mA.shot('member-a-last'); await mB.shot('member-b-last');
    await ui.close(); await mA.close(); await mB.close();
    if (outcome.ok) await compareWithDatabase(env, R, data, fakeMessages);
    else R.unverified('A-DB', 'database comparison', `skipped: UI flow stopped at step ${outcome.failedAt}`);
  }
  admin.mfaState.lastStep = Math.floor(Date.now() / 30000);
  if (!admin.mfaSecret) { R.unverified('B/C/X', 'all API phases', 'administrator MFA secret not captured (UI onboarding failed)'); throw new Error('NO_ADMIN'); }

  // ===================== B, C: direct requests, leftovers =================================================================
  let adm = null, fx = null;
  const prepare = async () => {
    if (fx) return;
    api.resetThrottles(env);
    adm = await api.adminSession(env, admin);
    fx = await buildFixture(env, adm, 'fx');
    for (const value of ['Visitor One', 'Visitors Inc']) env.run.remember(value, 'personal');
    await new Promise(r => setTimeout(r, 6000));
  };
  if (phases.has('S')) { log('phase S: seed data for the screen survey'); await prepare(); }
  if (phases.has('B')) {
    log('phase B: security');
    await prepare();
    for (const [mod, name] of [[s1, 's01'], [s1, 's02'], [s1, 's03'], [s1, 's04'], [s1, 's05'], [s2, 's06'], [s2, 's07'], [s2, 's08'], [s2, 's10'], [s2, 's13'], [s2, 'concurrency']]) {
      api.resetThrottles(env);
      await api.reauth(adm, admin);
      try { await mod[name](env, R, fx, adm, admin); } catch (error) { R.record(name.toUpperCase(), 'phase aborted', 'FAIL', String(error?.message ?? error).slice(0, 300)); }
    }
  }
  if (phases.has('C')) {
    log('phase C: leftovers');
    await prepare();
    api.resetThrottles(env);
    for (const name of ['googleRoundTrip', 'inProgress', 'mfaFreshness']) {
      try { await lo[name](env, R, fx, adm, admin); } catch (error) { R.record(name, 'phase aborted', 'FAIL', String(error?.message ?? error).slice(0, 300)); }
      api.resetThrottles(env);
    }
  }
  if (phases.has('X')) {
    log('phase X: browser extras (account switch, XSS rendering, storage, screens)');
    await prepare();
    api.resetThrottles(env);
    await api.reauth(adm, admin);
    try { await ex.browserExtras(env, R, fx, adm, admin, { port: env.edgePort, fakePort: env.fakePort, spki: env.SPKI ?? env.spki, artifacts }); } catch (error) { R.record('X', 'phase aborted', 'FAIL', String(error?.message ?? error).slice(0, 300)); }
  }
  if (flag('hold')) log('hold state: ' + writeHoldState(env, { admin: { email: admin.email, pw: admin.pw, mfaSecret: admin.mfaSecret }, building: data.building, fixtureBuilding: fx?.building,
    members: Object.fromEntries([['A', data.memberA], ['B', data.memberB], ...(fx ? ['m1', 'm2', 'm3'].map(key => [key, fx[key]]) : [])].map(([key, who]) => [key, { email: who.email, name: who.name, password: who.password }])) }));

  const rows = R.results;
  const tally = {};
  for (const row of rows) { const key = row.id.split('-')[0].slice(0, 6) + ':' + row.status; tally[key] = (tally[key] ?? 0) + 1; }
  console.log('\nTALLY ' + JSON.stringify(tally));
  console.log('FAIL ' + rows.filter(row => row.status === 'FAIL').map(row => `${row.id} ${row.name.slice(0, 60)}`).join('\n     '));
  if (rows.some(row => row.status === 'FAIL')) exitCode = 1;
} catch (error) {
  console.error('ABORT', String(error?.stack ?? error).slice(0, 600));
  exitCode = 2;
} finally {
  if (env && !flag('hold') && !flag('attach')) { const left = await shutdown(env, { keep: false }); console.log('cleanup leftovers: ' + left); }
}
process.exit(exitCode);
