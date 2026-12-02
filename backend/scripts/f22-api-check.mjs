import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createOperatingFixture } from './f22-qa-fixture.mjs';
import { BACKEND } from './settings.mjs';

// Keep synthetic proof preparation and QA execution in one approved command.
// Product MFA freshness and real authentication gates remain unchanged.
let fixture;
let child;
try {
  const attempt = process.argv[2];
  if (!['2', '3'].includes(attempt) || process.argv.length !== 3) throw new Error('INVALID_ARGUMENTS');
  fixture = await createOperatingFixture();
  child = spawn(process.execPath, [join(BACKEND, '../qa/scripts/f22-api.mjs'), attempt, fixture.manifestPath, fixture.baseUrl], {
    cwd: join(BACKEND, '../qa'), stdio: ['ignore', 'ignore', 'ignore'],
  });
  const timer = setTimeout(() => child.kill('SIGTERM'), 90000);
  let code;
  try { [code] = await once(child, 'exit'); }
  finally { clearTimeout(timer); }
  const report = JSON.parse(readFileSync(join(BACKEND, `../qa/reports/F22/api-${attempt}.json`), 'utf8'));
  console.log(JSON.stringify({ event: 'F22_API_CHECK', attempt: Number(attempt), result: report.result,
    requestCount: report.requests.length, observations: report.observations, values: 'hidden' }));
  if (code !== 0 || report.result !== 'PASS') process.exitCode = 1;
} catch {
  console.error(JSON.stringify({ event: 'F22_API_CHECK_FAILED', values: 'hidden' }));
  process.exitCode = 1;
} finally {
  if (fixture) {
    try {
      await fixture.close();
      console.log(JSON.stringify({ event: 'F22_API_CLEANUP', complete: true, values: 'hidden' }));
    } catch {
      console.error(JSON.stringify({ event: 'F22_API_CLEANUP_FAILED', manifestPath: fixture.manifestPath, values: 'hidden' }));
      process.exitCode = 1;
    }
  }
}
