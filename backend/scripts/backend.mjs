import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND, loadTargetEnv, toolEnvironment } from './settings.mjs';
import { loadPhotoSettings } from './photo-settings.mjs';
import { loadAuthSettings } from './auth-settings.mjs';
import { loadGoogleSettings } from './google-settings.mjs';
import { loadMfaSettings } from './mfa-settings.mjs';
import { loadSlackSettings } from './slack-settings.mjs';

const args = process.argv.slice(2).filter(a => a !== '--');
const [command, target = 'dev'] = args;
const bin = name => join(BACKEND, 'node_modules/.bin', name);
// test:unit = dist unit tests + DB-free .mjs; excludes real-DB/private-env tests (see backend/CLAUDE.md).
const EXCLUDED = new Set(['database.test.js']);
const UNIT_MJS = [
  'bootstrap-local-settings.test.mjs',
  'f05-settings.test.mjs',
  'f17-settings.test.mjs',
  'f22-db.test.mjs',
  'f26-service.test.mjs',
  'f29-service.test.mjs',
  'b4-service.test.mjs',
  'b5-service.test.mjs',
  'b6-service.test.mjs',
  'b7b-photo-s3.test.mjs',
  'b7c-jobs.test.mjs',
  'f27-query-context.test.mjs'
];
const unitTests = () => [
  ...readdirSync(join(BACKEND, 'dist/tests')).filter(name => name.endsWith('.test.js') && !EXCLUDED.has(name)).sort().map(name => join(BACKEND, 'dist/tests', name)),
  ...UNIT_MJS.map(name => join(BACKEND, 'tests', name))
];
let file, childArgs, env;
try {
  env = toolEnvironment();
  switch (command) {
    case 'install': file = 'pnpm'; childArgs = ['install', '--reporter', 'append-only']; break;
    case 'engines': file = 'pnpm'; childArgs = ['--config.ignore-scripts=false', 'rebuild', '@prisma/engines']; break;
    case 'typecheck': file = bin('tsc'); childArgs = ['--noEmit']; break;
    case 'build': file = bin('tsc'); childArgs = []; break;
    case 'test': file = process.execPath; childArgs = ['--test', '--test-concurrency=1', ...(args.slice(1).length
      ? args.slice(1)
      : readdirSync(join(BACKEND, 'dist/tests')).filter(name => name.endsWith('.test.js')).sort().map(name => join(BACKEND, 'dist/tests', name)))]; break;
    case 'test-unit': file = process.execPath; childArgs = ['--test', '--test-concurrency=1', ...unitTests()]; break;
    case 'start': case 'debug': case 'watch': case 'seed':
      env = toolEnvironment(loadTargetEnv('app', target));
      if (command !== 'seed') {
        loadAuthSettings(target);
        loadMfaSettings(target);
        loadGoogleSettings(target);
        loadSlackSettings(target);
        loadPhotoSettings(target);

      } // Validate conflicts before sanitizing the child environment.
      if (command === 'watch') {
        file = bin('nest');
        childArgs = ['start', '--watch'];

      }
      else {
        file = process.execPath;
        childArgs = [...(command === 'debug' ? ['--inspect=127.0.0.1:9229'] : []), join(BACKEND, command === 'seed' ? 'dist/prisma/seed.js' : 'dist/src/main.js')];

      }
      break;
    default: throw new Error('Unknown backend command');
  }
  const grouped = process.platform !== 'win32';
  const child = spawn(file, childArgs, {
    cwd: BACKEND,
    env,
    stdio: 'inherit',
    detached: grouped
  });
  let stopping = false;
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {
    if (!stopping) {
      stopping = true;
      try {
        if (grouped && typeof child.pid === 'number') process.kill(-child.pid, signal); else child.kill(signal);

      } catch { /* Child already exited. */ }
    }
  });
  child.on('error', () => {
    console.error('Backend command could not start; credentials hidden');
    process.exitCode = 1;

  });
  child.on('exit', (code, signal) => {
    process.exitCode = stopping && (signal === 'SIGINT' || signal === 'SIGTERM') ? 0 : code ?? (signal ? 1 : 0);

  });
} catch (error) {
  console.error(error.code ? `Backend command failed (${error.code}); values hidden` : error.message);
  process.exitCode = 1;
}
