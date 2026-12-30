import { spawn as nodeSpawn, type SpawnOptions, type ChildProcess } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JobExit, ownerDatabaseConfig, type JobContext, type JobEnv, type JobProfile, type JobResult } from './job-runtime.js';

export type Spawn = (command: string, args: string[], options: SpawnOptions) => ChildProcess;

const MIGRATION_NAME = /\b(\d{14}_[a-z0-9_]+)\b/;
// Fixed Prisma error numbers (P3009 and similar) are safe to print; the message text is not.
const PRISMA_CODE = /(?<![A-Z0-9])(P\d{4})(?!\d)/;
// Colour codes end in a letter that would hide the word boundary before a code or name.
const ANSI = /\u001b\[[0-9;]*[A-Za-z]/g;

// Minimal environment: Prisma writes only under /tmp and never reaches the network.
export function migrationEnvironment(env: JobEnv): NodeJS.ProcessEnv {
  return {
    PATH: env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
    NODE_ENV: 'production',
    DATABASE_URL: env.DATABASE_URL,
    HOME: '/tmp',
    TMPDIR: '/tmp',
    TMP: '/tmp',
    TEMP: '/tmp',
    XDG_CACHE_HOME: '/tmp/.cache',
    XDG_DATA_HOME: '/tmp/.local/share',
    XDG_CONFIG_HOME: '/tmp/.config',
    NPM_CONFIG_CACHE: '/tmp/.npm',
    CHECKPOINT_DISABLE: '1',
    PRISMA_HIDE_UPDATE_MESSAGE: '1',
    NO_UPDATE_NOTIFIER: '1',
    NO_COLOR: '1'
  };
}

// Compiled to dist/src/jobs, so the directory with package.json, prisma.config.ts and prisma/ is three levels up.
export function backendRoot(): string {
  return join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
}

function prismaCli(root: string): string {
  const require = createRequire(join(root, 'package.json'));
  const manifest = require('prisma/package.json') as { bin: string | Record<string, string> };
  const bin = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin.prisma;
  return join(dirname(require.resolve('prisma/package.json')), bin!);
}

// Only `prisma migrate deploy` runs. The DATABASE_URL is checked first; the child output is reduced to migration names.
export async function runMigrate(
  env: JobEnv,
  context: JobContext,
  options: { spawn?: Spawn; root?: string; cli?: string; profile?: JobProfile } = {}
): Promise<JobResult> {
  ownerDatabaseConfig(env, options.profile);
  const root = options.root ?? backendRoot();
  const spawn = options.spawn ?? nodeSpawn;
  const cli = options.cli ?? prismaCli(root);
  const names: string[] = [];
  const failed = new Set<string>();
  let prismaCode: string | undefined;
  console.log(JSON.stringify({ step: 'migrate-deploy', state: 'started' }));
  const status = await new Promise<number>((resolve, reject) => {
    const child = spawn(process.execPath, [cli, 'migrate', 'deploy'], { cwd: root, env: migrationEnvironment(env), stdio: ['ignore', 'pipe', 'pipe'] });
    context.child = child;
    let buffer = '';
    const collect = (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const name = MIGRATION_NAME.exec(line.replace(ANSI, ''))?.[1];
        if (name && !names.includes(name)) names.push(name);
      }
    };
    child.stdout?.on('data', collect);
    // stderr may echo connection details or SQL: only the error number and migration names are kept.
    let errors = '';
    child.stderr?.on('data', (chunk: Buffer) => {
      errors = (errors + chunk.toString('utf8')).slice(-65536).replace(ANSI, '');
      prismaCode = PRISMA_CODE.exec(errors)?.[1] ?? prismaCode;
      for (const match of errors.matchAll(new RegExp(MIGRATION_NAME, 'g'))) failed.add(match[1]!);
    });
    child.once('error', reject);
    child.once('close', code => resolve(code ?? 1));
  }).catch(() => 1);
  if (status !== 0) {
    console.log(JSON.stringify({ step: 'migrate-deploy', state: 'failed', prismaCode: prismaCode ?? 'UNKNOWN', migrations: [...new Set([...names, ...failed])].slice(0, 10) }));
    throw new JobExit(1, 'MIGRATE_FAILED');
  }
  for (const name of names) console.log(JSON.stringify({ step: 'migration', name }));
  return { code: names.length ? 'MIGRATED' : 'NO_CHANGE', applied: names.length };
}
