import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { openF22Database } from '../../backend/scripts/f22-fixture-support.mjs';
const attempt = Number(process.argv[2]);
assert.ok([1, 2, 3, 4, 5].includes(attempt));
const manifest = JSON.parse(readFileSync(process.argv[3], 'utf8'));
assert.ok(manifest.ready && manifest.syntheticOnly && manifest.cleanupOwnedOnly);
const target = manifest.targets.primary;
assert.ok(manifest.owned.buildingIds.includes(target.buildingId));
assert.ok(manifest.owned.spaceIds.includes(target.spaceId));
const date = new Date(Date.now() + 86400000 + 32400000).toISOString().slice(0, 10);
const role = attempt === 5 ? 'admin' : 'member';
const memberHash = createHash('sha256').update(manifest.roles[role].cookie.split('=')[1]).digest('hex');
const db = await openF22Database(), blocker = await openF22Database();
const observations = [];
let stage = 'prepare', passed = false, transaction = false;
const pendingRequests = [];
const activeFloors = (await db.query("SELECT id FROM app.floors WHERE \"buildingId\"=$1 AND status='ACTIVE'",[target.buildingId])).rows.map(row=>row.id);
const activeSpaces = (await db.query("SELECT s.id FROM app.spaces s JOIN app.floors f ON f.id=s.\"floorId\" WHERE f.\"buildingId\"=$1 AND s.status='ACTIVE'",[target.buildingId])).rows.map(row=>row.id);
assert.ok(activeFloors.every(id=>manifest.owned.floorIds.includes(id)));
assert.ok(activeSpaces.every(id=>manifest.owned.spaceIds.includes(id)));
const memberSession = (await db.query('SELECT id,"userId","absoluteExpiresAt","idleExpiresAt" FROM app.sessions WHERE "tokenHash"=$1', [memberHash])).rows[0];
assert.ok(manifest.owned.sessionIds.includes(memberSession.id));
assert.ok(manifest.owned.userIds.includes(memberSession.userId));
const payload = (hour = '10:00') => ({ title: 'F25 independent synthetic private title', description: 'F25 independent synthetic private detail', startAt: `${date}T${hour}:00+09:00`, endAt: `${date}T${hour.slice(0, 2)}:30:00+09:00` });
function request(value = payload()) {
  const pending = send(value);
  pendingRequests.push(pending);
  return pending;
}
async function send(value) {
  const response = await fetch(`${manifest.baseUrl}/api/spaces/${target.spaceId}/reservations`, { method: 'POST', headers: { Origin: manifest.origin, Cookie: manifest.roles[role].cookie, 'X-CSRF-Token': manifest.roles[role].csrf, 'Idempotency-Key': randomUUID(), 'Content-Type': 'application/json' }, body: JSON.stringify(value), signal: AbortSignal.timeout(8000) });
  const data = await response.json();
  assert.match(response.headers.get('cache-control') ?? '', /no-store/);
  assert.ok(!JSON.stringify(data).includes('private title') && !JSON.stringify(data).includes('private detail'));
  return { status: response.status, data };
}
async function zero() {
  const row = (await db.query(`SELECT
    (SELECT count(*)::int FROM app.reservations WHERE "spaceId"=$1) AS reservations,
    (SELECT count(*)::int FROM app.space_occupancies WHERE "spaceId"=$1) AS occupancies,
    (SELECT count(*)::int FROM app.reservation_participants p JOIN app.reservations r ON r.id=p."reservationId" WHERE r."spaceId"=$1) AS participants,
    (SELECT count(*)::int FROM app.reservation_changes p JOIN app.reservations r ON r.id=p."reservationId" WHERE r."spaceId"=$1) AS changes,
    (SELECT count(*)::int FROM app.outbox_events p JOIN app.reservations r ON r.id=p."reservationId" WHERE r."spaceId"=$1) AS outbox,
    (SELECT count(*)::int FROM app.reservation_requests WHERE "sessionId"=$2) AS requests`, [target.spaceId, memberSession.id])).rows[0];
  assert.ok(Object.values(row).every(value => value === 0));
}
async function blocked() {
  const pid = (await blocker.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  for (let i = 0; i < 80; i++) {
    const count = (await db.query('SELECT count(*)::int AS n FROM pg_stat_activity WHERE $1::int=ANY(pg_blocking_pids(pid))', [pid])).rows[0].n;
    if (count > 0) return;
    await delay(10);
  }
  throw new Error('ACTUAL_LOCK_WAIT_NOT_OBSERVED');
}
async function begin() { await blocker.query('BEGIN'); transaction = true; }
async function commit() { await blocker.query('COMMIT'); transaction = false; }
try {
  await zero();
  if(attempt < 4) {
  for (const [table, id, code] of [['buildings',target.buildingId,'BUILDING_NOT_FOUND'],['floors',target.floorId,'FLOOR_NOT_FOUND'],['spaces',target.spaceId,'SPACE_NOT_FOUND']]) {
    stage = `parent-${table}-changes-during-lock-wait`;
    await begin();
    if (table === 'buildings') {
      await blocker.query("UPDATE app.spaces SET status='INACTIVE' WHERE \"floorId\" IN (SELECT id FROM app.floors WHERE \"buildingId\"=$1)",[id]);
      await blocker.query("UPDATE app.floors SET status='INACTIVE' WHERE \"buildingId\"=$1",[id]);
    } else if (table === 'floors') await blocker.query("UPDATE app.spaces SET status='INACTIVE' WHERE \"floorId\"=$1",[id]);
    await blocker.query(`UPDATE app.${table} SET status='INACTIVE' WHERE id=$1`,[id]);
    const pending = request();
    await blocked();
    await commit();
    const result = await pending;
    assert.equal(result.status,404);assert.equal(result.data.error.code,code);
    await zero();
    await db.query(`UPDATE app.${table} SET status='ACTIVE' WHERE id=$1`,[id]);
    if (table === 'buildings') {
      await db.query("UPDATE app.floors SET status='ACTIVE' WHERE id=ANY($1::uuid[])",[activeFloors]);
      await db.query("UPDATE app.spaces SET status='ACTIVE' WHERE id=ANY($1::uuid[])",[activeSpaces]);
    } else if (table === 'floors') await db.query("UPDATE app.spaces SET status='ACTIVE' WHERE \"floorId\"=$1 AND id=ANY($2::uuid[])",[id,activeSpaces]);
    observations.push({stage,status:'PASS',actualLockWait:true,partialWrites:0});
  }
  stage='closure-changes-during-building-lock-wait';
  await begin();
  await blocker.query('SELECT id FROM app.buildings WHERE id=$1 FOR UPDATE',[target.buildingId]);
  const policy = (await blocker.query('SELECT id FROM app.operating_policies WHERE "buildingId"=$1',[target.buildingId])).rows[0].id;
  await blocker.query('INSERT INTO app.operating_closures("policyId",date) VALUES($1,$2::date)',[policy,date]);
  const closurePending=request();await blocked();await commit();
  const closure=await closurePending;assert.equal(closure.status,400);assert.equal(closure.data.error.code,'RESERVATION_OUTSIDE_OPERATING_HOURS');await zero();
  await db.query('DELETE FROM app.operating_closures WHERE "policyId"=$1 AND date=$2::date',[policy,date]);
  observations.push({stage,status:'PASS',actualLockWait:true,partialWrites:0});
  stage='suspension-changes-during-actor-lock-wait';
  await begin();await blocker.query("UPDATE app.users SET status='SUSPENDED' WHERE id=$1",[memberSession.userId]);
  const suspendedPending=request();await blocked();await commit();
  const suspended=await suspendedPending;assert.equal(suspended.status,401);await zero();
  await db.query("UPDATE app.users SET status='ACTIVE' WHERE id=$1",[memberSession.userId]);
  observations.push({stage,status:'PASS',actualLockWait:true,partialWrites:0});
  }
  stage='reservation-versus-uncommitted-block-concurrent-insert';
  await begin();const blockId=randomUUID();
  await blocker.query('INSERT INTO app.space_blocks(id,"spaceId","createdById","startAt","endAt") VALUES($1,$2,$3,$4,$5)',[blockId,target.spaceId,memberSession.userId,payload('11:00').startAt,payload('11:00').endAt]);
  const racePending=request(payload('11:00'));await blocked();await commit();
  const race=await racePending;assert.equal(race.status,409);assert.equal(race.data.error.code,'SPACE_TIME_CONFLICT');
  assert.equal((await db.query('SELECT count(*)::int AS n FROM app.reservations WHERE "spaceId"=$1',[target.spaceId])).rows[0].n,0);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM app.space_occupancies WHERE "blockId"=$1',[blockId])).rows[0].n,1);
  await db.query('DELETE FROM app.space_blocks WHERE id=$1 AND "spaceId"=$2',[blockId,target.spaceId]);await zero();
  observations.push({stage,status:'PASS',actualLockWait:true,confirmedReservations:0,activeBlocks:1,source:'owned privileged block INSERT; block API not implemented'});
  stage='absolute-session-expiry-during-building-lock-wait';
  await db.query('WITH deadline AS (SELECT clock_timestamp()+interval \'900 milliseconds\' AS value) UPDATE app.sessions SET "idleExpiresAt"=deadline.value,"absoluteExpiresAt"=deadline.value FROM deadline WHERE id=$1',[memberSession.id]);
  await begin();await blocker.query('SELECT id FROM app.buildings WHERE id=$1 FOR UPDATE',[target.buildingId]);
  const expiryPending=request();await blocked();await delay(1000);await commit();
  const expiry=await expiryPending;assert.equal(expiry.status,401);await zero();
  await db.query('UPDATE app.sessions SET "idleExpiresAt"=$1,"absoluteExpiresAt"=$2 WHERE id=$3',[memberSession.idleExpiresAt,memberSession.absoluteExpiresAt,memberSession.id]);
  const restored=(await db.query('SELECT \"idleExpiresAt\"=$1 AND \"absoluteExpiresAt\"=$2 AS restored FROM app.sessions WHERE id=$3',[memberSession.idleExpiresAt,memberSession.absoluteExpiresAt,memberSession.id])).rows[0].restored;assert.ok(restored);
  observations.push({stage,status:'PASS',actualLockWait:true,partialWrites:0,sessionTimesRestored:true});
  passed=true;
} catch(error) { observations.push({stage,status:'FAIL',errorCode:error.code??null,message:error instanceof assert.AssertionError ? 'ASSERTION_FAILED' : error.message}); }
finally {
  if(transaction)await blocker.query('ROLLBACK');
  const settled = await Promise.allSettled(pendingRequests);
  observations.push({pendingRequestsSettled:settled.length,pendingStatuses:settled.map(row=>row.status==='fulfilled'?row.value.status:'NETWORK_ERROR')});
  await db.query('UPDATE app.sessions SET "idleExpiresAt"=$1,"absoluteExpiresAt"=$2 WHERE id=$3',[memberSession.idleExpiresAt,memberSession.absoluteExpiresAt,memberSession.id]).catch(()=>{});
  await db.end();await blocker.end();
  writeFileSync(new URL(`../reports/F25/races-${attempt}.json`,import.meta.url),JSON.stringify({attempt,status:passed?'PASS':'FAIL',stage,observations,retries:0,date:new Date().toISOString()},null,2));
}
console.log(JSON.stringify({event:'F25_INDEPENDENT_RACES',attempt,status:passed?'PASS':'FAIL',stage,scenarios:observations.length}));
if(!passed)process.exitCode=1;
