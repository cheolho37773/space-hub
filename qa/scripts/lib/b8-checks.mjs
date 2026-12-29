// Tiny check runner for B8: every check is recorded as PASS / FAIL / UNVERIFIED in results.jsonl (secrets scrubbed).
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { LOG_DIR } from './b8-env.mjs';

export function makeRunner(env, phase) {
  const results = [];
  const record = (id, name, status, detail = '') => {
    const row = { phase, id, name, status, detail: env.run.scrub(String(detail)).slice(0, 400) };
    results.push(row);
    appendFileSync(join(LOG_DIR, 'results.jsonl'), JSON.stringify(row) + '\n');
    console.log(`${status.padEnd(10)} ${id} ${name}${row.detail ? '  -- ' + row.detail.slice(0, 160) : ''}`);
  };
  return {
    results, record,
    async check(id, name, fn) {
      try { const detail = await fn(); record(id, name, 'PASS', detail ?? ''); return true; }
      catch (error) { record(id, name, 'FAIL', String(error?.message ?? error).replace(/\s+/g, ' ').slice(0, 260) + ' @' + String(error?.stack ?? '').split('\n').find(line => /b8-/.test(line))?.replace(/.*\//, '')); return false; }
    },
    unverified: (id, name, why) => record(id, name, 'UNVERIFIED', why)
  };
}
// Exact status and error code. The error body shape is { error: { code } }.
export function expectError(response, status, code, label = '') {
  const actual = `${response.status} ${response.code ?? response.body?.error?.code ?? ''}`;
  if (response.status !== status || (code && (response.code ?? response.body?.error?.code) !== code)) throw new Error(`${label} expected ${status} ${code ?? ''}, got ${actual}`);
}
export function expectOk(response, label = '', statuses = [200, 201, 204]) {
  if (!statuses.includes(response.status)) throw new Error(`${label} expected 2xx, got ${response.status} ${response.code ?? ''} ${JSON.stringify(response.body ?? '').slice(0, 120)}`);
}
