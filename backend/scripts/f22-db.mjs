import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { BACKEND, toolEnvironment } from './settings.mjs';
import { loadLocalMigrationSettings, validateLocalDockerSnapshot } from './bootstrap-local-settings.mjs';

export const F22_FLOOR_MIGRATION = '20261202020000_f22_floor_operating';
export const F22_MIGRATION = '20261202010000_f22_operating_hours';
export function f22Command(args) {
  if (args.length !== 2 || !['status', 'generate', 'deploy'].includes(args[0]) || args[1] !== 'dev') {
    throw new Error('F22_DB_ARGUMENTS_INVALID');
  }
  return args[0];
}

function fail(code) {
  throw new Error(code);
}

export async function assertF22Database(client, pendingMigrations = [F22_MIGRATION, F22_FLOOR_MIGRATION]) {
  await client.query('BEGIN READ ONLY');
  try {
    const row = (await client.query(`SELECT current_database() AS db,current_user AS role,session_user AS session_role,
      current_setting('server_version_num') AS version,inet_server_port() AS port,
      r.rolsuper,r.rolcreatedb,r.rolcreaterole,r.rolreplication,r.rolbypassrls,r.rolinherit,
      pg_get_userbyid(n.nspowner) AS owner
      FROM pg_roles r JOIN pg_namespace n ON n.nspname='app' WHERE r.rolname=current_user`)).rows[0];
    if (row?.db !== 'space_hub_dev' || row.role !== 'space_hub_migrator' || row.session_role !== row.role
      || row.version !== '180007' || row.port !== 5432 || row.owner !== row.role
      || ['rolsuper', 'rolcreatedb', 'rolcreaterole', 'rolreplication', 'rolbypassrls', 'rolinherit'].some(key => row[key] !== false)) {
      fail('F22_DB_IDENTITY_INVALID');
    }
    const marker = await client.query("SELECT marker FROM app.foundation_probe WHERE id='F02'");
    if (marker.rowCount !== 1 || marker.rows[0].marker !== 'F02-dev') fail('F22_DB_MARKER_INVALID');
    const history = (await client.query('SELECT migration_name,checksum,finished_at,rolled_back_at,logs FROM app._prisma_migrations ORDER BY migration_name')).rows;
    const directories = readdirSync(join(BACKEND, 'prisma/migrations'), { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
    for (const migration of history) {
      if (!migration.finished_at || migration.rolled_back_at || migration.logs || !directories.includes(migration.migration_name)) fail('F22_DB_HISTORY_INVALID');
      const checksum = createHash('sha256').update(readFileSync(join(BACKEND, 'prisma/migrations', migration.migration_name, 'migration.sql'))).digest('hex');
      if (checksum !== migration.checksum) fail('F22_DB_HISTORY_INVALID');
    }
    const pending = directories.filter(name => !history.some(row => row.migration_name === name));
    if (pending.some(name => !pendingMigrations.includes(name))) fail('F22_DB_UNEXPECTED_PENDING_MIGRATION');
    return { applied: history.length, pending, latest: history.at(-1)?.migration_name ?? null };
  } finally {
    await client.query('ROLLBACK');
  }
}

function portsIdle() {
  const result = spawnSync('lsof', ['-nP', '-iTCP:43121', '-sTCP:LISTEN'], { encoding: 'utf8', timeout: 5000 });
  if (result.error || result.status !== 1 || result.stdout.trim()) fail('F22_DB_APPLICATION_STOP_REQUIRED');
}

export async function runF22Database(args, { pendingMigrations = [F22_MIGRATION, F22_FLOOR_MIGRATION], eventPrefix = 'F22' } = {}) {
  const command = f22Command(args);
  const settings = loadLocalMigrationSettings();
  // The optional historical shadow value is validated but never forwarded/connected.
  const env = toolEnvironment({ MIGRATION_DATABASE_URL: settings.MIGRATION_DATABASE_URL });
  const status = spawnSync(process.execPath, [join(BACKEND, 'scripts/local-db.mjs'), 'status', 'dev'], {
    cwd: BACKEND, env: toolEnvironment(), encoding: 'utf8', timeout: 30000
  });
  if (status.error || status.status !== 0) fail('F22_DB_DOCKER_OWNERSHIP_INVALID');
  try { validateLocalDockerSnapshot(JSON.parse(status.stdout.trim())); }
  catch { fail('F22_DB_DOCKER_OWNERSHIP_INVALID'); }
  const client = new pg.Client({
    connectionString: settings.MIGRATION_DATABASE_URL,
    options: '-c default_transaction_read_only=on',
    connectionTimeoutMillis: 3000,
    statement_timeout: 10000,
    query_timeout: 12000
  });
  let before;
  try {
    await client.connect();
    before = await assertF22Database(client, pendingMigrations);
  } finally { await client.end().catch(() => { }); }
  if (command === 'deploy') portsIdle();
  const cli = spawnSync(join(BACKEND, 'node_modules/.bin/prisma'), command === 'generate' ? ['generate'] : ['migrate', command], {
    cwd: BACKEND, env, encoding: 'utf8', timeout: 120000, maxBuffer: 4 * 1024 * 1024
  });
  if (cli.error || cli.status !== 0) {
    if (command === 'status' && !cli.error && cli.status === 1 && before.pending.length) {
      console.log(JSON.stringify({ event: `${eventPrefix}_DB_STATUS`, state: 'PENDING', pending: before.pending, applied: before.applied, values: 'hidden' }));
      return 1;
    }
    const code = `${cli.stdout ?? ''}\n${cli.stderr ?? ''}`.match(/\bP\d{4}\b/)?.[0];
    fail(code ? `F22_DB_PRISMA_${code}` : 'F22_DB_PRISMA_FAILED');
  }
  console.log(JSON.stringify({ event: `${eventPrefix}_DB_SUCCESS`, command, target: 'dev', previousApplied: before.applied, pendingBefore: before.pending, shadowConnected: false, values: 'hidden' }));
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = await runF22Database(process.argv.slice(2)); }
  catch (error) {
    const code = /^F22_DB_[A-Z0-9_]+$/.test(error.message ?? '') ? error.message : 'F22_DB_FAILED';
    console.error(JSON.stringify({ event: 'F22_DB_REJECTED', code, values: 'hidden', state: 'preserved' }));
    process.exitCode = 1;
  }
}
