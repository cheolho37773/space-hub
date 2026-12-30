// Runs qa/acceptance/demo-acceptance.mjs against disposable containers. Usage: node qa/scripts/demo-acceptance-selftest.mjs [--backend <image>] [--frontend <image>]
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pause, until } from './lib/b7-containers.mjs';
import { createB9 } from './lib/b9-env.mjs';

const arg = (name, fallback) => { const at = process.argv.indexOf(`--${name}`); return at > 0 ? process.argv[at + 1] : fallback; };
const frontend = arg('frontend', 'space-hub-frontend:b9');
const env = createB9(arg('backend', 'space-hub-backend:b9'));
const { live, demo } = env.sides;
const job = { DATABASE_URL: demo.ownerUrl, APP_PROFILE: 'demo' };
const work = mkdtempSync(join(tmpdir(), 'space-hub-demo-selftest-'));
const leftovers = () => readdirSync(tmpdir()).filter(name => name.startsWith('space-hub-demo-check-')).length;
let output = '';

function run(args, onWait) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, ['qa/acceptance/demo-acceptance.mjs', ...args]);
    let text = '', waiting = false;
    for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => {
      text += chunk;
      if (!waiting && text.includes('대기  ')) { waiting = true; onWait?.(); }
    });
    child.on('close', code => { output += text; process.stdout.write(text); resolve({ code, text }); });
  });
}

try {
  env.network();
  await Promise.all([env.startDatabase(live), env.startDatabase(demo)]);
  assert.equal(env.job('dist/scripts/prod-migrate.js', { DATABASE_URL: live.ownerUrl }).status, 0);
  assert.equal(env.job('dist/scripts/demo-migrate.js', job).status, 0);
  await Promise.all([env.startApi(live), env.startApi(demo)]);
  const demoBase = await env.startIngress(demo, frontend, work), liveBase = await env.startIngress(live, frontend, work);
  await pause(1500);
  const before = leftovers();
  const reset = () => { void env.jobAsync('dist/scripts/demo-reset.js', job).then(result => { if (result.status !== 0) console.error('reset job', result.status); }); };

  console.log('--- wrong use and the live service are refused without writing');
  assert.equal((await run(['api'])).code, 2);
  assert.equal((await run(['api', '--base', 'https://space-hub-demo.jsnspace.com'])).code, 2);
  assert.equal((await run(['api', '--base', liveBase, '--host', 'space-hub.jsnspace.com'])).code, 2);
  assert.equal(env.sql(live, 'SELECT count(*) FROM app.users'), '0');

  console.log('--- no reset while waiting is reported as unverified, not as a pass');
  const none = await run(['api', '--base', demoBase, '--wait-minutes', '0']);
  assert.equal(none.code, 3);
  assert.ok(none.text.includes('통과 4, 실패 0, 확인 불가 1'));

  console.log('--- full runs');
  const api = await run(['api', '--base', demoBase, '--wait-minutes', '3'], reset);
  assert.equal(api.code, 0);
  assert.ok(api.text.includes('통과 5, 실패 0'));
  const browser = await run(['browser', '--base', demoBase, '--wait-minutes', '3'], reset);
  assert.equal(browser.code, 0);
  assert.ok(browser.text.includes('통과 5, 실패 0'));

  assert.equal(/example\.invalid|sh_session|게스트 \d/.test(output), false, 'output shows an account or cookie');
  assert.equal(env.run.leaks(output), false);
  assert.equal(leftovers(), before, 'temporary browser files left');
  // The platform turns the retention cleanup on for the demo; its first run comes one minute after the start.
  await until('RETENTION', () => /"event":"RETENTION_CLEANUP"/.test(env.logs(demo)), 90);
  assert.equal(env.logs(demo).includes('RETENTION_CLEANUP_FAILED'), false);
  console.log('SELFTEST PASSED');
} catch (error) {
  console.error('SELFTEST FAILED:', env.run.scrub(error?.message ?? String(error)));
  process.exitCode = 1;
} finally {
  env.run.cleanup();
  rmSync(work, { recursive: true, force: true });
  console.log('leftovers:', env.run.leftovers());
}
