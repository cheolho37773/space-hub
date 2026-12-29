import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND, toolEnvironment } from './settings.mjs';
import { createTargetClient, assertDatabaseIdentity } from './bootstrap-settings.mjs';
import { hashPassword } from '../dist/src/modules/auth/password.service.js';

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
    ['membership_review_events', 'userId'], ['member_status_events', 'userId'], ['member_role_events', 'userId']
  ]) {
    const projection = table === 'password_credentials'
      ? `to_jsonb(t)-'mustChangePassword'-'temporaryExpiresAt'-'resetRequestId'`
      : 'to_jsonb(t)';
    result[table] = (await client.query(
      `SELECT ${projection} AS value FROM app.${table} t WHERE NOT("${column}"=ANY($1::uuid[])) ORDER BY (${projection})::text`,
      [owned]
    )).rows;
  }
  result.bootstrap = (await client.query('SELECT to_jsonb(t) AS value FROM app.bootstrap_state t')).rows;
  result.grants = (await client.query(
    "SELECT table_name,privilege_type FROM information_schema.role_table_grants WHERE grantee='space_hub_app' AND table_name NOT IN ('password_reset_requests','password_reset_events') ORDER BY table_name,privilege_type"
  )).rows;
  result.legacyChecks = (await client.query(
    "SELECT conrelid::regclass::text AS table_name,conname,pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conrelid IN ('app.member_security_events'::regclass,'app.member_status_events'::regclass,'app.member_role_events'::regclass,'app.membership_reviews'::regclass) ORDER BY table_name,conname"
  )).rows;
  return JSON.stringify(result);
}

async function cleanup() {
  if (!client || !owned.length) return;
  const ready = (await client.query("SELECT to_regclass('app.password_reset_requests') IS NOT NULL AS ready")).rows[0].ready;
  await client.query('BEGIN');
  try {
    if (ready) {
      await client.query('DELETE FROM app.password_reset_events WHERE "userId"=ANY($1::uuid[])', [owned]);
      await client.query('UPDATE app.password_credentials SET "mustChangePassword"=false,"temporaryExpiresAt"=NULL,"resetRequestId"=NULL WHERE "userId"=ANY($1::uuid[])', [owned]);
    }
    await client.query('DELETE FROM app.password_credentials WHERE "userId"=ANY($1::uuid[])', [owned]);
    if (ready) await client.query('DELETE FROM app.password_reset_requests WHERE "userId"=ANY($1::uuid[])', [owned]);
    await client.query('DELETE FROM app.users WHERE id=ANY($1::uuid[])', [owned]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

async function denied(sql, values, codes) {
  await app.query('SAVEPOINT f11_probe');
  let blocked = false;
  try {
    await app.query(sql, values);
  } catch (error) {
    blocked = codes.includes(error.code);
  }
  await app.query('ROLLBACK TO SAVEPOINT f11_probe');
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
  if ((await client.query("SELECT to_regclass('app.password_reset_requests') IS NOT NULL AS ready")).rows[0].ready) {
    throw new Error('F11 already applied; do not repeat');
  }
  const initialHash = target === 'test' ? await hashPassword('Synthetic F11 initial migration password') : null;
  const nextHash = target === 'test' ? await hashPassword('Synthetic F11 next migration password') : null;
  if (target === 'test') {
    step = 'owned-fixtures';
    for (const role of ['MEMBER', 'SUPER_ADMIN']) {
      const id = randomUUID();
      await client.query('INSERT INTO app.users(id,email,name,status,role,"updatedAt") VALUES($1,$2,$3,\'ACTIVE\',$4,now())', [id, `f11.migration.${randomUUID()}@space-hub.invalid`, 'F11 synthetic migration', role]);
      owned.push(id);
      await client.query('INSERT INTO app.password_credentials("userId","passwordHash") VALUES($1,$2)', [id, initialHash]);
    }
  }
  step = 'deploy';
  const deployed = spawnSync(process.execPath, ['scripts/db.mjs', 'deploy', target], {
    cwd: BACKEND, env: toolEnvironment(), encoding: 'utf8', timeout: 120000
  });
  if (deployed.status !== 0 || deployed.error) {
    const diagnostic = (deployed.stdout ?? '') + (deployed.stderr ?? '');
    console.log(JSON.stringify({ event: 'F11_MIGRATION_TOOL_FAILED', code: diagnostic.match(/\bP\d{4}\b/)?.[0] ?? 'HIDDEN' }));
    throw new Error();
  }
  step = 'preservation';
  await assertDatabaseIdentity(client, target);
  assert.equal(await snapshot(), before);
  assert.equal((await client.query('SELECT count(*)::int AS count FROM app.password_credentials WHERE "mustChangePassword" OR "temporaryExpiresAt" IS NOT NULL OR "resetRequestId" IS NOT NULL')).rows[0].count, 0);
  assert.equal((await client.query('SELECT count(*)::int AS count FROM app.password_reset_requests')).rows[0].count, 0);
  assert.equal((await client.query('SELECT count(*)::int AS count FROM app.password_reset_events')).rows[0].count, 0);
  app = createTargetClient('app', target);
  await app.connect();
  const flags = (await app.query(`SELECT
    has_table_privilege(current_user,'app.password_reset_requests','SELECT') AND has_table_privilege(current_user,'app.password_reset_requests','INSERT') AS request_read_insert,
    NOT has_table_privilege(current_user,'app.password_reset_requests','DELETE') AS request_delete_denied,
    has_table_privilege(current_user,'app.password_reset_events','SELECT') AND has_table_privilege(current_user,'app.password_reset_events','INSERT') AS event_read_append,
    NOT has_table_privilege(current_user,'app.password_reset_events','UPDATE') AND NOT has_table_privilege(current_user,'app.password_reset_events','DELETE') AS event_mutation_denied,
    NOT has_table_privilege(current_user,'app.bootstrap_state','SELECT') AND NOT has_table_privilege(current_user,'app._prisma_migrations','SELECT') AND NOT has_schema_privilege(current_user,'app','CREATE') AS legacy_security_preserved`)).rows[0];
  assert.ok(Object.values(flags).every(value => value === true));
  let transitionProbe = 'NOT_RUN_DEV';
  if (target === 'test') {
    step = 'owned-constraints-and-single-epoch';
    await app.query('BEGIN');
    const requestId = randomUUID();
    const now = new Date();
    const expires = new Date(now.getTime() + 1800000);
    const versionBefore = (await app.query('SELECT "authVersion" FROM app.users WHERE id=$1', [owned[0]])).rows[0].authVersion;
    await app.query('INSERT INTO app.password_reset_requests(id,"userId",status,"credentialAuthVersionSnapshot") VALUES($1,$2,\'PENDING\',$3)', [requestId, owned[0], versionBefore]);
    await denied('INSERT INTO app.password_reset_requests(id,"userId",status,"credentialAuthVersionSnapshot") VALUES($1,$2,\'PENDING\',$3)', [randomUUID(), owned[0], versionBefore], ['23505']);
    await denied('UPDATE app.password_credentials SET "mustChangePassword"=true,"temporaryExpiresAt"=$1,"resetRequestId"=$2 WHERE "userId"=$3', [expires, requestId, owned[0]], ['P0001']);
    await app.query('UPDATE app.password_reset_requests SET status=\'ISSUED\',version=2,"decidedAt"=$1,"reviewerId"=$2,reason=$3,"issuedAt"=$1,"expiresAt"=$4,"credentialAuthVersionSnapshot"=$5 WHERE id=$6', [now, owned[1], 'Synthetic reason', expires, versionBefore + 1, requestId]);
    await app.query('UPDATE app.password_credentials SET "passwordHash"=$1,"mustChangePassword"=true,"temporaryExpiresAt"=$2,"resetRequestId"=$3 WHERE "userId"=$4', [nextHash, expires, requestId, owned[0]]);
    assert.equal((await app.query('SELECT "authVersion" FROM app.users WHERE id=$1', [owned[0]])).rows[0].authVersion, versionBefore + 1);
    await denied('UPDATE app.password_credentials SET "mustChangePassword"=false,"temporaryExpiresAt"=NULL,"resetRequestId"=NULL WHERE "userId"=$1', [owned[0]], ['P0001']);
    await denied('UPDATE app.password_credentials SET "passwordHash"=$1,"temporaryExpiresAt"=NULL WHERE "userId"=$2', [initialHash, owned[0]], ['23514']);
    const eventId = randomUUID();
    const operationId = randomUUID();
    const eventSql = `INSERT INTO app.password_reset_events(id,"userId","resetRequestId","requestVersion","actorId",action,"operationId",reason,"requestTraceId") VALUES($1,$2,$3,2,$4,'APPROVED',$5,$6,$7)`;
    const values = [eventId, owned[0], requestId, owned[1], operationId, 'Synthetic reason', randomUUID()];
    await app.query(eventSql, values);
    await denied(eventSql, [randomUUID(), ...values.slice(1)], ['23505']);
    await denied('UPDATE app.password_reset_events SET reason=$1 WHERE id=$2', ['Rewrite', eventId], ['42501']);
    await denied('DELETE FROM app.password_reset_events WHERE id=$1', [eventId], ['42501']);
    await denied('DELETE FROM app.password_reset_requests WHERE id=$1', [requestId], ['42501']);
    await denied('UPDATE app.password_reset_requests SET "userId"=$1 WHERE id=$2', [owned[1], requestId], ['42501']);
    await app.query('ROLLBACK');
    transitionProbe = 'PASS_TEST_OWNED_ROLLBACK';
  }
  await cleanup();
  assert.equal(await snapshot(), before);
  console.log(JSON.stringify({
    event: 'F11_MIGRATION_VERIFIED', target, timestamp: new Date().toISOString(),
    existingUsersBothVersionsCredentialsMfaSessionsHistoriesChecksAndGrantsPreserved: true,
    f01f02BootstrapPreserved: true, defaultMetadataFalseNull: true, fakeResetRows: 0,
    runtimeFlags: flags, transitionProbe, ownFixturesCleaned: true, values: 'hidden'
  }));
} catch {
  if (app) await app.query('ROLLBACK').catch(() => {});
  console.log(JSON.stringify({ event: 'F11_MIGRATION_FAILED', step, values: 'hidden' }));
  try { await cleanup(); } catch { console.error('F11 own migration cleanup failed; values hidden'); }
  process.exitCode = 1;
} finally {
  if (app) await app.end().catch(() => {});
  if (client) await client.end().catch(() => {});
}
