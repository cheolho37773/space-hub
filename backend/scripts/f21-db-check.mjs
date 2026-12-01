import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createTargetClient, assertDatabaseIdentity } from './bootstrap-settings.mjs';
let client;
let stage = 'arguments';
try {
  if (process.argv.slice(2).join(' ') !== 'test') throw new Error();
  client = createTargetClient('migrate', 'test');
  await client.connect();
  await assertDatabaseIdentity(client, 'test');
  stage = 'column-privileges';
  const grants = (await client.query(`SELECT
    has_column_privilege('space_hub_app','app.spaces','photoSet','UPDATE') AS photos,
    has_column_privilege('space_hub_app','app.spaces','version','UPDATE') AS version,
    has_column_privilege('space_hub_app','app.space_photos','position','UPDATE') AS position,
    has_column_privilege('space_hub_app','app.space_photos','storageObjectId','UPDATE') AS object,
    has_table_privilege('space_hub_app','app.space_events','UPDATE') AS events`)).rows[0];
  assert.deepEqual(grants, { photos: true, version: false, position: true, object: false, events: false });
  await client.query('BEGIN');
  const building = randomUUID(), floor = randomUUID(), space = randomUUID(), objects = [randomUUID(), randomUUID()], photos = [randomUUID(), randomUUID()];
  const name = 'f21-db-' + randomUUID();
  await client.query('INSERT INTO app.buildings(id,name,"nameKey","updatedAt") VALUES($1,$2,$2,now())', [building, name]);
  await client.query('INSERT INTO app.floors(id,"buildingId",name,"nameKey","sortOrder","updatedAt") VALUES($1,$2,$3,$4,0,now())', [floor, building, 'F21', 'f21']);
  await client.query('INSERT INTO app.spaces(id,"floorId",name,"nameKey",type,capacity,"updatedAt") VALUES($1,$2,$3,$4,$5,5,now())', [space, floor, 'Room', 'room', 'MEETING_ROOM']);
  stage = 'journal-and-ordered-set';
  for (let i = 0; i < 2; i++) {
    await client.query(`INSERT INTO app.photo_storage_objects(id,"keyId","leaseUntil") VALUES($1,'photos-test-v1',clock_timestamp()+interval '5 minutes')`, [objects[i]]);
    await client.query(`UPDATE app.photo_storage_objects SET "cipherSha256"=$2,"cipherByteSize"=32 WHERE id=$1`, [objects[i], 'a'.repeat(64)]);
    await client.query('INSERT INTO app.space_photos(id,"spaceId","storageObjectId",position,width,height,"byteSize") VALUES($1,$2,$3,$4,1,1,4)', [photos[i], space, objects[i], i]);
    await client.query("UPDATE app.photo_storage_objects SET state='ATTACHED' WHERE id=$1", [objects[i]]);
  }
  let row = (await client.query('UPDATE app.spaces SET "photoSet"=$2 WHERE id=$1 RETURNING version', [space, photos.join(',')])).rows[0];
  assert.equal(row.version, 2);
  await client.query('SET CONSTRAINTS ALL IMMEDIATE');
  await client.query('SET CONSTRAINTS ALL DEFERRED');
  stage = 'deferred-reorder-single-epoch';
  await client.query('UPDATE app.space_photos SET position=1-position WHERE "spaceId"=$1', [space]);
  row = (await client.query('UPDATE app.spaces SET "photoSet"=$2 WHERE id=$1 RETURNING version', [space, [...photos].reverse().join(',')])).rows[0];
  assert.equal(row.version, 3);
  await client.query('SET CONSTRAINTS ALL IMMEDIATE');
  row = (await client.query('UPDATE app.spaces SET "photoSet"=$2 WHERE id=$1 RETURNING version', [space, [...photos].reverse().join(',')])).rows[0];
  assert.equal(row.version, 3);
  stage = 'invalid-set-rejected';
  await client.query('SAVEPOINT invalid_set');
  await assert.rejects(() => client.query('UPDATE app.spaces SET "photoSet"=\'\' WHERE id=$1', [space]), error => error.code === '23514');
  await client.query('ROLLBACK TO SAVEPOINT invalid_set');
  stage = 'parent-cascade-journal-retained';
  await client.query('DELETE FROM app.buildings WHERE id=$1', [building]);
  assert.equal((await client.query('SELECT count(*)::int AS n FROM app.space_photos WHERE "spaceId"=$1', [space])).rows[0].n, 0);
  const states = (await client.query('SELECT state FROM app.photo_storage_objects WHERE id=ANY($1::uuid[]) ORDER BY id', [objects])).rows;
  assert.deepEqual(states.map(row => row.state), ['DELETE_PENDING', 'DELETE_PENDING']);
  await client.query('ROLLBACK');
  console.log(JSON.stringify({ event: 'F21_DB_CHECK', passed: true, synthetic: 'rolled_back', cases: 6 }));
} catch (error) {
  await client?.query('ROLLBACK').catch(() => { });
  console.error(JSON.stringify({ event: 'F21_DB_CHECK_FAILED', stage, code: /^[A-Z0-9_]{1,30}$/.test(error.code ?? '') ? error.code : 'CHECK_FAILED', values: 'hidden' }));
  process.exitCode = 1;
} finally {
  await client?.end();
}
