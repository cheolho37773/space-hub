import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openF22Database } from './f22-fixture-support.mjs';
const client = await openF22Database();
const building = randomUUID(), floor = randomUUID(), policy = randomUUID();
let rejections = 0;
async function deny(sql, values, expected) {
  await client.query('SAVEPOINT floor_rejection');
  let actual;
  try { await client.query(sql, values); } catch (error) { actual = error.code; }
  await client.query('ROLLBACK TO SAVEPOINT floor_rejection');
  await client.query('RELEASE SAVEPOINT floor_rejection');
  assert.equal(actual, expected, 'Exact PostgreSQL rejection required');
  rejections++;
}
try {
  await client.query('BEGIN');
  await client.query("SET LOCAL lock_timeout='3s'");
  await client.query('INSERT INTO app.buildings(id,name,"nameKey","updatedAt") VALUES($1,$2,$2,now())', [building, 'floor-check-' + building]);
  await client.query('INSERT INTO app.floors(id,"buildingId",name,"nameKey","updatedAt") VALUES($1,$2,\'floor-check\',\'floor-check\',now())', [floor, building]);
  await client.query('INSERT INTO app.operating_policies(id,"floorId",mode) VALUES($1,$2,\'INHERIT\')', [policy, floor]);
  await deny('INSERT INTO app.operating_policies(id,"buildingId","floorId",mode) VALUES($1,$2,$3,\'WEEKLY\')', [randomUUID(), building, floor], '23514');
  await deny('INSERT INTO app.operating_policies(id,"floorId",mode) VALUES($1,$2,\'INHERIT\')', [randomUUID(), floor], '23505');
  await deny('INSERT INTO app.operating_policies(id,"floorId",mode) VALUES($1,$2,\'INHERIT\')', [randomUUID(), randomUUID()], '23503');
  await deny('UPDATE app.operating_policies SET "floorId"=$1,version=2 WHERE id=$2', [randomUUID(), policy], 'P0001');
  await deny('INSERT INTO app.operating_windows("policyId",weekday,"startMinute","endMinute") VALUES($1,0,0,1440)', [policy], 'P0001');
  await deny('UPDATE app.floors SET "operatingRevision"=2 WHERE id=$1', [floor], 'P0001');
  await client.query('UPDATE app.floors SET "operatingRevision"="operatingRevision"+1,"updatedAt"=clock_timestamp() WHERE id=$1', [floor]);
  assert.equal((await client.query('SELECT version FROM app.floors WHERE id=$1', [floor])).rows[0].version, 2);
  await client.query('DELETE FROM app.floors WHERE id=$1', [floor]);
  assert.equal((await client.query('SELECT count(*)::int AS count FROM app.operating_policies WHERE id=$1', [policy])).rows[0].count, 0);
  await client.query('ROLLBACK');
  assert.equal((await client.query('SELECT count(*)::int AS count FROM app.buildings WHERE id=$1', [building])).rows[0].count, 0);
  console.log(JSON.stringify({ event: 'F22_FLOOR_SQL_CONSTRAINTS', result: 'PASS', rejected: rejections, resourceVersion: true, cascade: true, rollbackResidual: 0 }));
} finally {
  await client.query('ROLLBACK').catch(() => {});
  await client.end();
}
