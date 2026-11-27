import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { BACKEND, toolEnvironment } from './settings.mjs';
import { createTargetClient, assertDatabaseIdentity } from './bootstrap-settings.mjs';

const KEY = 'UI03_RESOURCE_STATE_V1';
const local = ['buildings', 'building_events', 'floors', 'floor_events', 'spaces', 'space_events'];
let client, app;
let step = 'arguments';
const owned = [];
const without = (value, keys) => Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));
const sorted = values => values.sort((a, b) => a.id.localeCompare(b.id));

async function snapshot() {
  const resources = {};
  const unrelated = {};
  const tables = (await client.query("SELECT tablename FROM pg_tables WHERE schemaname='app' AND tablename<>'_prisma_migrations' ORDER BY tablename")).rows;
  for (const { tablename } of tables) {
    if (!/^[a-z_]+$/.test(tablename)) throw new Error();
    const rows = (await client.query(`SELECT to_jsonb(t) AS value FROM app.${tablename} t ORDER BY to_jsonb(t)::text`)).rows.map(row => row.value);
    (local.includes(tablename) ? resources : unrelated)[tablename] = rows;
  }
  unrelated.grants = (await client.query("SELECT table_schema,table_name,privilege_type FROM information_schema.role_table_grants WHERE grantee='space_hub_app' AND table_name<>ALL($1::text[]) ORDER BY 1,2,3", [['floors', 'floor_events', 'space_events', 'spaces']])).rows;
  unrelated.columnGrants = (await client.query("SELECT table_schema,table_name,column_name,privilege_type FROM information_schema.role_column_grants WHERE grantee='space_hub_app' AND table_name<>ALL($1::text[]) ORDER BY 1,2,3,4", [['floors', 'floor_events', 'space_events', 'spaces', 'building_events']])).rows;
  unrelated.checks = (await client.query("SELECT conrelid::regclass::text AS table_name,conname,pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE contype='c' AND connamespace='app'::regnamespace AND conrelid<>ALL(ARRAY['app.floors'::regclass,'app.floor_events'::regclass,'app.space_events'::regclass]) ORDER BY 1,2")).rows;
  unrelated.foreignKeys = (await client.query("SELECT conname,pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE contype='f' AND connamespace='app'::regnamespace ORDER BY conname")).rows;
  unrelated.triggers = (await client.query("SELECT tgrelid::regclass::text AS table_name,tgname,pg_get_triggerdef(oid) AS definition FROM pg_trigger WHERE NOT tgisinternal AND tgrelid IN(SELECT oid FROM pg_class WHERE relnamespace='app'::regnamespace) AND tgname<>ALL(ARRAY['buildings_parent_state','floors_parent_state','spaces_parent_state']) ORDER BY 1,2")).rows;
  unrelated.functions = (await client.query("SELECT proname,pg_get_functiondef(oid) AS definition FROM pg_proc WHERE pronamespace='app'::regnamespace AND proname<>ALL(ARRAY['protect_floor','check_resource_parent_state']) ORDER BY proname")).rows;
  unrelated.roles = (await client.query("SELECT rolname,rolsuper,rolcreaterole,rolcreatedb,rolreplication,rolbypassrls,rolcanlogin FROM pg_roles WHERE rolname IN ('space_hub_app','space_hub_migrator') ORDER BY rolname")).rows;
  return { resources, unrelated };
}

async function preservation(before) {
  const after = await snapshot();
  assert.deepEqual(after.unrelated, before.unrelated);
  const b = before.resources, a = after.resources;
  const buildings = new Map(b.buildings.map(row => [row.id, row]));
  const floors = new Map(b.floors.map(row => [row.id, row]));
  assert.deepEqual(a.buildings, b.buildings);
  assert.deepEqual(a.building_events.map(row => without(row, ['operationId'])), b.building_events);
  assert.ok(a.building_events.every(row => row.operationId === null));
  assert.deepEqual(sorted(a.floors.map(row => without(row, ['status']))), sorted(b.floors));
  for (const floor of a.floors) assert.equal(floor.status, buildings.get(floor.buildingId).status);
  for (const table of ['floor_events', 'space_events']) {
    const additions = ['source', 'migrationKey', 'operationId', 'cause', ...(table === 'floor_events' ? ['reason'] : [])];
    assert.deepEqual(sorted(a[table].filter(row => row.source === 'USER').map(row => without(row, additions))), sorted(b[table]));
    assert.ok(a[table].filter(row => row.source === 'USER').every(row => row.migrationKey === null && row.operationId === null && row.cause === null));
  }
  const initialized = a.floor_events.filter(row => row.source === 'SYSTEM_MIGRATION');
  assert.equal(initialized.length, b.floors.length);
  for (const row of initialized) {
    const floor = floors.get(row.floorId);
    assert.ok(floor);
    assert.equal(row.action, 'INITIALIZED');
    assert.equal(row.actorUserId, null);
    assert.equal(row.migrationKey, KEY);
    assert.equal(row.previousVersion, null);
    assert.equal(row.nextVersion, floor.version);
    assert.equal(row.reason, 'UI03 initial floor status derived from parent: ' + buildings.get(floor.buildingId).status);
  }
  const changed = b.spaces.filter(row => row.status === 'ACTIVE' && buildings.get(floors.get(row.floorId).buildingId).status === 'INACTIVE');
  const changedIds = new Set(changed.map(row => row.id));
  assert.equal(a.spaces.length, b.spaces.length);
  for (const previous of b.spaces) {
    const current = a.spaces.find(row => row.id === previous.id);
    if (!changedIds.has(previous.id)) assert.deepEqual(current, previous);
    else {
      assert.deepEqual(without(current, ['status', 'version', 'updatedAt']), without(previous, ['status', 'version', 'updatedAt']));
      assert.equal(current.status, 'INACTIVE');
      assert.equal(current.version, previous.version + 1);
      assert.ok(Date.parse(current.updatedAt) >= Date.parse(previous.updatedAt));
    }
  }
  const reconciled = a.space_events.filter(row => row.source === 'SYSTEM_MIGRATION');
  assert.deepEqual(reconciled.map(row => row.spaceId).sort(), [...changedIds].sort());
  for (const row of reconciled) {
    const previous = changed.find(space => space.id === row.spaceId);
    assert.equal(row.action, 'DEACTIVATED');
    assert.equal(row.actorUserId, null);
    assert.equal(row.migrationKey, KEY);
    assert.equal(row.previousVersion, previous.version);
    assert.equal(row.nextVersion, previous.version + 1);
  }
  return { floorInitializations: initialized.length, legacySpacesReconciled: changed.length };
}

async function legacyFixture() {
  for (let i = 0; i < 2; i++) {
    const building = randomUUID(), floor = randomUUID();
    owned.push(building);
    const name = 'UI03 ' + randomUUID();
    await client.query('INSERT INTO app.buildings(id,name,"nameKey","updatedAt") VALUES($1,$2,$3,now())', [building, name, name.toLowerCase()]);
    await client.query('INSERT INTO app.floors(id,"buildingId",name,"nameKey","updatedAt") VALUES($1,$2,\'B1\',\'b1\',now())', [floor, building]);
    await client.query('UPDATE app.floors SET "sortOrder"=3,"updatedAt"=now() WHERE id=$1', [floor]);
    for (let n = 0; n < 2; n++) {
      const id = randomUUID();
      await client.query('INSERT INTO app.spaces(id,"floorId",name,"nameKey",type,capacity,"updatedAt") VALUES($1,$2,$3,$3,\'MEETING_ROOM\',5,now())', [id, floor, 'room' + n]);
      if (n === 1) await client.query('UPDATE app.spaces SET status=\'INACTIVE\',"updatedAt"=now() WHERE id=$1', [id]);
    }
    if (i === 1) await client.query('UPDATE app.buildings SET status=\'INACTIVE\',"updatedAt"=now() WHERE id=$1', [building]);
  }
}

async function denied(sql, values, expected) {
  await app.query('SAVEPOINT ui03');
  let observed = false;
  try {
    await app.query(sql, values);
    await app.query('SET CONSTRAINTS ALL IMMEDIATE');
  } catch (error) {
    observed = expected.includes(error.code);
  }
  await app.query('ROLLBACK TO SAVEPOINT ui03');
  assert.equal(observed, true);
}

try {
  const args = process.argv.slice(2);
  if (args.length !== 1 || !['test', 'dev'].includes(args[0])) throw new Error();
  const target = args[0];
  step = 'identity';
  client = createTargetClient('migrate', target);
  await client.connect();
  await assertDatabaseIdentity(client, target);
  assert.equal((await client.query("SELECT NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='app' AND table_name='floors' AND column_name='status') AS ready")).rows[0].ready, true);
  const initial = await snapshot();
  if (target === 'test') {
    step = 'owned-legacy-fixture';
    await legacyFixture();
  }
  const before = await snapshot();
  step = 'deploy';
  const deployed = spawnSync(process.execPath, ['scripts/db.mjs', 'deploy', target], { cwd: BACKEND, env: toolEnvironment(), encoding: 'utf8', timeout: 120000 });
  if (deployed.error || deployed.status !== 0) {
    console.log(JSON.stringify({ event: 'UI03_MIGRATION_TOOL_FAILED', code: ((deployed.stdout ?? '') + (deployed.stderr ?? '')).match(/\bP\d{4}\b/)?.[0] ?? 'HIDDEN' }));
    throw new Error();
  }
  step = 'preservation';
  await assertDatabaseIdentity(client, target);
  const changes = await preservation(before);
  app = createTargetClient('app', target);
  await app.connect();
  const flags = (await app.query(`SELECT
    has_table_privilege(current_user,'app.spaces','DELETE') AS approved_space_delete,
    has_column_privilege(current_user,'app.floors','status','UPDATE') AS floor_status_write,
    NOT has_column_privilege(current_user,'app.floor_events','source','INSERT')
      AND NOT has_column_privilege(current_user,'app.floor_events','migrationKey','INSERT')
      AND NOT has_column_privilege(current_user,'app.space_events','source','INSERT')
      AND NOT has_column_privilege(current_user,'app.space_events','migrationKey','INSERT') AS system_source_unforgeable,
    NOT has_table_privilege(current_user,'app.floor_events','UPDATE') AND NOT has_table_privilege(current_user,'app.floor_events','DELETE')
      AND NOT has_table_privilege(current_user,'app.space_events','UPDATE') AND NOT has_table_privilege(current_user,'app.space_events','DELETE') AS events_append_only,
    (SELECT count(*)=3 FROM pg_trigger WHERE tgname=ANY(ARRAY['buildings_parent_state','floors_parent_state','spaces_parent_state']) AND tgdeferrable AND tginitdeferred) AS deferred_parent_constraints,
    NOT has_schema_privilege(current_user,'app','CREATE') AND NOT has_table_privilege(current_user,'app.bootstrap_state','SELECT') AS prior_security_preserved`)).rows[0];
  assert.ok(Object.values(flags).every(value => value === true));
  let probe = 'NOT_RUN_DEV';
  if (target === 'test') {
    step = 'owned-runtime-constraints-rollback';
    const building = owned[0];
    const floor = (await client.query('SELECT id FROM app.floors WHERE "buildingId"=$1', [building])).rows[0].id;
    await app.query('BEGIN');
    await denied('UPDATE app.buildings SET status=\'INACTIVE\',"updatedAt"=now() WHERE id=$1', [building], ['23514']);
    await denied('UPDATE app.floors SET status=\'INACTIVE\',"updatedAt"=now() WHERE id=$1', [floor], ['23514']);
    await denied('INSERT INTO app.floor_events(id,"floorId",source) VALUES($1,$2,\'SYSTEM_MIGRATION\')', [randomUUID(), floor], ['42501']);
    await denied('INSERT INTO app.space_events(id,"spaceId",source) VALUES($1,$2,\'USER\')', [randomUUID(), randomUUID()], ['42501']);
    await denied('DELETE FROM app.floor_events WHERE "floorId"=$1', [floor], ['42501']);
    await denied('UPDATE app.space_events SET reason=\'forged\'', [], ['42501']);
    await app.query('UPDATE app.buildings SET status=\'INACTIVE\',"updatedAt"=now() WHERE id=$1', [building]);
    await app.query('UPDATE app.floors SET status=\'INACTIVE\',"updatedAt"=now() WHERE id=$1', [floor]);
    await app.query('UPDATE app.spaces SET status=\'INACTIVE\',"updatedAt"=now() WHERE "floorId"=$1 AND status=\'ACTIVE\'', [floor]);
    await app.query('SET CONSTRAINTS ALL IMMEDIATE');
    const space = (await app.query('SELECT id FROM app.spaces WHERE "floorId"=$1 LIMIT 1', [floor])).rows[0].id;
    await app.query('DELETE FROM app.spaces WHERE id=$1', [space]);
    await app.query('ROLLBACK');
    probe = 'PASS_OWNED_LEGACY_SOURCE_PRIVILEGE_DEFERRED_AND_DELETE_ROLLBACK';
  }
  if (owned.length) await client.query('DELETE FROM app.buildings WHERE id=ANY($1::uuid[])', [owned]);
  const baselineChanges = await preservation(initial);
  console.log(JSON.stringify({ event: 'UI03_MIGRATION_VERIFIED', target, timestamp: new Date().toISOString(), changes, baselineChanges, unrelatedDataAuthRolesTriggersPreserved: true, runtimeFlags: flags, probe, values: 'hidden' }));
} catch {
  if (app) await app.query('ROLLBACK').catch(() => {});
  // Only explicitly owned test parents can be cleaned; never touch dev rows.
  if (client && owned.length) await client.query('DELETE FROM app.buildings WHERE id=ANY($1::uuid[])', [owned]).catch(() => {});
  console.log(JSON.stringify({ event: 'UI03_MIGRATION_FAILED', step, values: 'hidden' }));
  process.exitCode = 1;
} finally {
  if (app) await app.end().catch(() => {});
  if (client) await client.end().catch(() => {});
}
