import { parseOptions, createRunDirectory, TARGETS } from '../config/targets.mjs';
import { executeScope, writeResult } from './lib/results.mjs';
import { integration } from '../tests/integration/health.test.mjs';
import { e2e } from '../tests/e2e/status.mjs';

const [scope, ...args] = process.argv.slice(2);
let run;
try {
  if (!['all', 'integration', 'e2e'].includes(scope)) throw new Error('QA_SCOPE_REJECTED');
  const options = parseOptions(args);
  run = createRunDirectory(options.output);
  const startedAt = new Date().toISOString();
  const results = [];
  if (scope !== 'e2e') results.push(await executeScope('integration', integration));
  if (scope !== 'integration') {
    if (results.some(result => result.status !== 'passed')) results.push({ scope: 'e2e', status: 'not-run', reason: 'QA_PREREQUISITE_FAILED', checks: [] });
    else results.push(await executeScope('e2e', checks => e2e(checks, run.directory)));
  }
  const status = results.every(result => result.status === 'passed')
    ? 'passed'
    : results.some(result => result.status === 'failed') ? 'failed' : 'blocked';
  const report = {
    runId: run.runId,
    startedAt,
    finishedAt: new Date().toISOString(),
    scope,
    targets: TARGETS,
    retries: 0,
    status,
    results
  };
  const resultPath = writeResult(run.directory, report);
  console.log(JSON.stringify({ runId: run.runId, status, scopes: results.map(({ scope, status }) => ({ scope, status })), resultPath }));
  if (status !== 'passed') process.exitCode = 1;
} catch {
  // Invalid CLI/output settings are rejected before services or artifacts are touched.
  console.error(JSON.stringify({ status: 'blocked', reason: 'QA_CONFIGURATION_OR_OUTPUT_REJECTED', ...(run ? { runId: run.runId } : {}) }));
  process.exitCode = 1;
}
