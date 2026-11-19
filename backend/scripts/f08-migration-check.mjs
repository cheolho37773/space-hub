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
let step = 'target';

async function snapshot() {
  const result = {};
  for (const [table, column] of [
    ['users', 'id'], ['password_credentials', 'userId'], ['member_security_events', 'userId'],
    ['sessions', 'userId'], ['mfa_factors', 'userId'], ['mfa_enrollments', 'userId'],
    ['mfa_recovery_codes', 'userId'], ['offline_mfa_recovery_requests', 'userId'], ['mfa_security_events', 'userId']
  ]) {
    result[table] = (await client.query(
      `SELECT to_jsonb(t) AS value FROM app.${table} t WHERE NOT("${column}"=ANY($1::uuid[])) ORDER BY to_jsonb(t)::text`,
      [owned.map(value => value.id)]
    )).rows;
  }
  result.bootstrap = (await client.query('SELECT to_jsonb(t) AS value FROM app.bootstrap_state t')).rows;
  result.grants = (await client.query(
    "SELECT table_name,privilege_type FROM information_schema.role_table_grants WHERE grantee='space_hub_app' AND table_name NOT IN ('membership_reviews','membership_review_events') ORDER BY table_name,privilege_type"
  )).rows;
  return JSON.stringify(result);
}

async function cleanup() {
  if (!client || !owned.length) return;
  const ready = (await client.query("SELECT to_regclass('app.membership_reviews') IS NOT NULL AS ready")).rows[0].ready;
  await client.query('BEGIN');
  try {
    for (const value of owned) {
      if (ready) {
        await client.query('DELETE FROM app.membership_review_events WHERE "userId"=$1', [value.id]);
        await client.query('DELETE FROM app.membership_reviews WHERE "userId"=$1', [value.id]);
      }
      await client.query('DELETE FROM app.users WHERE id=$1', [value.id]);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

async function denied(sql, values = [], expected = ['42501']) {
  await app.query('SAVEPOINT f08_permission_probe');
  let blocked = false;
  try {
    await app.query(sql, values);
  } catch (error) {
    blocked = expected.includes(error.code);
  }
  await app.query('ROLLBACK TO SAVEPOINT f08_permission_probe');
  return blocked;
}

try {
  if (args.length !== 1 || !['test', 'dev'].includes(args[0])) throw new Error();
  const target = args[0];
  step = 'migration-file-preflight';
  for (const item of readdirSync(join(BACKEND, 'prisma/migrations'), { withFileTypes: true })) {
    if (item.isDirectory() && !existsSync(join(BACKEND, 'prisma/migrations', item.name, 'migration.sql'))) throw new Error();
  }
  step = 'identity';
  client = createTargetClient('migrate', target);
  await client.connect();
  await assertDatabaseIdentity(client, target);
  const before = await snapshot();
  const tableExisted = (await client.query("SELECT to_regclass('app.membership_reviews') IS NOT NULL AS ready")).rows[0].ready;
  if (target === 'test' && !tableExisted) {
    step = 'owned-legacy-fixtures';
    for (const [status, role] of [
      ['PENDING', 'MEMBER'], ['REJECTED', 'MEMBER'], ['ACTIVE', 'MEMBER'],
      ['SUSPENDED', 'MEMBER'], ['WITHDRAWN', 'MEMBER'], ['ACTIVE', 'SUPER_ADMIN']
    ]) {
      const value = { id: randomUUID(), status, role };
      await client.query(
        'INSERT INTO app.users(id,email,name,department,status,role,"updatedAt") VALUES($1,$2,$3,$4,$5,$6,now())',
        [value.id, `f08.legacy.${randomUUID()}@space-hub.invalid`, 'F08 legacy fixture', 'Synthetic', status, role]
      );
      owned.push(value);
    }
  }
  step = 'deploy';
  const deployed = spawnSync(process.execPath, ['scripts/db.mjs', 'deploy', target], {
    cwd: BACKEND, env: toolEnvironment(), encoding: 'utf8', timeout: 120000
  });
  if (deployed.status !== 0 || deployed.error) {
    const diagnostic = (deployed.stdout ?? '') + (deployed.stderr ?? '');
    console.log(JSON.stringify({ event: 'F08_MIGRATION_TOOL_FAILED', code: diagnostic.match(/\bP\d{4}\b/)?.[0] ?? 'HIDDEN' }));
    throw new Error();
  }
  step = 'legacy-and-existing-data';
  await assertDatabaseIdentity(client, target);
  assert.equal(await snapshot(), before);
  const eligible = (await client.query("SELECT count(*)::int AS count FROM app.users WHERE role='MEMBER' AND status IN ('PENDING','REJECTED')")).rows[0].count;
  const imported = (await client.query(`SELECT count(*)::int AS count FROM app.membership_reviews r JOIN app.users u ON u.id=r."userId"
    WHERE r.source='LEGACY_IMPORT' AND r.round=1 AND r.version=1 AND r.status=u.status::text
      AND r."submittedAt" IS NULL AND r."importedAt" IS NOT NULL AND r."sortAt"=r."importedAt"
      AND r."snapshotName"=u.name AND r."snapshotDepartment" IS NOT DISTINCT FROM u.department
      AND r."legacyDecisionUnknown"=(u.status='REJECTED') AND r."reviewerId" IS NULL AND r."reviewedAt" IS NULL AND r."rejectionReason" IS NULL`)).rows[0].count;
  assert.equal(imported, eligible);
  for (const value of owned) {
    const count = (await client.query('SELECT count(*)::int AS count FROM app.membership_reviews WHERE "userId"=$1', [value.id])).rows[0].count;
    assert.equal(count, value.role === 'MEMBER' && ['PENDING', 'REJECTED'].includes(value.status) ? 1 : 0);
  }
  step = 'runtime-column-grants';
  app = createTargetClient('app', target);
  await app.connect();
  const flags = (await app.query(`SELECT
    has_table_privilege(current_user,'app.membership_reviews','SELECT') AND has_table_privilege(current_user,'app.membership_reviews','INSERT') AS "reviewReadInsert",
    NOT has_table_privilege(current_user,'app.membership_reviews','DELETE') AS "reviewDeleteDenied",
    has_table_privilege(current_user,'app.membership_review_events','INSERT') AND has_column_privilege(current_user,'app.membership_review_events','id','SELECT') AS "eventAppendIdOnly",
    NOT has_table_privilege(current_user,'app.membership_review_events','SELECT') AND NOT has_table_privilege(current_user,'app.membership_review_events','UPDATE') AND NOT has_table_privilege(current_user,'app.membership_review_events','DELETE') AS "eventPayloadMutationDenied",
    NOT has_table_privilege(current_user,'app.bootstrap_state','SELECT') AND NOT has_table_privilege(current_user,'app._prisma_migrations','SELECT') AND NOT has_schema_privilege(current_user,'app','CREATE') AS "legacySecurityPreserved"`)).rows[0];
  assert.ok(Object.values(flags).every(value => value === true));
  const columns = (await client.query("SELECT column_name FROM information_schema.columns WHERE table_schema='app' AND table_name='membership_reviews'")).rows;
  const mutable = ['status', 'version', 'reviewerId', 'reviewedAt', 'rejectionReason'];
  for (const { column_name: column } of columns) {
    const allowed = (await app.query("SELECT has_column_privilege(current_user,'app.membership_reviews',$1,'UPDATE') AS allowed", [column])).rows[0].allowed;
    assert.equal(allowed, mutable.includes(column));
  }
  let transitionProbe = 'NOT_RUN_DEV_OR_EXISTING_SCHEMA';
  if (target === 'test' && owned.length) {
    step = 'owned-transition-rollback';
    const pending = owned.find(value => value.status === 'PENDING');
    const operator = owned.find(value => value.role === 'SUPER_ADMIN');
    const review = (await client.query('SELECT id FROM app.membership_reviews WHERE "userId"=$1', [pending.id])).rows[0];
    await app.query('BEGIN');
    assert.ok(await denied('UPDATE app.membership_reviews SET "snapshotName"=$1 WHERE id=$2', ['Changed', review.id]));
    await app.query('UPDATE app.membership_reviews SET status=$1,version=2,"reviewerId"=$2,"reviewedAt"=now(),"rejectionReason"=$3 WHERE id=$4', ['REJECTED', operator.id, 'Synthetic reason', review.id]);
    assert.ok(await denied('UPDATE app.membership_reviews SET "rejectionReason"=$1 WHERE id=$2', ['Rewrite', review.id], ['P0001']));
    assert.ok(await denied('DELETE FROM app.membership_reviews WHERE id=$1', [review.id]));
    assert.ok(await denied('DELETE FROM app.membership_review_events WHERE "reviewId"=$1', [review.id]));
    assert.ok(await denied('SELECT kind FROM app.membership_review_events WHERE "reviewId"=$1', [review.id]));
    await app.query('ROLLBACK');
    transitionProbe = 'PASS_TEST_OWNED_ROLLBACK';
  }
  await cleanup();
  assert.equal(await snapshot(), before);
  console.log(JSON.stringify({
    event: 'F08_MIGRATION_VERIFIED', target, timestamp: new Date().toISOString(),
    existingDataMfaSessionsAndGrantsPreserved: true, f01f02Preserved: true,
    legacyImportMatchesEligible: true, ownedLegacyCases: owned.length,
    noFakeLegacyDecisionFields: true, runtimeFlags: flags, onlyDecisionColumnsUpdatable: true,
    transitionProbe, ownFixturesCleaned: true, values: 'hidden'
  }));
} catch {
  if (app) await app.query('ROLLBACK').catch(() => {});
  console.log(JSON.stringify({ event: 'F08_MIGRATION_FAILED', step, values: 'hidden' }));
  try { await cleanup(); } catch { console.error('F08 owned migration fixture cleanup failed; values hidden'); }
  process.exitCode = 1;
} finally {
  if (app) await app.end().catch(() => {});
  if (client) await client.end().catch(() => {});
}
