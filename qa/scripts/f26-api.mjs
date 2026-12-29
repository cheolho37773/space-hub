import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { openF22Database } from '../../backend/scripts/f22-fixture-support.mjs';

const attempt = Number(process.argv[2]);
assert.ok([1, 2, 3].includes(attempt));
const output = new URL(`../reports/F26/api-${attempt}.json`, import.meta.url);
assert.ok(!existsSync(output));
const manifest = JSON.parse(readFileSync(process.argv[3], 'utf8'));
assert.ok(manifest.ready && manifest.syntheticOnly && manifest.cleanupOwnedOnly);
const { roles, targets, owned, baseUrl, origin } = manifest;
const p = targets.primary;
const inserted = [], observations = [];
let db, stage = 'database-gate', passed = false, cleanup = false;
async function scenario(name, action) {
  if (attempt > 1 && ['FULL-organizer-attendee-and-exact-allowlist', 'PUBLIC-SUMMARY-and-admin-has-no-private-bypass', 'auth-invalid-unknown-parent-and-legacy-status', 'timetable-default-optin-privacy-clipping-cursor-scope'].includes(name)) {
    observations.push({ name, result: 'REUSED_PASS', evidence: 'api-1.json' });
    return;
  }
  stage = name;
  await action();
  observations.push({ name, result: 'PASS' });
}
async function http(path, role = 'member', method = 'GET', body, extraHeaders = {}) {
  const response = await fetch(baseUrl + path, {
    method, signal: AbortSignal.timeout(15000), headers: {
      Origin: origin, ...(roles[role] ? { Cookie: roles[role].cookie, 'X-CSRF-Token': roles[role].csrf } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}), ...extraHeaders,
    }, ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, cache: response.headers.get('cache-control'), body: await response.json() };
}
const get = (id, role) => http(`/api/reservations/${id}`, role);
try {
  db = await openF22Database();
  const users = (await db.query('SELECT id,name FROM app.users WHERE id=ANY($1::uuid[])', [owned.userIds])).rows;
  const user = label => {
    const row = users.find(row => row.name === `F22 synthetic ${label}`);
    assert.ok(row && owned.userIds.includes(row.id));
    return row.id;
  };
  const member = user('member'), attendee = user('attendee');
  async function insert(spaceId, visibility = 'PRIVATE', title = '合成 F26 private title', status = 'CONFIRMED', at = '09:00') {
    assert.ok(owned.spaceIds.includes(spaceId));
    const id = randomUUID();
    await db.query('INSERT INTO app.reservations(id,"spaceId","organizerId","startAt","endAt",visibility,title,description,status) VALUES($1,$2,$3,$4::timestamptz,$4::timestamptz+interval \'30 minutes\',$5,$6,$7,$8)',
      [id, spaceId, member, `2026-12-07T${at}:00+09:00`, visibility, title, title === null ? null : 'F26 secret description', status]);
    inserted.push(id);
    await db.query('INSERT INTO app.reservation_participants(id,"reservationId","memberId") VALUES($1,$2,$3)', [randomUUID(), id, attendee]);
    return id;
  }
  stage = 'owned-synthetic-preparation';
  const privateId = await insert(p.spaceId);
  const publicId = await insert(p.spaceId, 'PUBLIC', 'F26 public title', 'CONFIRMED', '10:00');
  const consultId = await insert(p.secondSpaceId, 'PUBLIC', 'F26 consultation', 'CONFIRMED', '11:00');
  const legacyId = await insert(p.spaceId, 'PRIVATE', null, 'CANCELLED', '12:00');
  const hiddenIds = [];
  for (const key of ['inactiveBuilding', 'inactiveFloor', 'inactiveSpace']) hiddenIds.push(await insert(targets[key].spaceId));
  await scenario('FULL-organizer-attendee-and-exact-allowlist', async () => {
    for (const role of ['member', 'attendee']) {
      const r = await get(privateId, role);
      assert.equal(r.status, 200); assert.equal(r.cache, 'no-store'); assert.equal(r.body.access, 'FULL');
      assert.deepEqual(Object.keys(r.body).sort(), ['access','description','endAt','id','organizer','participants','space','startAt','status','title','version'].sort());
      assert.deepEqual(Object.keys(r.body.organizer), ['name']);
      assert.ok(r.body.participants.every(person => Object.keys(person).join() === 'name'));
      const text = JSON.stringify(r.body);
      assert.ok(!text.includes('@space-hub.invalid'));
      for (const id of owned.userIds) assert.ok(!text.includes(id));
    }
  });
  await scenario('PUBLIC-SUMMARY-and-admin-has-no-private-bypass', async () => {
    for (const role of ['outsider', 'admin']) {
      const r = await get(publicId, role);
      assert.equal(r.status, 200); assert.equal(r.body.access, 'SUMMARY');
      assert.ok(!('description' in r.body) && !('participants' in r.body));
      assert.ok(!JSON.stringify(r.body).includes('F26 secret description'));
      for (const id of [privateId, consultId]) {
        const denied = await get(id, role);
        assert.equal(denied.status, 404); assert.equal(denied.cache, 'no-store');
        assert.equal(denied.body.error.code, 'RESERVATION_NOT_FOUND');
      }
    }
    assert.equal((await get(consultId, 'attendee')).body.access, 'FULL');
  });
  await scenario('auth-invalid-unknown-parent-and-legacy-status', async () => {
    for (const role of ['anonymous', 'pending', 'suspended', 'expired', 'recovery']) {
      const r = await get(publicId, role);
      assert.ok([401,403].includes(r.status)); assert.equal(r.cache, 'no-store');
      assert.ok(!JSON.stringify(r.body).includes('F26 public title'));
    }
    assert.equal((await get('bad', 'member')).status, 400);
    for (const id of [randomUUID(), ...hiddenIds]) {
      const r = await get(id, 'member');
      assert.equal(r.status, 404); assert.equal(r.body.error.code, 'RESERVATION_NOT_FOUND');
    }
    const r = await get(legacyId, 'member');
    assert.equal(r.body.title, null); assert.equal(r.body.description, null); assert.equal(r.body.status, 'CANCELLED');
  });
  await scenario('timetable-default-optin-privacy-clipping-cursor-scope', async () => {
    const path = `/api/buildings/${p.buildingId}/timetable?date=2026-12-07`;
    const base = await http(path, 'outsider'); assert.equal(base.status, 200);
    assert.ok(base.body.items.flatMap(row => row.busyIntervals).every(row => !('reservationId' in row) && !('detailAccess' in row)));
    const opt = await http(path + '&detailLinks=1', 'outsider'); assert.equal(opt.status, 200);
    const events = opt.body.items.flatMap(row => row.busyIntervals);
    assert.ok(events.some(row => row.reservationId === publicId && row.detailAccess === 'SUMMARY'));
    assert.ok(events.some(row => row.kind === 'RESERVED' && row.detailAccess === 'NONE' && !('reservationId' in row)));
    const text = JSON.stringify(opt.body);
    for (const field of ['title','description','organizer','participants']) assert.ok(!text.includes('"' + field + '"'));
    const first = await http(path + '&limit=1&detailLinks=1'); assert.ok(first.body.nextCursor);
    assert.equal((await http(path + '&limit=1&cursor=' + encodeURIComponent(first.body.nextCursor))).status, 400);
    assert.equal((await http(path + '&limit=1&detailLinks=1&cursor=' + encodeURIComponent(first.body.nextCursor))).status, 200);
  });
  await scenario('current-participation-parent-state-and-account-revocation', async () => {
    if (attempt === 1) {
    let pending, transaction = false;
    try {
      await db.query('BEGIN');
      transaction = true;
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))::text', [privateId]);
      const pid = (await db.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
      pending = get(privateId, 'attendee');
      let blocked = false;
      for (let count = 0; count < 40; count++) {
        const result = await db.query('SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE $1::int=ANY(pg_blocking_pids(pid))) AS blocked', [pid]);
        if (result.rows[0].blocked) {
          blocked = true;
          break;
        }
        await delay(10);
      }
      assert.ok(blocked, 'DETAIL_ADVISORY_WAIT_NOT_OBSERVED');
      await db.query('DELETE FROM app.reservation_participants WHERE "reservationId"=$1 AND "memberId"=$2', [privateId, attendee]);
      await db.query('COMMIT');
      transaction = false;
      assert.equal((await pending).status, 404);
    } finally {
      if (transaction) await db.query('ROLLBACK');
      if (pending) await pending.catch(() => {});
    }
    await db.query('UPDATE app.spaces SET status=\'INACTIVE\' WHERE id=$1', [p.spaceId]);
    try { assert.equal((await get(publicId, 'outsider')).status, 404); }
    finally { await db.query('UPDATE app.spaces SET status=\'ACTIVE\' WHERE id=$1', [p.spaceId]); }
    await db.query('UPDATE app.users SET status=\'SUSPENDED\' WHERE id=$1', [attendee]);
    }
    const revoked = await get(publicId, 'attendee');
    assert.equal(revoked.status, 401);
    assert.equal(revoked.body.error.code, 'SESSION_INVALID');
    await db.query('UPDATE app.users SET status=\'ACTIVE\' WHERE id=$1', [attendee]);
    await db.query('DELETE FROM app.reservations WHERE id=$1 AND "spaceId"=$2', [legacyId, p.spaceId]);
    assert.equal((await get(legacyId, 'member')).status, 404);
  });
  await scenario('new-public-intent-private-default-consultation-and-idempotency', async () => {
    const date = new Date(Date.now() + 86400000 * 2 + 9 * 3600000).toISOString().slice(0,10);
    const body = { title: 'F26 synthetic create', startAt: `${date}T13:00:00+09:00`, endAt: `${date}T13:30:00+09:00` };
    const create = (space, data, key) => http(`/api/spaces/${space}/reservations`, 'member', 'POST', data, { 'Idempotency-Key': key });
    const key = randomUUID();
    const pub = await create(p.spaceId, { ...body, publicSummary: true }, key);
    assert.equal(pub.status, 201); inserted.push(pub.body.reservationId);
    assert.equal((await get(pub.body.reservationId, 'outsider')).body.access, 'SUMMARY');
    assert.equal((await create(p.spaceId, { ...body, publicSummary: false }, key)).status, 409);
    for (const [space, time, extension] of [[p.spaceId,'14:00',{}],[p.secondSpaceId,'15:00',{publicSummary:true}]]) {
      const end = time === '14:00' ? '14:30' : '15:30';
      const r = await create(space,{ ...body,startAt:`${date}T${time}:00+09:00`,endAt:`${date}T${end}:00+09:00`,...extension },randomUUID());
      assert.equal(r.status,201);inserted.push(r.body.reservationId);
      assert.equal((await get(r.body.reservationId,'outsider')).status,404);
    }
    for (const extension of [{visibility:'PUBLIC'},{organizerId:member},{status:'CONFIRMED'}]) assert.equal((await create(p.spaceId,{...body,...extension},randomUUID())).status,400);
  });
  passed = true;
} catch (error) {
  console.error('F26_API_FAILED', stage, error.code ?? error.name, String(error.message).slice(0,200));
} finally {
  if (db) {
    try {
      // Every reservation here was generated by this run and belongs to fixture-owned spaces.
      if (inserted.length) await db.query('DELETE FROM app.reservations WHERE id=ANY($1::uuid[]) AND "spaceId"=ANY($2::uuid[])', [inserted, owned.spaceIds]);
      cleanup = true;
    } catch { console.error('F26_OWNED_CLEANUP_FAILED'); }
    await db.end();
  }
  writeFileSync(output, JSON.stringify({ attempt, stage, passed, cleanup, observations, actualApi:true, sharedDatabase:true, fixtureLifecycle:'backend owner', timestamp:new Date().toISOString() }, null, 2));
}
if (!passed || !cleanup) process.exitCode = 1;
else console.log('F26 actual API PASS', observations.length, 'scenarios; owned QA rows cleaned');
