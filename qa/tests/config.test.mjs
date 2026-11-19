import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { QA_ROOT, TARGETS, validateTargets, validateOutput, assertQaPath, parseOptions, createRunDirectory } from '../config/targets.mjs';
import { Blocked, check, executeScope, writeResult } from '../scripts/lib/results.mjs';

// All synthetic files stay in a fresh ignored F04 directory owned by this test process.
const run = createRunDirectory();
test.after(() => rmSync(run.directory, { recursive: true, force: true }));

test('only exact QA API/web targets are accepted',
  () => {
    assert.equal(validateTargets(), TARGETS);
    assert.equal(validateTargets({ ...TARGETS }), TARGETS);
    for (const api of ['http://127.0.0.1:3000',
      'http://localhost:3001',
      'https://127.0.0.1:3001',
      'http://127.0.0.1:3001/',
      'http://u:p@127.0.0.1:3001',
      'http://127.0.0.1:3001?x=1',
      'http://127.0.0.1:3001#x',
      'http://example.com:3001']) assert.throws(() => validateTargets({ api }));
    for (const web of ['http://127.0.0.1:5173',
      'http://localhost:5174',
      'http://example.com:5174',
      'http://u:p@127.0.0.1:5174',
      'http://127.0.0.1:5174/']) assert.throws(() => validateTargets({ web }));
  });
test('unknown, repeated and malformed CLI options are rejected',
  () => {
    assert.deepEqual(parseOptions([]), {});
    assert.deepEqual(parseOptions([`--api=${TARGETS.api}`, `--web=${TARGETS.web}`]), { api: TARGETS.api, web: TARGETS.web });
    for (const args of [['--retries=1'],
    ['--api'],
    ['--db=http://127.0.0.1:15432'],
    [`--api=${TARGETS.api}`, `--api=${TARGETS.api}`],
    ['--api=http://127.0.0.1:3000']]) assert.throws(() => parseOptions(args));
  });
test('outputs cannot escape QA/F04 or overwrite existing evidence',
  () => {
    for (const path of ['/tmp/f04-test',
      join(QA_ROOT, '..', 'backend', 'result'),
      join(QA_ROOT, 'reports', 'result'),
      `${QA_ROOT}/artifacts/F04/../F04/new-test`,
      'artifacts/F04/new-test',
      join(QA_ROOT, 'artifacts', 'F04', 'nested', 'new-test'),
      run.directory]) assert.throws(() => validateOutput(path));
    assert.throws(() => createRunDirectory(run.directory));
  });
test('symlink output/temporary paths are refused',
  () => {
    const link = join(run.directory, 'link');
    symlinkSync(join(QA_ROOT, 'reports'), link, 'dir');
    assert.throws(() => assertQaPath(join(link, 'should-not-exist')));
    const directoryLink = `${run.directory}-symlink`;
    try {
      symlinkSync(run.directory, directoryLink, 'dir');
      assert.throws(() => validateOutput(directoryLink));
    }
    finally { rmSync(directoryLink); }
  });
test('passed, assertion failure and environmental blockage are distinct and sanitized',
  async () => {
    const passed = await executeScope('synthetic-success', checks => {
      check(checks, 'sample', true, true, true);
      return { synthetic: true };
    });
    const failed = await executeScope('synthetic-failure', () => { throw new Error('PRIVATE_RAW_EXCEPTION'); });
    const blocked = await executeScope('synthetic-blocked', () => { throw new Blocked('PRIVATE_RAW_ENVIRONMENT'); });
    assert.equal(passed.status, 'passed');
    assert.equal(failed.status, 'failed');
    assert.equal(blocked.status, 'blocked');
    const report = {
      runId: run.runId,
      startedAt: passed.startedAt,
      finishedAt: blocked.finishedAt,
      retries: 0,
      targets: TARGETS,
      results: [passed, failed, blocked]
    };
    const output = writeResult(run.directory, report);
    const text = readFileSync(output, 'utf8');
    assert.ok(!text.includes('PRIVATE_RAW'));
    assert.deepEqual(JSON.parse(text), report);
    assert.throws(() => writeResult(run.directory, report));
  });
test('runner rejects bad options with nonzero exit before any service call',
  () => {
    const result = spawnSync(process.execPath,
      ['scripts/run-smoke.mjs', 'all', '--retries=2'],
      { cwd: QA_ROOT, encoding: 'utf8', timeout: 6000 });
    assert.equal(result.status, 1);
    assert.equal(JSON.parse(result.stderr).reason, 'QA_CONFIGURATION_OR_OUTPUT_REJECTED');
    assert.equal(result.stdout, '');
  });
test('new modules and preserved F03 entrypoint pass syntax inspection without launching Chrome',
  () => {
    for (const path of ['scripts/f03-browser.mjs',
      'scripts/lib/cdp.mjs',
      'scripts/run-smoke.mjs',
      'tests/integration/health.test.mjs',
      'tests/e2e/status.mjs']) {
      const result = spawnSync(process.execPath, ['--check', path], { cwd: QA_ROOT, encoding: 'utf8', timeout: 6000 });
      assert.equal(result.status, 0, path);
    }
  });
