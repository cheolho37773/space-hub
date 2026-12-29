import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { BACKEND, toolEnvironment } from './settings.mjs';
const commands = {
  'v11-build': { approval: 'PLAN-029 v1.1 §11 user approval 2026-11-30; build4 exactly one', maximum: 4, scope: null, executable: 'pnpm', args: ['build'] },
  'v11-journal': { approval: 'PLAN-029 v1.1 §11 user approval 2026-11-30; journal4 exactly one', maximum: 4, relevantChange: 'Delayed FS real transaction timeout and bounded orphan recovery only', scope: 'journal-parent-deletion-restart', executable: process.execPath, args: ['scripts/backend.mjs', 'test', '--test-reporter=tap', 'tests/f21-io-recovery.test.mjs'] },
  'v11-image': { approval: 'PLAN-029 v1.1 §11 user approval 2026-11-30; image2 affected deadline and actual work ownership', maximum: 2, relevantChange: 'metadata deadline and receive29s/actual Promise slot lifetime only', scope: 'settings-image-crypto', executable: process.execPath, args: ['scripts/backend.mjs', 'test', '--test-reporter=tap', 'tests/f21-lifetime.test.mjs'] },
  build: { scope: null, executable: 'pnpm', args: ['build'] },
  api: { scope: 'api-access-upload-concurrency', executable: process.execPath, args: ['scripts/backend.mjs', 'test', '--test-reporter=tap', 'tests/f21-api.test.mjs'] },
  'journal-worker': { scope: 'journal-parent-deletion-restart', relevantChange: 'Bound consecutive infrastructure failures; rerun only affected worker cases and new outage case', executable: process.execPath, args: ['scripts/backend.mjs', 'test', '--test-reporter=tap', '--test-name-pattern=real encrypted files|expired writer|same-count replacement|DB outages', 'tests/f21-journal.test.mjs'] },
  'journal-session': { scope: 'journal-parent-deletion-restart', executable: process.execPath, args: ['scripts/backend.mjs', 'test', '--test-reporter=tap', '--test-name-pattern=file I/O wait', 'tests/f21-journal.test.mjs'] },
  journal: { scope: 'journal-parent-deletion-restart', executable: process.execPath, args: ['scripts/backend.mjs', 'test', '--test-reporter=tap', 'tests/f21-journal.test.mjs'] }
};
const choice = commands[process.argv[2]];
if (!choice || process.argv.length !== 3) throw new Error('Known F21 verification scope required');
const path = '.cache/F21/verification.json';
const record = JSON.parse(readFileSync(path, 'utf8'));
const attempts = choice.scope ? record.scopes[choice.scope].attempts : record.build;
if (attempts.length >= (choice.maximum ?? 3) || attempts.at(-1)?.result?.startsWith('PASS') && choice.scope && !choice.relevantChange) throw new Error('Scope already passed or requires explicit extra approval');
const run = { attempt: attempts.length + 1, command: [choice.executable, ...choice.args].join(' '), cwd: BACKEND,
  approval: choice.approval ?? null, reason: choice.relevantChange ?? null, target: choice.scope ? 'test15433/synthetic/owned loopback ephemeral API' : 'role-local source/dist', startedAt: new Date().toISOString(), result: 'RUNNING' };
attempts.push(run);
writeFileSync(path, JSON.stringify(record, null, 2), { mode: 0o600 });
const child = spawnSync(choice.executable, choice.args, { cwd: BACKEND, env: toolEnvironment(), encoding: 'utf8', timeout: 120000 });
run.finishedAt = new Date().toISOString();
run.exitCode = child.status;
run.result = child.status === 0 ? 'PASS' : 'FAIL';
run.output = `${child.stdout ?? ''}${child.stderr ?? ''}`;
writeFileSync(path, JSON.stringify(record, null, 2), { mode: 0o600 });
process.stdout.write(run.output);
process.exitCode = child.status ?? 1;
