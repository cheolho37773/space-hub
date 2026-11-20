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
    ['mfa_security_events', 'userId'], ['membership_reviews', 'userId'],
    ['membership_review_events', 'userId'], ['member_status_events', 'userId']
  ]) {
    result[table] = (await client.query(
      `SELECT to_jsonb(t) AS value FROM app.${table} t WHERE NOT("${column}"=ANY($1::uuid[])) ORDER BY to_jsonb(t)::text`,
      [owned]
    )).rows;
  }
  result.bootstrap = (await client.query('SELECT to_jsonb(t) AS value FROM app.bootstrap_state t')).rows;
  result.grants = (await client.query(
    "SELECT table_name,privilege_type FROM information_schema.role_table_grants WHERE grantee='space_hub_app' AND table_name<>'member_role_events' ORDER BY table_name,privilege_type"
  )).rows;
  result.legacyChecks = (await client.query(
    "SELECT conrelid::regclass::text AS table_name,conname,pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conrelid IN ('app.member_security_events'::regclass,'app.member_status_events'::regclass,'app.membership_reviews'::regclass) ORDER BY table_name,conname"
  )).rows;
  return JSON.stringify(result);
}

async function cleanup() {
  if (!client || !owned.length) return;
  const ready = (await client.query("SELECT to_regclass('app.member_role_events') IS NOT NULL AS ready")).rows[0].ready;
  await client.query('BEGIN');
  try {
    if (ready) await client.query('DELETE FROM app.member_role_events WHERE "userId"=ANY($1::uuid[]) OR "actorId"=ANY($1::uuid[])', [owned]);
    await client.query('DELETE FROM app.users WHERE id=ANY($1::uuid[])', [owned]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

async function denied(sql, values, codes) {
  await app.query('SAVEPOINT f10_probe');
  let blocked = false;
  try {
    await app.query(sql, values);
  } catch (error) {
    blocked = codes.includes(error.code);
  }
  await app.query('ROLLBACK TO SAVEPOINT f10_probe');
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
  const existed = (await client.query("SELECT to_regclass('app.member_role_events') IS NOT NULL AS ready")).rows[0].ready;
  if (existed) throw new Error('F10 already applied; do not repeat');
  if (target === 'test') {
    step = 'owned-fixtures';
    for (const role of ['MEMBER', 'SUPER_ADMIN']) {
      const id = randomUUID();
      await client.query(
        'INSERT INTO app.users(id,email,name,status,role,"updatedAt") VALUES($1,$2,$3,\'ACTIVE\',$4,now())',
        [id, `f10.migration.${randomUUID()}@space-hub.invalid`, 'F10 synthetic migration', role]
      );
      owned.push(id);
    }
  }
  step = 'deploy';
  const deployed = spawnSync(process.execPath, ['scripts/db.mjs', 'deploy', target], {
    cwd: BACKEND, env: toolEnvironment(), encoding: 'utf8', timeout: 120000
  });
  if (deployed.status !== 0 || deployed.error) {
    const diagnostic = (deployed.stdout ?? '') + (deployed.stderr ?? '');
    console.log(JSON.stringify({ event: 'F10_MIGRATION_TOOL_FAILED', code: diagnostic.match(/\bP\d{4}\b/)?.[0] ?? 'HIDDEN' }));
    throw new Error();
  }
  step = 'preservation';
  await assertDatabaseIdentity(client, target);
  assert.equal(await snapshot(), before);
  assert.equal((await client.query('SELECT count(*)::int AS count FROM app.member_role_events')).rows[0].count, 0);
  app = createTargetClient('app', target);
  await app.connect();
  const flags = (await app.query(`SELECT
    has_table_privilege(current_user,'app.member_role_events','SELECT') AS readable,
    has_table_privilege(current_user,'app.member_role_events','INSERT') AS appendable,
    NOT has_table_privilege(current_user,'app.member_role_events','UPDATE') AS update_denied,
    NOT has_table_privilege(current_user,'app.member_role_events','DELETE') AS delete_denied,
    NOT has_table_privilege(current_user,'app.bootstrap_state','SELECT') AND NOT has_table_privilege(current_user,'app._prisma_migrations','SELECT') AND NOT has_schema_privilege(current_user,'app','CREATE') AS legacy_security_preserved`)).rows[0];
  assert.ok(Object.values(flags).every(value => value === true));
  let transitionProbe = 'NOT_RUN_DEV';
  if (target === 'test') {
    step = 'owned-role-event-rollback';
    await app.query('BEGIN');
    const eventId = randomUUID();
    const sql = `INSERT INTO app.member_role_events(id,"userId","actorId",action,"previousRole","nextRole","memberStatusAtChange","previousVersion","nextVersion",reason,"requestId")
      VALUES($1,$2,$3,$4,$5,$6,$7,1,$8,$9,$10)`;
    const values = [eventId, owned[0], owned[1], 'GRANTED', 'MEMBER', 'SUPER_ADMIN', 'ACTIVE', 2, 'Synthetic reason', randomUUID()];
    await app.query(sql, values);
    await denied('UPDATE app.member_role_events SET reason=$1 WHERE id=$2', ['Rewrite', eventId], ['42501']);
    await denied('DELETE FROM app.member_role_events WHERE id=$1', [eventId], ['42501']);
    for (const change of [
      { index: 3, value: 'REVOKED' },
      { index: 6, value: 'SUSPENDED' },
      { index: 7, value: 3 },
      { index: 8, value: '' }
    ]) {
      const invalid = [...values];
      invalid[0] = randomUUID();
      invalid[change.index] = change.value;
      await denied(sql, invalid, ['23514']);
    }
    await app.query('ROLLBACK');
    transitionProbe = 'PASS_TEST_OWNED_ROLLBACK';
  }
  await cleanup();
  assert.equal(await snapshot(), before);
  console.log(JSON.stringify({
    event: 'F10_MIGRATION_VERIFIED', target, timestamp: new Date().toISOString(),
    existingUsersRolesStatusAndAuthVersionsCredentialsMfaSessionsAndAllHistoriesPreserved: true,
    f01f02BootstrapLegacyChecksAndGrantsPreserved: true,
    noFakeRoleEvents: true, runtimeFlags: flags, transitionProbe,
    ownedFixturesCleaned: true, values: 'hidden'
  }));
} catch {
  if (app) await app.query('ROLLBACK').catch(() => {});
  console.log(JSON.stringify({ event: 'F10_MIGRATION_FAILED', step, values: 'hidden' }));
  try { await cleanup(); } catch { console.error('F10 owned migration cleanup failed; values hidden'); }
  process.exitCode = 1;
} finally {
  if (app) await app.end().catch(() => {});
  if (client) await client.end().catch(() => {});
}
