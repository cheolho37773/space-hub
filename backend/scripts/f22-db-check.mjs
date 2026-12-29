import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BACKEND } from './settings.mjs';
import { openF22Database } from './f22-fixture-support.mjs';

const file = join(BACKEND, '.cache/F22/migration-before.json');
async function preservation(client, tables) {
  const counts = {};
  for (const table of tables) {
    if (!/^[a-z_]+$/.test(table)) throw new Error('F22_SNAPSHOT_TABLE_INVALID');
    counts[table] = Number((await client.query(`SELECT count(*) AS count FROM app."${table}"`)).rows[0].count);
  }
  const resources = {};
  for (const table of ['buildings', 'floors', 'spaces']) {
    resources[table] = (await client.query(`SELECT id,status,version FROM app.${table} ORDER BY id`)).rows;
  }
  const users = (await client.query('SELECT count(*)::int AS count,COALESCE(sum("authVersion"),0)::text AS auth,COALESCE(sum("statusVersion"),0)::text AS status,COALESCE(sum("profileVersion"),0)::text AS profile FROM app.users')).rows[0];
  return { counts, resources, users };
}

async function rollbackChecks(client) {
  const building = randomUUID(), floor = randomUUID(), space = randomUUID(), policy = randomUUID(), spacePolicy = randomUUID(), actor = randomUUID();
  const name = 'f22 rollback ' + randomUUID();
  let rejected = 0;
  const deny = async (sql, values = [], expected = 'P0001') => {
    await client.query('SAVEPOINT f22_rejection');
    let actual = null;
    try { await client.query(sql, values); }
    catch (error) { actual = error.code ?? 'UNKNOWN'; }
    await client.query('ROLLBACK TO SAVEPOINT f22_rejection');
    await client.query('RELEASE SAVEPOINT f22_rejection');
    if (actual !== expected) console.error(JSON.stringify({ event: 'F22_DB_UNEXPECTED_REJECTION', check: rejected + 1, expected, actual, values: 'hidden' }));
    assert.equal(actual, expected, 'Expected exact F22 SQLSTATE');
    rejected++;
  };
  await client.query('BEGIN');
  try {
    await client.query("SET LOCAL lock_timeout='3s'");
    await client.query('INSERT INTO app.buildings(id,name,"nameKey","updatedAt") VALUES($1,$2,$2,now())', [building, name]);
    await client.query('INSERT INTO app.floors(id,"buildingId",name,"nameKey","sortOrder","updatedAt") VALUES($1,$2,\'f22\',\'f22\',0,now())', [floor, building]);
    await client.query('INSERT INTO app.spaces(id,"floorId",name,"nameKey",type,capacity,"updatedAt") VALUES($1,$2,\'f22\',\'f22\',\'MEETING_ROOM\',1,now())', [space, floor]);
    await client.query("INSERT INTO app.operating_policies(id,\"buildingId\",mode) VALUES($1,$2,'WEEKLY')", [policy, building]);
    await client.query("INSERT INTO app.operating_policies(id,\"spaceId\",mode) VALUES($1,$2,'INHERIT')", [spacePolicy, space]);
    await deny("INSERT INTO app.operating_policies(id,\"buildingId\",mode) VALUES($1,$2,'WEEKLY')", [randomUUID(), building], '23505');
    await deny("INSERT INTO app.operating_policies(id,\"buildingId\",\"spaceId\",mode) VALUES($1,$2,$3,'WEEKLY')", [randomUUID(), building, space], '23514');
    await deny('INSERT INTO app.operating_windows("policyId",weekday,"startMinute","endMinute") VALUES($1,0,0,1440)', [spacePolicy]);
    await deny('INSERT INTO app.operating_windows("policyId",weekday,"startMinute","endMinute") VALUES($1,7,0,1440)', [policy], '23514');
    await deny('INSERT INTO app.operating_windows("policyId",weekday,"startMinute","endMinute") VALUES($1,0,60,60)', [policy], '23514');
    await client.query('INSERT INTO app.operating_windows("policyId",weekday,"startMinute","endMinute") VALUES($1,0,0,60)', [policy]);
    await deny('INSERT INTO app.operating_windows("policyId",weekday,"startMinute","endMinute") VALUES($1,0,30,90)', [policy]);
    for (const start of [120, 240, 360]) await client.query('INSERT INTO app.operating_windows("policyId",weekday,"startMinute","endMinute") VALUES($1,0,$2,$3)', [policy, start, start + 60]);
    await deny('INSERT INTO app.operating_windows("policyId",weekday,"startMinute","endMinute") VALUES($1,0,480,540)', [policy]);
    await deny('UPDATE app.buildings SET version=version+1 WHERE id=$1', [building]);
    await deny('UPDATE app.spaces SET version=version+1 WHERE id=$1', [space]);
    await client.query('UPDATE app.buildings SET "operatingRevision"="operatingRevision"+1 WHERE id=$1', [building]);
    await client.query('UPDATE app.spaces SET "operatingRevision"="operatingRevision"+1 WHERE id=$1', [space]);
    assert.equal((await client.query('SELECT version FROM app.buildings WHERE id=$1', [building])).rows[0].version, 2);
    assert.equal((await client.query('SELECT version FROM app.spaces WHERE id=$1', [space])).rows[0].version, 2);
    await client.query("INSERT INTO app.users(id,email,name,\"updatedAt\") VALUES($1,$2,'F22 rollback',now())", [actor, 'f22.' + actor + '@space-hub.invalid']);
    await client.query("INSERT INTO app.operating_closures(\"policyId\",date) VALUES($1,'2026-12-02')", [spacePolicy]);
    await deny("INSERT INTO app.operating_closures(\"policyId\",date) VALUES($1,'2026-12-02')", [spacePolicy], '23505');
    await deny("INSERT INTO app.operating_closures(\"policyId\",date) VALUES($1,'2026-12-02')", [randomUUID()], '23503');
    await client.query("INSERT INTO app.operating_policy_events(id,\"policyId\",\"actorUserId\",action,\"previousVersion\",\"nextVersion\",\"changedFields\") VALUES($1,$2,$3,'CLOSURE_ADDED',0,1,ARRAY['closures'])", [randomUUID(), spacePolicy, actor]);
    await client.query('DELETE FROM app.buildings WHERE id=$1', [building]);
    for (const table of ['operating_policies', 'operating_windows', 'operating_closures', 'operating_policy_events']) {
      const key = table === 'operating_policies' ? 'id' : 'policyId';
      assert.equal(Number((await client.query(`SELECT count(*) AS count FROM app.${table} WHERE "${key}"=ANY($1::uuid[])`, [[policy, spacePolicy]])).rows[0].count), 0);
    }
    // Force deferred constraints before ending the uncommitted synthetic scenario.
    await client.query('SET CONSTRAINTS ALL IMMEDIATE');
    return { rejected, cascade: true, resourceVersion: true };
  } finally { await client.query('ROLLBACK'); }
}

export async function checkF22Database(command) {
  if (!['baseline', 'verify'].includes(command)) throw new Error('F22_DB_CHECK_ARGUMENTS_INVALID');
  const client = await openF22Database({ requireApplied: command === 'verify', readOnly: command === 'baseline' });
  try {
    if (command === 'baseline') {
      const tables = (await client.query("SELECT tablename FROM pg_tables WHERE schemaname='app' AND tablename NOT LIKE 'operating_%' ORDER BY tablename")).rows.map(row => row.tablename);
      const before = await preservation(client, tables.filter(table => table !== '_prisma_migrations'));
      mkdirSync(join(BACKEND, '.cache/F22'), { recursive: true, mode: 0o700 });
      writeFileSync(file, JSON.stringify(before), { flag: 'wx', mode: 0o600 });
      console.log(JSON.stringify({ event: 'F22_MIGRATION_BASELINE', oldTables: Object.keys(before.counts).length, resourceCount: Object.values(before.resources).reduce((n, rows) => n + rows.length, 0), values: 'hidden' }));
    } else {
      const before = JSON.parse(readFileSync(file, 'utf8'));
      const after = await preservation(client, Object.keys(before.counts));
      assert.deepEqual(after, before, 'Existing safe counts/resource versions must be preserved');
      const defaults = (await client.query(`SELECT
        (SELECT count(*)::int FROM app.buildings) AS buildings,
        (SELECT count(*)::int FROM app.operating_policies WHERE "buildingId" IS NOT NULL AND mode='WEEKLY' AND version=1) AS policies,
        (SELECT count(*)::int FROM app.operating_windows w JOIN app.operating_policies p ON p.id=w."policyId" WHERE p."buildingId" IS NOT NULL AND w."startMinute"=0 AND w."endMinute"=1440) AS windows`)).rows[0];
      assert.equal(defaults.policies, defaults.buildings);
      assert.equal(defaults.windows, defaults.buildings * 7);
      const constraints = await rollbackChecks(client);
      assert.deepEqual(await preservation(client, Object.keys(before.counts)), before, 'Rollback must preserve existing safe state');
      console.log(JSON.stringify({ event: 'F22_DB_BOUNDARIES_PASS', oldTablesPreserved: true, default24h: true, rollback: true, ...constraints, values: 'hidden' }));
    }
  } finally { await client.end(); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 4 || process.argv[3] !== 'dev') throw new Error();
    await checkF22Database(process.argv[2]);
  } catch {
    console.error(JSON.stringify({ event: 'F22_DB_CHECK_FAILED', values: 'hidden', state: 'preserved' }));
    process.exitCode = 1;
  }
}
