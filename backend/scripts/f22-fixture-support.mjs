import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import pg from 'pg';
import { BACKEND } from './settings.mjs';
import { loadLocalMigrationSettings, validateLocalDockerSnapshot } from './bootstrap-local-settings.mjs';
import { assertF22Database } from './f22-db.mjs';

export async function openF22Database({ requireApplied = true, readOnly = false, pendingMigrations } = {}) {
  const env = Object.fromEntries(['PATH', 'HOME', 'USER', 'LANG', 'LC_ALL', 'DOCKER_CONFIG']
    .filter(key => process.env[key] !== undefined).map(key => [key, process.env[key]]));
  const owned = spawnSync(process.execPath, [join(BACKEND, 'scripts/local-db.mjs'), 'status', 'dev'], {
    cwd: BACKEND, env, encoding: 'utf8', timeout: 30000
  });
  if (owned.error || owned.status !== 0) throw new Error('F22_FIXTURE_DOCKER_GATE_FAILED');
  validateLocalDockerSnapshot(JSON.parse(owned.stdout.trim()));
  const values = loadLocalMigrationSettings();
  const client = new pg.Client({
    connectionString: values.MIGRATION_DATABASE_URL,
    connectionTimeoutMillis: 3000, statement_timeout: 10000, query_timeout: 12000,
    ...(readOnly ? { options: '-c default_transaction_read_only=on' } : {})
  });
  try {
    await client.connect();
    const status = await assertF22Database(client, pendingMigrations);
    if (requireApplied && status.pending.length) throw new Error('F22_FIXTURE_MIGRATION_REQUIRED');
    return client;
  } catch (error) {
    await client.end().catch(() => { });
    throw error;
  }
}
