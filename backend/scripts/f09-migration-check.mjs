import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND, toolEnvironment } from './settings.mjs';
import { createTargetClient, assertDatabaseIdentity } from './bootstrap-settings.mjs';

const args = process.argv.slice(2).filter(value => value !== '--');
const owned = [];
let client;
let app;
let step = 'arguments';

async function snapshot() {
  const result = {};
  for (const [table, column] of [
    ['users', 'id'], ['password_credentials', 'userId'], ['member_security_events', 'userId'],
    ['sessions', 'userId'], ['mfa_factors', 'userId'], ['mfa_enrollments', 'userId'],
    ['mfa_recovery_codes', 'userId'], ['offline_mfa_recovery_requests', 'userId'],
    ['mfa_security_events', 'userId'], ['membership_reviews', 'userId'], ['membership_review_events', 'userId']
  ]) {
    result[table] = (await client.query(
      `SELECT to_jsonb(t)-'statusVersion' AS value FROM app.${table} t WHERE NOT("${column}"=ANY($1::uuid[])) ORDER BY (to_jsonb(t)-'statusVersion')::text`,
      [owned]
    )).rows;
  }
  result.bootstrap = (await client.query('SELECT to_jsonb(t) AS value FROM app.bootstrap_state t')).rows;
  result.grants = (await client.query(
    "SELECT table_name,privilege_type FROM information_schema.role_table_grants WHERE grantee='space_hub_app' AND table_name<>'member_status_events' ORDER BY table_name,privilege_type"
  )).rows;
  result.legacyChecks = (await client.query(
    "SELECT conname,pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conrelid='app.member_security_events'::regclass ORDER BY conname"
  )).rows;
  return JSON.stringify(result);
}

async function cleanup() {
  if (!client || !owned.length) return;
  const ready = (await client.query("SELECT to_regclass('app.member_status_events') IS NOT NULL AS ready")).rows[0].ready;
  await client.query('BEGIN');
  try {
    if (ready) await client.query('DELETE FROM app.member_status_events WHERE "userId"=ANY($1::uuid[]) OR "actorId"=ANY($1::uuid[])', [owned]);
    await client.query('DELETE FROM app.users WHERE id=ANY($1::uuid[])', [owned]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

async function denied(sql, values, codes) {
  await app.query('SAVEPOINT f09_probe');
  let blocked = false;
  try {
    await app.query(sql, values);
  } catch (error) {
    blocked = codes.includes(error.code);
  }
  await app.query('ROLLBACK TO SAVEPOINT f09_probe');
  assert.equal(blocked, true);
}

try {
  if (args.length !== 1 || !['test', 'dev'].includes(args[0])) throw new Error();
  const target = args[0];
  for (const item of readdirSync(join(BACKEND, 'prisma/migrations'), { withFileTypes: true })) {
    if (item.isDirectory() && !existsSync(join(BACKEND, 'prisma/migrations', item.name, 'migration.sql'))) throw new Error();
  }
  step = 'identity';
  client = createTargetClient('migrate', target);
  await client.connect();
  await assertDatabaseIdentity(client, target);
  const before = await snapshot();
  const existed = (await client.query("SELECT to_regclass('app.member_status_events') IS NOT NULL AS ready")).rows[0].ready;
  if (existed) throw new Error('F09 already applied; do not repeat');
  if (target === 'test') {
    step = 'owned-legacy-fixtures';
    for (const status of ['ACTIVE', 'SUSPENDED']) {
      const id = randomUUID();
      await client.query(
        'INSERT INTO app.users(id,email,name,status,role,"updatedAt") VALUES($1,$2,$3,$4,\'MEMBER\',now())',
        [id, `f09.legacy.${randomUUID()}@space-hub.invalid`, 'F09 synthetic legacy', status]
      );
      owned.push(id);
    }
  }

  step = 'deploy';
  const deployed = spawnSync(process.execPath, ['scripts/db.mjs', 'deploy', target], {
    cwd: BACKEND,
    env: toolEnvironment(),
    encoding: 'utf8',
    timeout: 120000
  });
  if (deployed.status !== 0 || deployed.error) {
    const diagnostic = (deployed.stdout ?? '') + (deployed.stderr ?? '');
    console.log(JSON.stringify({ event: 'F09_MIGRATION_TOOL_FAILED', code: diagnostic.match(/\bP\d{4}\b/)?.[0] ?? 'HIDDEN' }));
    throw new Error();
  }
  step = 'preservation-and-initial-version';
  await assertDatabaseIdentity(client, target);
  assert.equal(await snapshot(), before);
  assert.equal((await client.query('SELECT count(*)::int AS count FROM app.users WHERE "statusVersion"<>1')).rows[0].count, 0);
  assert.equal((await client.query('SELECT count(*)::int AS count FROM app.member_status_events')).rows[0].count, 0);

  step = 'runtime-permissions';
  app = createTargetClient('app', target);
  await app.connect();
  const flags = (await app.query(`SELECT
    has_table_privilege(current_user,'app.member_status_events','SELECT') AS readable,
    has_table_privilege(current_user,'app.member_status_events','INSERT') AS appendable,
    NOT has_table_privilege(current_user,'app.member_status_events','UPDATE') AS updateDenied,
    NOT has_table_privilege(current_user,'app.member_status_events','DELETE') AS deleteDenied,
    NOT has_table_privilege(current_user,'app.bootstrap_state','SELECT') AND NOT has_table_privilege(current_user,'app._prisma_migrations','SELECT') AND NOT has_schema_privilege(current_user,'app','CREATE') AS legacySecurityPreserved`)).rows[0];
  assert.ok(Object.values(flags).every(value => value === true));
  let transitionProbe = 'NOT_RUN_DEV';
  if (target === 'test') {
    step = 'owned-version-and-event-rollback';
    await app.query('BEGIN');
    await denied('UPDATE app.users SET "statusVersion"=2 WHERE id=$1', [owned[0]], ['P0001']);
    await denied('UPDATE app.users SET status=\'SUSPENDED\',"statusVersion"=2 WHERE id=$1', [owned[0]], ['P0001']);
    await denied('INSERT INTO app.users(id,email,name,"updatedAt","statusVersion") VALUES($1,$2,$3,now(),2)', [randomUUID(), `f09.invalid.${randomUUID()}@space-hub.invalid`, 'Synthetic'], ['P0001']);
    await app.query('UPDATE app.users SET name=$1 WHERE id=$2', ['Synthetic renamed', owned[0]]);
    assert.equal((await app.query('SELECT "statusVersion" FROM app.users WHERE id=$1', [owned[0]])).rows[0].statusVersion, 1);
    await app.query('UPDATE app.users SET status=\'SUSPENDED\' WHERE id=$1', [owned[0]]);
    assert.equal((await app.query('SELECT "statusVersion" FROM app.users WHERE id=$1', [owned[0]])).rows[0].statusVersion, 2);
    await app.query('UPDATE app.users SET role=\'SUPER_ADMIN\' WHERE id=$1', [owned[0]]);
    assert.equal((await app.query('SELECT "statusVersion" FROM app.users WHERE id=$1', [owned[0]])).rows[0].statusVersion, 3);
    const eventId = randomUUID();
    await app.query(`INSERT INTO app.member_status_events(id,"userId","actorId",action,"previousStatus","nextStatus","previousVersion","nextVersion",reason,"requestId")
      VALUES($1,$2,$3,'SUSPENDED','ACTIVE','SUSPENDED',1,2,$4,$5)`, [eventId, owned[0], owned[1], 'Synthetic reason', randomUUID()]);
    await denied('UPDATE app.member_status_events SET reason=$1 WHERE id=$2', ['Rewrite', eventId], ['42501']);
    await denied('DELETE FROM app.member_status_events WHERE id=$1', [eventId], ['42501']);
    await app.query('ROLLBACK');
    transitionProbe = 'PASS_TEST_OWNED_ROLLBACK';
  }
  await cleanup();
  assert.equal(await snapshot(), before);
  console.log(JSON.stringify({
    event: 'F09_MIGRATION_VERIFIED', target, timestamp: new Date().toISOString(),
    existingDataCredentialsMfaSessionsReviewsAndGrantsPreserved: true,
    f01f02BootstrapAndLegacyChecksPreserved: true,
    existingStatusVersionInitializedOne: true, noFakeStatusEvents: true,
    runtimeFlags: flags, transitionProbe, ownedFixturesCleaned: true, values: 'hidden'
  }));
} catch {
  if (app) await app.query('ROLLBACK').catch(() => {});
  console.log(JSON.stringify({ event: 'F09_MIGRATION_FAILED', step, values: 'hidden' }));
  try { await cleanup(); } catch { console.error('F09 owned migration fixture cleanup failed; values hidden'); }
  process.exitCode = 1;
} finally {
  if (app) await app.end().catch(() => {});
  if (client) await client.end().catch(() => {});
}
