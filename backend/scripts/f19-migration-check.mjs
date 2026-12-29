import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { BACKEND, toolEnvironment } from './settings.mjs';
import { createTargetClient, assertDatabaseIdentity } from './bootstrap-settings.mjs';
import { buildingName } from '../dist/src/modules/buildings/building-policy.js';

let client, app;
let step = 'arguments';
const own = [];
const added = ['floors', 'floor_events'];

async function snapshot() {
  const result = {};
  const tables = (await client.query("SELECT tablename FROM pg_tables WHERE schemaname='app' AND tablename<>'_prisma_migrations' ORDER BY tablename")).rows;
  for (const { tablename: table } of tables) {
    if (added.includes(table)) continue;
    if (!/^[a-z_]+$/.test(table)) throw new Error('Invalid table');
    result[table] = (await client.query(`SELECT to_jsonb(t) AS value FROM app.${table} t ${table === 'users' ? 'WHERE NOT(id=ANY($1::uuid[]))' : ''} ORDER BY to_jsonb(t)::text`, table === 'users' ? [own] : [])).rows;
  }
  result.grants = (await client.query("SELECT table_schema,table_name,privilege_type FROM information_schema.role_table_grants WHERE grantee='space_hub_app' AND table_name<>ALL($1::text[]) ORDER BY table_schema,table_name,privilege_type", [added])).rows;
  result.columnGrants = (await client.query("SELECT table_schema,table_name,column_name,privilege_type FROM information_schema.role_column_grants WHERE grantee='space_hub_app' AND table_name<>ALL($1::text[]) ORDER BY table_schema,table_name,column_name,privilege_type", [added])).rows;
  result.checks = (await client.query("SELECT conrelid::regclass::text AS table_name,conname,pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE contype='c' AND connamespace='app'::regnamespace AND conrelid<>ALL(ARRAY[COALESCE(to_regclass('app.floors')::oid,0::oid),COALESCE(to_regclass('app.floor_events')::oid,0::oid)]) ORDER BY table_name,conname")).rows;
  result.triggers = (await client.query("SELECT tgrelid::regclass::text AS table_name,tgname,pg_get_triggerdef(oid) AS definition FROM pg_trigger WHERE NOT tgisinternal AND tgrelid IN(SELECT oid FROM pg_class WHERE relnamespace='app'::regnamespace) AND tgrelid<>ALL(ARRAY[COALESCE(to_regclass('app.floors')::oid,0::oid),COALESCE(to_regclass('app.floor_events')::oid,0::oid)]) ORDER BY table_name,tgname")).rows;
  return JSON.stringify(result);
}

async function denied(sql, values, codes) {
  await app.query('SAVEPOINT f19');
  let blocked = false;
  try {
    await app.query(sql, values);
  } catch (error) {
    blocked = codes.includes(error.code);
  }
  await app.query('ROLLBACK TO SAVEPOINT f19');
  assert.equal(blocked, true);
}

async function cleanup() {
  if (client && own.length) await client.query('DELETE FROM app.users WHERE id=ANY($1::uuid[])', [own]);
}

try {
  const args = process.argv.slice(2);
  if (args.length !== 1 || !['test', 'dev'].includes(args[0])) throw new Error();
  const target = args[0];
  step = 'identity';
  client = createTargetClient('migrate', target);
  await client.connect();
  await assertDatabaseIdentity(client, target);
  assert.equal((await client.query("SELECT to_regclass('app.floors') IS NULL AND to_regclass('app.floor_events') IS NULL AS ready")).rows[0].ready, true);
  const before = await snapshot();
  step = 'deploy';
  const result = spawnSync(process.execPath, ['scripts/db.mjs', 'deploy', target], {
    cwd: BACKEND,
    env: toolEnvironment(),
    encoding: 'utf8',
    timeout: 120000
  });
  if (result.error || result.status !== 0) {
    console.log(JSON.stringify({
      event: 'F19_MIGRATION_TOOL_FAILED',
      code: ((result.stdout ?? '') + (result.stderr ?? '')).match(/\bP\d{4}\b/)?.[0] ?? 'HIDDEN'
    }));
    throw new Error();
  }
  step = 'preservation';
  await assertDatabaseIdentity(client, target);
  assert.equal(await snapshot(), before);
  assert.equal((await client.query('SELECT (SELECT count(*) FROM app.floors)+(SELECT count(*) FROM app.floor_events) AS n')).rows[0].n, '0');
  app = createTargetClient('app', target);
  await app.connect();
  const flags = (await app.query(`SELECT
    has_table_privilege(current_user,'app.floors','SELECT') AND has_table_privilege(current_user,'app.floors','INSERT') AS floor_read_create,
    has_column_privilege(current_user,'app.floors','name','UPDATE') AND has_column_privilege(current_user,'app.floors','sortOrder','UPDATE') AS floor_limited_update,
    NOT has_table_privilege(current_user,'app.floors','DELETE') AND NOT has_column_privilege(current_user,'app.floors','version','UPDATE')
      AND NOT has_column_privilege(current_user,'app.floors','buildingId','UPDATE') AND NOT has_column_privilege(current_user,'app.floors','id','UPDATE') AS floor_immutable_delete_denied,
    has_table_privilege(current_user,'app.floor_events','SELECT') AND has_table_privilege(current_user,'app.floor_events','INSERT')
      AND NOT has_table_privilege(current_user,'app.floor_events','UPDATE') AND NOT has_table_privilege(current_user,'app.floor_events','DELETE') AS event_append_only,
    NOT has_schema_privilege(current_user,'app','CREATE') AND NOT has_table_privilege(current_user,'app.bootstrap_state','SELECT') AS legacy_security_preserved`)).rows[0];
  assert.ok(Object.values(flags).every(value => value === true));
  let probe = 'NOT_RUN_DEV';
  if (target === 'test') {
    step = 'owned-rollback-constraints';
    const actor = randomUUID();
    await client.query('INSERT INTO app.users(id,email,name,status,role,"updatedAt") VALUES($1,$2,$3,\'ACTIVE\',\'SUPER_ADMIN\',now())', [actor, 'f19.' + randomUUID() + '@space-hub.invalid', 'F19 synthetic actor']);
    own.push(actor);
    await app.query('BEGIN');
    const firstParent = randomUUID();
    const secondParent = randomUUID();
    for (const id of [firstParent, secondParent]) {
      const name = 'F19 ' + randomUUID();
      await app.query('INSERT INTO app.buildings(id,name,"nameKey","updatedAt") VALUES($1,$2,$3,now())', [id, name, buildingName(name).nameKey]);
    }
    const id = randomUUID();
    const insert = 'INSERT INTO app.floors(id,"buildingId",name,"nameKey","sortOrder","updatedAt") VALUES($1,$2,$3,$4,$5,now())';
    await app.query(insert, [id, firstParent, 'B1', 'b1', 0]);
    await app.query(insert, [randomUUID(), secondParent, 'B1', 'b1', 9999]);
    assert.equal((await app.query('SELECT version FROM app.floors WHERE id=$1', [id])).rows[0].version, 1);
    await app.query('UPDATE app.floors SET name=name,"sortOrder"="sortOrder","updatedAt"=now() WHERE id=$1', [id]);
    assert.equal((await app.query('SELECT version FROM app.floors WHERE id=$1', [id])).rows[0].version, 1);
    await app.query('UPDATE app.floors SET "sortOrder"=12,"updatedAt"=now() WHERE id=$1', [id]);
    assert.equal((await app.query('SELECT version FROM app.floors WHERE id=$1', [id])).rows[0].version, 2);
    assert.equal((await app.query('SELECT version FROM app.buildings WHERE id=$1', [firstParent])).rows[0].version, 1);
    await denied(insert, [randomUUID(), firstParent, 'b1', 'b1', 5], ['23505']);
    await denied(insert, [randomUUID(), firstParent, ' B2 ', 'b2', 0], ['23514']);
    await denied(insert, [randomUUID(), firstParent, 'B3', 'b3', -1], ['23514']);
    await denied(insert, [randomUUID(), randomUUID(), 'B4', 'b4', 0], ['23503']);
    await denied('UPDATE app.floors SET version=10 WHERE id=$1', [id], ['42501']);
    await denied('UPDATE app.floors SET "buildingId"=$1 WHERE id=$2', [secondParent, id], ['42501']);
    await denied('DELETE FROM app.floors WHERE id=$1', [id], ['42501']);
    const event = randomUUID();
    await app.query('INSERT INTO app.floor_events(id,"floorId","actorUserId",action,"previousVersion","nextVersion","changedFields") VALUES($1,$2,$3,\'UPDATED\',1,2,ARRAY[\'sortOrder\'])', [event, id, actor]);
    await denied('UPDATE app.floor_events SET "changedFields"=ARRAY[\'name\'] WHERE id=$1', [event], ['42501']);
    await denied('DELETE FROM app.floor_events WHERE id=$1', [event], ['42501']);
    await denied('INSERT INTO app.floor_events(id,"floorId","actorUserId",action,"previousVersion","nextVersion","changedFields") VALUES($1,$2,$3,\'UPDATED\',NULL,2,ARRAY[\'name\'])', [randomUUID(), id, actor], ['23514']);
    await denied('INSERT INTO app.floor_events(id,"floorId","actorUserId",action,"previousVersion","nextVersion","changedFields") VALUES($1,$2,$3,\'UPDATED\',1,2,ARRAY[\'raw value\'])', [randomUUID(), id, actor], ['23514']);
    await app.query('ROLLBACK');
    await cleanup();
    probe = 'PASS_TEST_OWNED_ROLLBACK';
  }
  assert.equal(await snapshot(), before);
  assert.equal((await client.query('SELECT (SELECT count(*) FROM app.floors)+(SELECT count(*) FROM app.floor_events) AS n')).rows[0].n, '0');
  console.log(JSON.stringify({
    event: 'F19_MIGRATION_VERIFIED',
    target,
    timestamp: new Date().toISOString(),
    existingDataCredentialsIdentityMfaSessionsVersionsHistoryGrantsChecksTriggersPreserved: true,
    f01f02BootstrapPreserved: true,
    newFloorAndEventRows: 0,
    runtimeFlags: flags,
    probe,
    values: 'hidden'
  }));
} catch {
  if (app) await app.query('ROLLBACK').catch(() => { });
  await cleanup().catch(() => { });
  console.log(JSON.stringify({ event: 'F19_MIGRATION_FAILED', step, values: 'hidden' }));
  process.exitCode = 1;
} finally {
  if (app) await app.end().catch(() => { });
  if (client) await client.end().catch(() => { });
}
