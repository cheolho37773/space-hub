import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertQaPath } from '../../config/targets.mjs';

export class Blocked extends Error { }
export function check(checks,
  name,
  condition,
  expected,
  actual) {
  checks.push({ name, expected, actual, result: condition ? 'passed' : 'failed' });
  assert.ok(condition, name);
}
export async function executeScope(scope,
  run) {
  const startedAt = new Date().toISOString();
  const checks = [];
  try {
    const evidence = await run(checks);
    return { scope, startedAt, finishedAt: new Date().toISOString(), status: 'passed', checks, evidence };
  } catch (error) {
    // Exception messages/stacks may contain URL/headers/process environment. Never serialize them.
    return {
      scope,
      startedAt,
      finishedAt: new Date().toISOString(),
      status: error instanceof Blocked ? 'blocked' : 'failed',
      checks,
      reason: error instanceof Blocked ? 'QA_ENVIRONMENT_UNAVAILABLE' : 'QA_CHECK_FAILED'
    };
  }
}
export function writeResult(directory,
  report) {
  const target = assertQaPath(join(directory, 'result.json'));
  writeFileSync(target, `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
  return target;
}
