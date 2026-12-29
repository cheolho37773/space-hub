import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { BACKEND, toolEnvironment } from './settings.mjs';
import { createTargetClient, assertDatabaseIdentity } from './bootstrap-settings.mjs';

const newTables = ['login_method_operations', 'login_method_flows', 'login_method_events'];
let admin, app;
let step = 'arguments';
async function baseline() {
  const result = {};
  const tables = (await admin.query("SELECT tablename FROM pg_tables WHERE schemaname='app' AND tablename<> '_prisma_migrations' ORDER BY tablename")).rows.map(row => row.tablename).filter(name => !newTables.includes(name));
  for (const table of tables) {
    if (!/^[a-z_]+$/.test(table)) throw new Error();
    const value = 'to_jsonb(t)';
    result[table] = (await admin.query(`SELECT ${value} AS value FROM app.${table} t ORDER BY (${value})::text`)).rows;
  }
  result.grants = (await admin.query("SELECT table_name,privilege_type FROM information_schema.role_table_grants WHERE grantee='space_hub_app' ORDER BY table_name,privilege_type")).rows.filter(row => !newTables.includes(row.table_name) && !(row.privilege_type === 'DELETE' && ['provider_identities', 'password_credentials'].includes(row.table_name)));
  result.checks = (await admin.query("SELECT conrelid::regclass::text AS table_name,conname,pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE contype='c' AND connamespace='app'::regnamespace ORDER BY table_name,conname")).rows.filter(row => !newTables.some(name => row.table_name.endsWith('.' + name)));
  return JSON.stringify(result);
}
async function denied(sql, values = [], codes = ['42501']) {
  await app.query('SAVEPOINT f15');
  let blocked = false;
  try {
    await app.query(sql, values);
  } catch (error) {
    blocked = codes.includes(error.code);
  }
  await app.query('ROLLBACK TO SAVEPOINT f15');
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
  if ((await admin.query("SELECT to_regclass('app.login_method_operations') IS NOT NULL AS ready")).rows[0].ready) throw new Error();
  const before = await baseline();
  step = 'deploy';
  const tool = spawnSync(process.execPath, ['scripts/db.mjs', 'deploy', target], { cwd: BACKEND, env: toolEnvironment(), encoding: 'utf8', timeout: 120000 });
  if (tool.status !== 0 || tool.error) {
    console.log(JSON.stringify({
      event: 'F15_MIGRATION_TOOL_FAILED',
      code: ((tool.stdout ?? '') + (tool.stderr ?? '')).match(/\bP\d{4}\b/)?.[0] ?? 'HIDDEN'
    }));
    throw new Error();
  }
  step = 'preservation';
  await assertDatabaseIdentity(admin, target);
  assert.equal(await baseline(), before);
  for (const table of newTables) assert.equal((await admin.query(`SELECT count(*)::int AS n FROM app.${table}`)).rows[0].n, 0);
  app = createTargetClient('app', target);
  await app.connect();
  const flags = (await app.query(`SELECT
    has_table_privilege(current_user,'app.provider_identities','DELETE') AND has_table_privilege(current_user,'app.password_credentials','DELETE') AS method_delete_granted,
    NOT has_table_privilege(current_user,'app.provider_identities','UPDATE') AS identity_reassignment_denied,
    has_table_privilege(current_user,'app.login_method_events','SELECT') AND has_table_privilege(current_user,'app.login_method_events','INSERT') AND NOT has_table_privilege(current_user,'app.login_method_events','UPDATE') AND NOT has_table_privilege(current_user,'app.login_method_events','DELETE') AS append_only_events,
    NOT has_table_privilege(current_user,'app.bootstrap_state','SELECT') AND NOT has_table_privilege(current_user,'app._prisma_migrations','SELECT') AND NOT has_schema_privilege(current_user,'app','CREATE') AS legacy_security_preserved`)).rows[0];
  assert.ok(Object.values(flags).every(value => value === true));
  let probe = 'NOT_RUN_DEV';
  if (target === 'test') {
    step = 'runtime-owned-rollback-probe';
    await app.query('BEGIN');
    const user = randomUUID(), identity = randomUUID(), operationId = randomUUID();
    const sub = 'f15-migration-' + randomUUID();
    const epoch = async () => (await app.query('SELECT "authVersion" FROM app.users WHERE id=$1', [user])).rows[0].authVersion;
    await app.query(`INSERT INTO app.users(id,email,name,status,role,"updatedAt") VALUES($1,$2,'F15 synthetic','ACTIVE','MEMBER',now())`, [user, 'f15.' + randomUUID() + '@space-hub.invalid']);
    await app.query(`INSERT INTO app.password_credentials("userId","passwordHash") VALUES($1,'synthetic-migration-placeholder')`, [user]);
    assert.equal(await epoch(), 1);
    await app.query(`INSERT INTO app.provider_identities(id,"userId",provider,subject) VALUES($1,$2,'GOOGLE',$3)`, [identity, user, sub]);
    assert.equal(await epoch(), 2);
    await denied('UPDATE app.provider_identities SET subject=$1 WHERE id=$2', ['different', identity]);
    await app.query('DELETE FROM app.provider_identities WHERE id=$1', [identity]);
    assert.equal(await epoch(), 3);
    await app.query('DELETE FROM app.password_credentials WHERE "userId"=$1', [user]);
    assert.equal(await epoch(), 4);
    const event = randomUUID();
    await app.query(`INSERT INTO app.login_method_events(id,"userId",operation,"operationId") VALUES($1,$2,'GOOGLE_LINK',$3)`, [event, user, operationId]);
    await denied(`INSERT INTO app.login_method_events(id,"userId",operation,"operationId") VALUES($1,$2,'GOOGLE_LINK',$3)`, [randomUUID(), user, operationId], ['23505']);
    await denied('UPDATE app.login_method_events SET operation=$1 WHERE id=$2', ['GOOGLE_UNLINK', event]);
    await denied('DELETE FROM app.login_method_events WHERE id=$1', [event]);
    const now = new Date(), expires = new Date(now.getTime() + 600000), passwordUntil = new Date(now.getTime() + 300000);
    await app.query(`INSERT INTO app.login_method_operations(id,"tokenHash","userId","sessionHash","authVersion","bindingHash",generation,operation,"createdAt","expiresAt","passwordUntil") VALUES($1,$2,$3,$4,4,$5,1,'GOOGLE_LINK',$6,$7,$8)`, [operationId, '1'.repeat(64), user, '2'.repeat(64), '3'.repeat(64), now, expires, passwordUntil]);
    await denied('UPDATE app.login_method_operations SET "authVersion"=5 WHERE id=$1', [operationId]);
    await denied('UPDATE app.login_method_operations SET "googleUntil"=$1 WHERE id=$2', [passwordUntil, operationId], ['23514']);
    await app.query(`INSERT INTO app.login_method_flows("stateHash","operationId",purpose,sealed,"expiresAt") VALUES($1,$2,'LINK','synthetic-encrypted-placeholder',$3)`, ['4'.repeat(64), operationId, expires]);
    await app.query('DELETE FROM app.login_method_operations WHERE id=$1', [operationId]);
    assert.equal((await app.query('SELECT count(*)::int AS n FROM app.login_method_flows WHERE "operationId"=$1', [operationId])).rows[0].n, 0);
    await app.query('ROLLBACK');
    probe = 'PASS_TEST_OWNED_ROLLBACK';
  }
  assert.equal(await baseline(), before);
  console.log(JSON.stringify({
    event: 'F15_MIGRATION_VERIFIED',
    target,
    timestamp: new Date().toISOString(),
    existingBaselineGrantsAndUnchangedChecksPreserved: true,
    f01f02BootstrapPreserved: true,
    existingAuthenticationMethodsAndIdentityLinksPreserved: true,
    newOperationRows: 0,
    runtimeFlags: flags,
    singleEpochAndAppendOnlyProbe: probe,
    values: 'hidden'
  }));
} catch {
  if (app) await app.query('ROLLBACK').catch(() => { });
  console.log(JSON.stringify({ event: 'F15_MIGRATION_FAILED', step, values: 'hidden' }));
  process.exitCode = 1;
} finally {
  if (app) await app.end().catch(() => { });
  if (admin) await admin.end().catch(() => { });
}
