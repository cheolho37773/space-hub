import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { BACKEND, toolEnvironment } from './settings.mjs';
import { createTargetClient, assertDatabaseIdentity } from './bootstrap-settings.mjs';
import { buildingName } from '../dist/src/modules/buildings/building-policy.js';

let client, app;
let step = 'arguments';
const own = [];
const added = ['spaces', 'space_events', 'space_amenities', 'amenities'];

async function snapshot() {
  const result = {};
  const tables = (await client.query("SELECT tablename FROM pg_tables WHERE schemaname='app' AND tablename<>'_prisma_migrations' ORDER BY tablename")).rows;
  for (const { tablename: table } of tables) {
    if (added.includes(table)) continue;
    if (!/^[a-z_]+$/.test(table)) throw new Error('Invalid table');
    result[table] = (await client.query(`SELECT to_jsonb(t) AS value FROM app.${table} t ${table === 'users' ? 'WHERE NOT(id=ANY($1::uuid[]))' : ''} ORDER BY to_jsonb(t)::text`, table === 'users' ? [own] : [])).rows;
  }
  result.grants = (await client.query("SELECT table_schema,table_name,privilege_type FROM information_schema.role_table_grants WHERE grantee='space_hub_app' AND table_name<>ALL($1::text[]) AND NOT(table_schema='app' AND table_name IN ('buildings','floors') AND privilege_type='DELETE') ORDER BY table_schema,table_name,privilege_type", [added])).rows;
  result.columnGrants = (await client.query("SELECT table_schema,table_name,column_name,privilege_type FROM information_schema.role_column_grants WHERE grantee='space_hub_app' AND table_name<>ALL($1::text[]) ORDER BY table_schema,table_name,column_name,privilege_type", [added])).rows;
  result.checks = (await client.query("SELECT conrelid::regclass::text AS table_name,conname,pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE contype='c' AND connamespace='app'::regnamespace AND conrelid IN(SELECT oid FROM pg_class WHERE relnamespace='app'::regnamespace AND relname<>ALL($1::text[])) ORDER BY table_name,conname", [added])).rows;
  result.triggers = (await client.query("SELECT tgrelid::regclass::text AS table_name,tgname,pg_get_triggerdef(oid) AS definition FROM pg_trigger WHERE NOT tgisinternal AND tgrelid IN(SELECT oid FROM pg_class WHERE relnamespace='app'::regnamespace AND relname<>ALL($1::text[])) ORDER BY table_name,tgname", [added])).rows;
  result.foreignKeys = (await client.query("SELECT conrelid::regclass::text AS table_name,conname,pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE contype='f' AND connamespace='app'::regnamespace AND conname<>ALL($1::text[]) AND conrelid IN(SELECT oid FROM pg_class WHERE relnamespace='app'::regnamespace AND relname<>ALL($2::text[])) ORDER BY table_name,conname", [['floors_buildingId_fkey', 'building_events_buildingId_fkey', 'floor_events_floorId_fkey'], added])).rows;
  return JSON.stringify(result);
}

async function denied(sql, values, codes) {
  await app.query('SAVEPOINT f20');
  let blocked = false;
  try {
    await app.query(sql, values);
  } catch (error) {
    blocked = codes.includes(error.code);
  }
  await app.query('ROLLBACK TO SAVEPOINT f20');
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
  assert.equal((await client.query("SELECT to_regclass('app.spaces') IS NULL AND to_regclass('app.space_events') IS NULL AS ready")).rows[0].ready, true);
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
      event: 'F20_MIGRATION_TOOL_FAILED',
      code: ((result.stdout ?? '') + (result.stderr ?? '')).match(/\bP\d{4}\b/)?.[0] ?? 'HIDDEN'
    }));
    throw new Error();
  }
  step = 'preservation';
  await assertDatabaseIdentity(client, target);
  assert.equal(await snapshot(), before);
  assert.equal((await client.query('SELECT (SELECT count(*) FROM app.spaces)+(SELECT count(*) FROM app.space_events) AS n')).rows[0].n, '0');
  app = createTargetClient('app', target);
  await app.connect();
  assert.deepEqual((await app.query('SELECT code,name,"sortOrder" FROM app.amenities ORDER BY "sortOrder"')).rows, [
    { code: 'MONITOR', name: '모니터', sortOrder: 0 }, { code: 'PROJECTOR', name: '프로젝터', sortOrder: 1 },
    { code: 'WHITEBOARD', name: '화이트보드', sortOrder: 2 }, { code: 'VIDEO_CONFERENCE', name: '화상회의', sortOrder: 3 }
  ]);
  const flags = (await app.query(`SELECT
    has_table_privilege(current_user,'app.buildings','DELETE') AND has_table_privilege(current_user,'app.floors','DELETE') AS approved_parent_delete,
    NOT has_table_privilege(current_user,'app.spaces','DELETE') AS direct_space_delete_denied,
    NOT has_table_privilege(current_user,'app.building_events','DELETE') AND NOT has_table_privilege(current_user,'app.floor_events','DELETE')
      AND NOT has_table_privilege(current_user,'app.space_events','DELETE') AND NOT has_table_privilege(current_user,'app.space_events','UPDATE') AS direct_event_mutation_denied,
    has_table_privilege(current_user,'app.amenities','SELECT') AND NOT has_table_privilege(current_user,'app.amenities','INSERT')
      AND NOT has_table_privilege(current_user,'app.amenities','DELETE') AS shared_catalog_readonly,
    (SELECT count(*)=3 FROM pg_constraint WHERE connamespace='app'::regnamespace AND conname=ANY(ARRAY['floors_buildingId_fkey','building_events_buildingId_fkey','floor_events_floorId_fkey']) AND confdeltype='c') AS approved_existing_fk_cascade,
    NOT has_schema_privilege(current_user,'app','CREATE') AND NOT has_table_privilege(current_user,'app.bootstrap_state','SELECT') AS legacy_security_preserved`)).rows[0];
  assert.ok(Object.values(flags).every(value => value === true));
  let probe = 'NOT_RUN_DEV';
  if (target === 'test') {
    step = 'owned-space-constraint-cascade-rollback';
    const actor = randomUUID();
    await client.query('INSERT INTO app.users(id,email,name,status,role,"updatedAt") VALUES($1,$2,$3,\'ACTIVE\',\'SUPER_ADMIN\',now())', [actor, 'f20.' + randomUUID() + '@space-hub.invalid', 'F20 synthetic actor']);
    own.push(actor);
    await app.query('BEGIN');
    const parents = [randomUUID(), randomUUID()], floors = [randomUUID(), randomUUID()], spaces = [randomUUID(), randomUUID()];
    const amenities = (await app.query('SELECT id FROM app.amenities ORDER BY "sortOrder"')).rows.map(r => r.id);
    for (let i = 0; i < 2; i++) {
      const name = 'F20 ' + randomUUID();
      await app.query('INSERT INTO app.buildings(id,name,"nameKey","updatedAt") VALUES($1,$2,$3,now())', [parents[i], name, buildingName(name).nameKey]);
      await app.query('INSERT INTO app.floors(id,"buildingId",name,"nameKey","updatedAt") VALUES($1,$2,\'B1\',\'b1\',now())', [floors[i], parents[i]]);
      await app.query('INSERT INTO app.building_events(id,"buildingId","actorUserId",action,"previousVersion","nextVersion","changedFields") VALUES($1,$2,$3,\'CREATED\',NULL,1,ARRAY[\'name\',\'address\',\'locationGuide\',\'status\'])', [randomUUID(), parents[i], actor]);
      await app.query('INSERT INTO app.floor_events(id,"floorId","actorUserId",action,"previousVersion","nextVersion","changedFields") VALUES($1,$2,$3,\'CREATED\',NULL,1,ARRAY[\'name\',\'sortOrder\'])', [randomUUID(), floors[i], actor]);
      await app.query('INSERT INTO app.spaces(id,"floorId",name,"nameKey",type,capacity,"updatedAt") VALUES($1,$2,\'Room\',\'room\',\'MEETING_ROOM\',5,now())', [spaces[i], floors[i]]);
      await app.query('INSERT INTO app.space_events(id,"spaceId","actorUserId",action,"previousVersion","nextVersion","changedFields") VALUES($1,$2,$3,\'CREATED\',NULL,1,ARRAY[\'name\',\'type\',\'capacity\',\'guide\',\'amenities\',\'status\'])', [randomUUID(), spaces[i], actor]);
    }
    await app.query('UPDATE app.spaces SET "amenitySet"=$1 WHERE id=$2', [amenities[0], spaces[0]]);
    await app.query('INSERT INTO app.space_amenities("spaceId","amenityId") VALUES($1,$2)', [spaces[0], amenities[0]]);
    await app.query('UPDATE app.spaces SET "amenitySet"=$1,name=\'Room changed\',"nameKey"=\'room changed\' WHERE id=$2', [amenities[1], spaces[0]]);
    await app.query('DELETE FROM app.space_amenities WHERE "spaceId"=$1', [spaces[0]]);
    await app.query('INSERT INTO app.space_amenities("spaceId","amenityId") VALUES($1,$2)', [spaces[0], amenities[1]]);
    await app.query('SET CONSTRAINTS ALL IMMEDIATE');
    assert.equal((await app.query('SELECT version FROM app.spaces WHERE id=$1', [spaces[0]])).rows[0].version, 3);
    assert.equal((await app.query('SELECT version FROM app.floors WHERE id=$1', [floors[0]])).rows[0].version, 1);
    await app.query('SET CONSTRAINTS ALL DEFERRED');
    await app.query('SAVEPOINT mismatch');
    let mismatch = false;
    try {
      await app.query('DELETE FROM app.space_amenities WHERE "spaceId"=$1', [spaces[0]]);
      await app.query('SET CONSTRAINTS ALL IMMEDIATE');
    } catch (error) {
      mismatch = error.code === '23514';
    }
    await app.query('ROLLBACK TO SAVEPOINT mismatch');
    assert.equal(mismatch, true);
    await denied('DELETE FROM app.space_events WHERE "spaceId"=$1', [spaces[0]], ['42501']);
    await denied('DELETE FROM app.building_events WHERE "buildingId"=$1', [parents[0]], ['42501']);
    await denied('DELETE FROM app.floor_events WHERE "floorId"=$1', [floors[0]], ['42501']);
    await denied('DELETE FROM app.spaces WHERE id=$1', [spaces[0]], ['42501']);
    await denied('UPDATE app.spaces SET version=99 WHERE id=$1', [spaces[0]], ['42501']);
    await denied('INSERT INTO app.spaces(id,"floorId",name,"nameKey",type,capacity,"updatedAt") VALUES($1,$2,\'Other\',\'other\',\'MEETING_ROOM\',0,now())', [randomUUID(), floors[0]], ['23514']);
    await app.query('DELETE FROM app.floors WHERE id=$1', [floors[0]]);
    assert.equal((await app.query('SELECT count(*)::int AS n FROM app.spaces WHERE id=$1', [spaces[0]])).rows[0].n, 0);
    assert.equal((await app.query('SELECT count(*)::int AS n FROM app.space_events WHERE "spaceId"=$1', [spaces[0]])).rows[0].n, 0);
    assert.equal((await app.query('SELECT count(*)::int AS n FROM app.space_amenities WHERE "spaceId"=$1', [spaces[0]])).rows[0].n, 0);
    assert.equal((await app.query('SELECT count(*)::int AS n FROM app.spaces WHERE id=$1', [spaces[1]])).rows[0].n, 1);
    await app.query('DELETE FROM app.buildings WHERE id=$1', [parents[1]]);
    assert.equal((await app.query('SELECT count(*)::int AS n FROM app.floors WHERE id=$1', [floors[1]])).rows[0].n, 0);
    assert.equal((await app.query('SELECT count(*)::int AS n FROM app.spaces WHERE id=$1', [spaces[1]])).rows[0].n, 0);
    assert.equal((await app.query('SELECT count(*)::int AS n FROM app.users WHERE id=$1', [actor])).rows[0].n, 1);
    assert.equal((await app.query('SELECT count(*)::int AS n FROM app.amenities')).rows[0].n, 4);
    await app.query('SET CONSTRAINTS ALL IMMEDIATE');
    await app.query('ROLLBACK');
    await cleanup();
    probe = 'PASS_TEST_OWNED_DEFERRED_AND_CASCADE_ROLLBACK';
  }
  assert.equal(await snapshot(), before);
  assert.equal((await client.query('SELECT (SELECT count(*) FROM app.spaces)+(SELECT count(*) FROM app.space_events) AS n')).rows[0].n, '0');
  console.log(JSON.stringify({
    event: 'F20_MIGRATION_VERIFIED',
    target,
    timestamp: new Date().toISOString(),
    existingDataCredentialsIdentityMfaSessionsVersionsHistoryGrantsChecksTriggersPreserved: true,
    f01f02BootstrapPreserved: true,
    newSpaceAndEventRows: 0,
    runtimeFlags: flags,
    probe,
    values: 'hidden'
  }));
} catch {
  if (app) await app.query('ROLLBACK').catch(() => { });
  await cleanup().catch(() => { });
  console.log(JSON.stringify({ event: 'F20_MIGRATION_FAILED', step, values: 'hidden' }));
  process.exitCode = 1;
} finally {
  if (app) await app.end().catch(() => { });
  if (client) await client.end().catch(() => { });
}
