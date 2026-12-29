import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { BACKEND, toolEnvironment } from './settings.mjs';
import { createTargetClient, assertDatabaseIdentity } from './bootstrap-settings.mjs';

const newTables = ['provider_identities', 'auth_browser_contexts', 'google_auth_flows', 'google_signup_proofs'];
let admin, app;
let step = 'arguments';
async function baseline() {
  const result = {};
  const tables = (await admin.query("SELECT tablename FROM pg_tables WHERE schemaname='app' AND tablename<> '_prisma_migrations' ORDER BY tablename")).rows.map(row => row.tablename).filter(name => !newTables.includes(name));
  for (const table of tables) {
    if (!/^[a-z_]+$/.test(table)) throw new Error();
    const value = table === 'sessions' ? `to_jsonb(t)-'authenticationMethod'` : 'to_jsonb(t)';
    result[table] = (await admin.query(`SELECT ${value} AS value FROM app.${table} t ORDER BY (${value})::text`)).rows;
  }
  result.grants = (await admin.query("SELECT table_name,privilege_type FROM information_schema.role_table_grants WHERE grantee='space_hub_app' ORDER BY table_name,privilege_type")).rows.filter(row => !newTables.includes(row.table_name));
  result.checks = (await admin.query("SELECT conrelid::regclass::text AS table_name,conname,pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE contype='c' AND connamespace='app'::regnamespace ORDER BY table_name,conname")).rows.filter(row => !newTables.some(name => row.table_name.endsWith('.' + name)) && !['membership_reviews_source_check', 'membership_source_fields', 'sessions_authenticationMethod_check'].includes(row.conname));
  return JSON.stringify(result);
}
async function denied(sql, values = [], codes = ['42501']) {
  await app.query('SAVEPOINT f12');
  let blocked = false;
  try {
    await app.query(sql, values);
  } catch (error) {
    blocked = codes.includes(error.code);
  }
  await app.query('ROLLBACK TO SAVEPOINT f12');
  assert.equal(blocked, true);
}
try {
  const args = process.argv.slice(2);
  if (args.length !== 1 || !['test', 'dev'].includes(args[0])) throw new Error();
  const target = args[0];
  step = 'identity';
  admin = createTargetClient('migrate', target);
  await admin.connect();
  await assertDatabaseIdentity(admin, target);
  if ((await admin.query("SELECT to_regclass('app.provider_identities') IS NOT NULL AS ready")).rows[0].ready) throw new Error();
  const before = await baseline();
  step = 'deploy';
  const tool = spawnSync(process.execPath, ['scripts/db.mjs', 'deploy', target], { cwd: BACKEND, env: toolEnvironment(), encoding: 'utf8', timeout: 120000 });
  if (tool.status !== 0 || tool.error) {
    console.log(JSON.stringify({
      event: 'F12_MIGRATION_TOOL_FAILED',
      code: ((tool.stdout ?? '') + (tool.stderr ?? '')).match(/\bP\d{4}\b/)?.[0] ?? 'HIDDEN'
    }));
    throw new Error();
  }
  step = 'preservation';
  await assertDatabaseIdentity(admin, target);
  assert.equal(await baseline(), before);
  assert.equal((await admin.query(`SELECT count(*)::int AS n FROM app.sessions WHERE "authenticationMethod"<>'PASSWORD'`)).rows[0].n, 0);
  for (const table of newTables) assert.equal((await admin.query(`SELECT count(*)::int AS n FROM app.${table}`)).rows[0].n, 0);
  app = createTargetClient('app', target);
  await app.connect();
  const flags = (await app.query(`SELECT
    has_table_privilege(current_user,'app.provider_identities','SELECT') AND has_table_privilege(current_user,'app.provider_identities','INSERT') AS identity_read_insert,
    NOT has_table_privilege(current_user,'app.provider_identities','UPDATE') AND NOT has_table_privilege(current_user,'app.provider_identities','DELETE') AS identity_mutation_denied,
    NOT has_table_privilege(current_user,'app.bootstrap_state','SELECT') AND NOT has_table_privilege(current_user,'app._prisma_migrations','SELECT') AND NOT has_schema_privilege(current_user,'app','CREATE') AS legacy_security_preserved`)).rows[0];
  assert.ok(Object.values(flags).every(value => value === true));
  let probe = 'NOT_RUN_DEV';
  if (target === 'test') {
    step = 'runtime-owned-rollback-probe';
    await app.query('BEGIN');
    const user = randomUUID(), identity = randomUUID(), review = randomUUID();
    const sub = 'f12-migration-' + randomUUID();
    await app.query(`INSERT INTO app.users(id,email,name,status,role,"updatedAt") VALUES($1,$2,'F12 synthetic','PENDING','MEMBER',now())`, [user, 'f12.' + randomUUID() + '@space-hub.invalid']);
    await app.query(`INSERT INTO app.provider_identities(id,"userId",provider,subject) VALUES($1,$2,'GOOGLE',$3)`, [identity, user, sub]);
    await denied('UPDATE app.provider_identities SET subject=$1 WHERE id=$2', ['different', identity]);
    await denied('DELETE FROM app.provider_identities WHERE id=$1', [identity]);
    await denied(`INSERT INTO app.provider_identities(id,"userId",provider,subject) VALUES($1,$2,'GOOGLE',$3)`, [randomUUID(), user, sub], ['23505']);
    await app.query(`INSERT INTO app.membership_reviews(id,"userId",round,status,"snapshotName",source,"submittedAt","sortAt") VALUES($1,$2,1,'PENDING','F12 synthetic','GOOGLE_SIGNUP',now(),now())`, [review, user]);
    assert.equal((await app.query('SELECT count(*)::int AS n FROM app.password_credentials WHERE "userId"=$1', [user])).rows[0].n, 0);
    assert.deepEqual((await app.query('SELECT "authVersion","statusVersion" FROM app.users WHERE id=$1', [user])).rows[0], { authVersion: 0, statusVersion: 1 });
    await denied(`INSERT INTO app.sessions(id,"userId","tokenHash","authVersion","authenticationMethod","lastSeenAt","idleExpiresAt","absoluteExpiresAt") VALUES($1,$2,$3,0,'INVALID',now(),now()+interval '30 minutes',now()+interval '8 hours')`, [randomUUID(), user, '0'.repeat(64)], ['23514']);
    await app.query('ROLLBACK');
    probe = 'PASS_TEST_OWNED_ROLLBACK';
  }
  assert.equal(await baseline(), before);
  console.log(JSON.stringify({
    event: 'F12_MIGRATION_VERIFIED',
    target,
    timestamp: new Date().toISOString(),
    existingBaselineGrantsAndUnchangedChecksPreserved: true,
    f01f02BootstrapPreserved: true,
    sessionDefaultPassword: true,
    identityBackfillAndTemporaryRows: 0,
    runtimeFlags: flags,
    googleSignupSourceRuntimeCheck: probe,
    values: 'hidden'
  }));
} catch {
  if (app) await app.query('ROLLBACK').catch(() => { });
  console.log(JSON.stringify({ event: 'F12_MIGRATION_FAILED', step, values: 'hidden' }));
  process.exitCode = 1;
} finally {
  if (app) await app.end().catch(() => { });
  if (admin) await admin.end().catch(() => { });
}
