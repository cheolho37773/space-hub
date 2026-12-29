import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {openF22Database} from '../../backend/scripts/f22-fixture-support.mjs';
const m=JSON.parse(readFileSync(process.argv[2],'utf8'));
const hash=createHash('sha256').update(m.roles.member.cookie.split('=')[1]).digest('hex');
const db=await openF22Database();
try {
  await db.query('BEGIN');
  const sessions=(await db.query('SELECT id,"userId" FROM app.sessions WHERE "tokenHash"=$1 FOR UPDATE',[hash])).rows;
  assert.equal(sessions.length,1);assert.ok(m.owned.sessionIds.includes(sessions[0].id));assert.ok(m.owned.userIds.includes(sessions[0].userId));
  const rows=(await db.query('SELECT id,title,description,"organizerId","createdAt" FROM app.reservations WHERE "spaceId"=$1 FOR UPDATE',[m.targets.primary.spaceId])).rows;
  assert.equal(rows.length,1);const row=rows[0];assert.equal(row.title,'F25 independent synthetic private title');assert.equal(row.description,'F25 independent synthetic private detail');assert.equal(row.organizerId,sessions[0].userId);assert.equal(row.createdAt.toISOString(),'2026-12-04T05:49:05.819Z');
  const requests=await db.query('DELETE FROM app.reservation_requests WHERE "sessionId"=$1 AND "reservationId"=$2 RETURNING id',[sessions[0].id,row.id]);assert.equal(requests.rowCount,1);
  const reservations=await db.query('DELETE FROM app.reservations WHERE id=$1 AND "spaceId"=$2 RETURNING id',[row.id,m.targets.primary.spaceId]);assert.equal(reservations.rowCount,1);
  await db.query('COMMIT');
  const counts=(await db.query('SELECT (SELECT count(*)::int FROM app.reservations WHERE "spaceId"=$1) reservations,(SELECT count(*)::int FROM app.space_occupancies WHERE "spaceId"=$1) occupancies,(SELECT count(*)::int FROM app.reservation_requests WHERE "sessionId"=$2) requests',[m.targets.primary.spaceId,sessions[0].id])).rows[0];assert.deepEqual(counts,{reservations:0,occupancies:0,requests:0});
  const primary=(await db.query('SELECT (SELECT count(*)::int FROM app.buildings WHERE id=$1 AND status=\'ACTIVE\') buildings,(SELECT count(*)::int FROM app.floors WHERE "buildingId"=$1 AND status<>\'ACTIVE\') inactive_floors,(SELECT count(*)::int FROM app.spaces s JOIN app.floors f ON f.id=s."floorId" WHERE f."buildingId"=$1 AND s.status<>\'ACTIVE\') inactive_spaces',[m.targets.primary.buildingId])).rows[0];assert.deepEqual(primary,{buildings:1,inactive_floors:0,inactive_spaces:0});
  writeFileSync(new URL('../reports/F25/preparation-cleanup.json',import.meta.url),JSON.stringify({status:'PASS',ownSyntheticMatch:true,firstRequestCreatedAt:'2026-12-04T05:49:05.823Z',deletedOwnReservations:1,deletedOwnRequests:1,counts,primary},null,2));
  console.log('F25 own preparation cleanup PASS');
} finally {await db.query('ROLLBACK').catch(()=>{});await db.end();}
