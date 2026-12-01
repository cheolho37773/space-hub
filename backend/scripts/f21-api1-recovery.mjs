import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createTargetClient, assertDatabaseIdentity } from './bootstrap-settings.mjs';
const path = '.cache/F21/api1-recovery.json';
let client;
try {
  if (process.argv.slice(2).join(' ') !== 'test' || existsSync(path)) throw new Error();
  const verification = JSON.parse(readFileSync('.cache/F21/verification.json', 'utf8'));
  const run = verification.scopes['api-access-upload-concurrency'].attempts[0];
  const bounds = [run.startedAt, run.finishedAt];
  client = createTargetClient('migrate', 'test');
  await client.connect();
  await assertDatabaseIdentity(client, 'test');
  const buildings = (await client.query(`SELECT id,name FROM app.buildings WHERE name ~ '^f18\\.[a-f0-9-]+ main$' AND "createdAt" BETWEEN $1 AND $2 ORDER BY id`, bounds)).rows;
  const users = (await client.query(`SELECT id FROM app.users WHERE email ~ '^f11\\.[a-f0-9-]+@space-hub[.]invalid$' AND name='F09 Synthetic member' AND "createdAt" BETWEEN $1 AND $2 ORDER BY id`, bounds)).rows;
  assert.equal(buildings.length, 3);
  assert.equal(users.length, 6);
  const ids = users.map(row => row.id), parents = buildings.map(row => row.id);
  assert.equal((await client.query('SELECT count(*)::int AS n FROM app.spaces s JOIN app.floors f ON f.id=s."floorId" WHERE f."buildingId"=ANY($1::uuid[])', [parents])).rows[0].n, 0);
  assert.equal((await client.query('SELECT count(*)::int AS n FROM app.building_events WHERE "buildingId"=ANY($1::uuid[]) AND NOT("actorUserId"=ANY($2::uuid[]))', [parents, ids])).rows[0].n, 0);
  const record = { scope: 'F21 API attempt 1 setup recovery', bounds, startedAt: new Date().toISOString(), users: ids, buildings, result: 'OWNERSHIP_CONFIRMED_BEFORE_DELETE', note: 'Only synthetic IDs with exact failed-run time/namespace and actor linkage; no guessed browser context or rate-key deletion.' };
  writeFileSync(path, JSON.stringify(record, null, 2), { flag: 'wx', mode: 0o600 });
  await client.query('BEGIN');
  await client.query('DELETE FROM app.buildings WHERE id=ANY($1::uuid[])', [parents]);
  for (const table of ['member_role_events', 'member_status_events', 'membership_review_events']) {
    const actor = table === 'membership_review_events' ? 'actorId' : 'actorId';
    await client.query(`DELETE FROM app.${table} WHERE "userId"=ANY($1::uuid[]) OR "${actor}"=ANY($1::uuid[])`, [ids]);
  }
  for (const table of ['mfa_security_events', 'offline_mfa_recovery_requests', 'mfa_recovery_codes', 'mfa_enrollments', 'mfa_factors', 'sessions', 'password_credentials', 'member_security_events', 'membership_reviews']) {
    await client.query(`DELETE FROM app.${table} WHERE "userId"=ANY($1::uuid[])`, [ids]);
  }
  await client.query('DELETE FROM app.users WHERE id=ANY($1::uuid[])', [ids]);
  const original = JSON.parse(readFileSync('.cache/F21/preservation-test.json', 'utf8')).rows;
  const preserve = ['users', 'password_credentials', 'sessions', 'mfa_factors', 'mfa_security_events', 'member_security_events', 'buildings', 'building_events', 'floors', 'floor_events', 'spaces', 'space_events', 'space_amenities', 'amenities'];
  for (const table of preserve) {
    const row = (await client.query(`SELECT count(*)::text AS count,md5(COALESCE(jsonb_agg(to_jsonb(t)-'photoSet' ORDER BY (to_jsonb(t)-'photoSet')::text)::text,'[]')) AS digest FROM app.${table} t`)).rows[0];
    assert.ok(JSON.stringify(row) === JSON.stringify(original[table]));
  }
  await client.query('COMMIT');
  record.result = 'PASS'; record.finishedAt = new Date().toISOString(); record.preservedTables = preserve.length;
  writeFileSync(path, JSON.stringify(record, null, 2), { mode: 0o600 });
  console.log(JSON.stringify({ event: 'F21_API1_OWN_FIXTURE_RECOVERY', result: 'PASS', users: ids.length, buildings: parents.length, preservedTables: preserve.length, contextsAndRateKeys: 'unattributed transient hashes not guessed or deleted' }));
} catch (error) {
  await client?.query('ROLLBACK').catch(() => { });
  console.error(JSON.stringify({ event: 'F21_API1_RECOVERY_FAILED', code: /^[A-Z0-9_]{1,30}$/.test(error.code ?? '') ? error.code : 'CHECK_FAILED' }));
  process.exitCode = 1;
} finally {
  await client?.end();
}
