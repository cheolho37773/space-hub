import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND, toolEnvironment } from './settings.mjs';
import { createTargetClient, assertDatabaseIdentity } from './bootstrap-settings.mjs';
const args = process.argv.slice(2).filter(arg => arg !== '--');
let client, app, step = 'target';
async function snapshot() {
  const result = {};
  for (const [table, key] of [
    ['users', 'id'],
    ['password_credentials', 'userId'],
    ['member_security_events', 'id'],
    ['bootstrap_state', 'id'],
    ['sessions', 'id']
  ]) result[table] = (await client.query(`SELECT to_jsonb(t)-'mfaFactorVersion'-'mfaRecoveryUntil' AS value FROM app.${table} t ORDER BY "${key}"`)).rows;
  result.grants = (await client.query("SELECT table_name,privilege_type FROM information_schema.role_table_grants WHERE grantee='space_hub_app' AND table_name IN ('users','password_credentials','member_security_events','bootstrap_state','sessions','auth_throttles','_prisma_migrations') ORDER BY table_name,privilege_type")).rows;
  return JSON.stringify(result);
}
try {
  if (args.length !== 1 || !['dev', 'test'].includes(args[0])) throw new Error();
  const target = args[0];
  step = 'migration-file-preflight';
  for (const item of readdirSync(join(BACKEND, 'prisma/migrations'), { withFileTypes: true })) if (item.isDirectory() && !existsSync(join(BACKEND, 'prisma/migrations', item.name, 'migration.sql'))) throw new Error();
  step = 'identity';
  client = createTargetClient('migrate', target);
  await client.connect();
  await assertDatabaseIdentity(client, target);
  const before = await snapshot();
  step = 'deploy';
  const run = spawnSync(
    process.execPath,
    ['scripts/db.mjs', 'deploy', target],
    {
      cwd: BACKEND,
      env: toolEnvironment(),
      encoding: 'utf8',
      timeout: 120000
    }
  );
  if (run.status !== 0 || run.error) {
    console.log(JSON.stringify({ event: 'F17_MIGRATION_TOOL_ERROR', code: ((run.stdout ?? '') + (run.stderr ?? '')).match(/\bP\d{4}\b/)?.[0] ?? 'HIDDEN' }));
    throw new Error();
  }
  step = 'preservation';
  await assertDatabaseIdentity(client, target);
  assert.equal(await snapshot(), before);
  step = 'runtime-permissions';
  app = createTargetClient('app', target);
  await app.connect();
  const flags = (await app.query(`SELECT
 NOT has_table_privilege(current_user,'app.bootstrap_state','SELECT') AS "bootstrapDenied",
 NOT has_table_privilege(current_user,'app._prisma_migrations','SELECT') AS "metadataDenied",
 NOT has_schema_privilege(current_user,'app','CREATE') AS "ddlDenied",
 has_table_privilege(current_user,'app.offline_mfa_recovery_requests','SELECT') AS "offlineReadable",
 has_column_privilege(current_user,'app.offline_mfa_recovery_requests','usedAt','UPDATE') AS "offlineConsumptionAllowed",
 NOT has_table_privilege(current_user,'app.offline_mfa_recovery_requests','INSERT') AND NOT has_table_privilege(current_user,'app.offline_mfa_recovery_requests','DELETE') AS "offlineCreationDeletionDenied",
 has_column_privilege(current_user,'app.mfa_security_events','id','SELECT') AND NOT has_table_privilege(current_user,'app.mfa_security_events','SELECT') AS "auditReadRestricted",
 has_table_privilege(current_user,'app.mfa_security_events','INSERT') AND NOT has_table_privilege(current_user,'app.mfa_security_events','UPDATE') AND NOT has_table_privilege(current_user,'app.mfa_security_events','DELETE') AS "auditAppendOnly"`)).rows[0];
  const columns = (await client.query("SELECT column_name FROM information_schema.columns WHERE table_schema='app' AND table_name='offline_mfa_recovery_requests' AND column_name<>'usedAt'")).rows;
  for (const row of columns) {
    const allowed = (await app.query("SELECT has_column_privilege(current_user,'app.offline_mfa_recovery_requests',$1,'UPDATE') AS allowed", [row.column_name])).rows[0].allowed;
    assert.equal(allowed, false);
  }
  assert.ok(Object.values(flags).every(value => value === true));
  console.log(JSON.stringify({
    event: 'F17_MIGRATION_VERIFIED',
    target,
    timestamp: new Date().toISOString(),
    existingDataAndGrantsPreserved: true,
    f01f02Preserved: true,
    runtimeFlags: flags,
    offlineOtherColumnUpdatesDenied: true,
    values: 'hidden'
  }));
} catch {
  console.log(JSON.stringify({
    event: 'F17_MIGRATION_FAILED',
    step,
    values: 'hidden'
  }));
  process.exitCode = 1;
} finally {
  if (app) await app.end().catch(() => { });
  if (client) await client.end().catch(() => { });
}
