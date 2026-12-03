import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createOperatingFixture } from '../../backend/scripts/f22-qa-fixture.mjs';
import { openF22Database } from '../../backend/scripts/f22-fixture-support.mjs';
const attempt = Number(process.argv[2]);
assert.ok([1, 2, 3].includes(attempt));
const output = new URL(`../reports/F23/api-${attempt}.json`, import.meta.url);
assert.ok(!existsSync(output));
const observations = []; let fixture, db, stage = 'fixture', passed = false, cleanup = false;
const date = '2026-12-03';
try {
  fixture = await createOperatingFixture({ floorExceptions: true, discovery: true, port: 0 });
  const manifest = JSON.parse(readFileSync(fixture.manifestPath, 'utf8'));
  const { roles, targets } = manifest, p = targets.primary;
  async function request(query = {}, role = 'member', target = p) {
    const search = new URLSearchParams({ date, ...query });
    const result = await fetch(`${fixture.baseUrl}/api/buildings/${target.buildingId}/spaces/search?${search}`, { signal: AbortSignal.timeout(12000), headers: { Origin: manifest.origin, ...(roles[role] ? { Cookie: roles[role].cookie } : {}) } });
    return { status: result.status, body: await result.json() };
  }
  async function scenario(name, action) { stage = name; await action(); observations.push({ name, result: 'PASS' }); }
  db = await openF22Database();
  await scenario('filters-across-floors-types-capacity-and-amenities', async () => {
    const result = await request(); assert.equal(result.status, 200); assert.equal(result.body.items.length, 3);
    assert.equal(result.body.availabilityScope, 'OPERATING_POLICY_ONLY');
    const typed = await request({ type: 'CONSULTATION_ROOM', capacity: '5' });
    assert.equal(typed.body.items.length, 1); assert.equal(typed.body.items[0].id, p.secondSpaceId);
    const ids = typed.body.items[0].amenities.map(row => row.id);
    const withAll = await fetch(`${fixture.baseUrl}/api/buildings/${p.buildingId}/spaces/search?date=${date}&amenityIds=${ids[0]}&amenityIds=${ids[1]}`, { headers: { Origin: manifest.origin, Cookie: roles.member.cookie } });
    assert.equal(withAll.status, 200); assert.equal((await withAll.json()).items.length, 1);
    assert.equal((await request({ floorId: p.secondFloorId })).body.items.length, 1);
    assert.equal((await request({ capacity: '1000' })).body.items.length, 0);
    assert.ok(result.body.items.every(row => !('status' in row) && !('version' in row) && !('storageKey' in row)));
  });
  await scenario('authorization-inactive-hierarchy-and-strict-input', async () => {
    for (const role of ['anonymous', 'pending', 'suspended', 'expired']) assert.ok([401, 403].includes((await request({}, role)).status), role);
    assert.equal((await request({}, 'member', targets.inactiveBuilding)).status, 404);
    for (const target of [targets.inactiveFloor, targets.inactiveSpace]) { const r = await request({}, 'member', target); assert.equal(r.status, 200); assert.equal(r.body.items.length, 0); }
    for (const q of [{ date: '2026-02-29' }, { start: '09:00' }, { start: '20:00', end: '08:00' }, { limit: '51' }, { floorId: targets.secondary.floorId }, { cursor: 'bad' }, { status: 'ALL' }]) assert.equal((await request(q)).status, q.floorId ? 404 : 400);
  });
  await scenario('signed-cursor-exhaustion-and-filter-binding', async () => {
    let cursor, ids = [];
    do { const r = await request({ limit: '1', ...(cursor ? { cursor } : {}) }); assert.equal(r.status, 200); ids.push(...r.body.items.map(row => row.id)); cursor = r.body.nextCursor; } while (cursor && ids.length < 5);
    assert.equal(ids.length, 3); assert.equal(new Set(ids).size, 3); assert.equal(cursor, null);
    const first = await request({ limit: '1' });
    assert.equal((await request({ limit: '1', cursor: first.body.nextCursor, type: 'CONSULTATION_ROOM' })).status, 400);
    assert.equal((await request({ limit: '2', cursor: first.body.nextCursor })).status, 400);
  });
  await scenario('floor-hours-intersection-and-upper-closures', async () => {
    const policy = randomUUID();
    await db.query('INSERT INTO app.operating_policies(id,"floorId",mode) VALUES($1,$2,\'WEEKLY\')', [policy, p.floorId]);
    await db.query('INSERT INTO app.operating_windows("policyId",weekday,"startMinute","endMinute") VALUES($1,4,540,1080)', [policy]);
    assert.equal((await request({ floorId: p.floorId, start: '09:00', end: '18:00' })).body.items.length, 2);
    assert.equal((await request({ floorId: p.floorId, start: '09:00', end: '18:01' })).body.items.length, 0);
    assert.equal((await request({ floorId: p.secondFloorId, start: '23:00', end: '24:00' })).body.items.length, 1);
    await db.query('INSERT INTO app.operating_closures("policyId",date) VALUES($1,$2::date)', [policy, date]);
    assert.equal((await request({ floorId: p.floorId })).body.items.length, 0);
    const buildingPolicy = (await db.query('SELECT id FROM app.operating_policies WHERE "buildingId"=$1', [p.buildingId])).rows[0].id;
    await db.query('INSERT INTO app.operating_closures("policyId",date) VALUES($1,$2::date)', [buildingPolicy, date]);
    assert.equal((await request()).body.items.length, 0);
    await db.query('DELETE FROM app.operating_closures WHERE "policyId"=$1 AND date=$2::date', [buildingPolicy, date]);
  });
  await scenario('bounded-200-scan-empty-page-continues-without-skips', async () => {
    assert.ok(manifest.owned.floorIds.includes(p.floorId));
    const ids = Array.from({ length: 205 }, () => randomUUID());
    await db.query(`INSERT INTO app.spaces(id,"floorId",name,"nameKey",type,capacity,"createdAt","updatedAt")
      SELECT id,$2::uuid,'F23 scan '||id::text,'f23 scan '||id::text,'MEETING_ROOM',4,'2020-01-01'::timestamptz,now() FROM unnest($1::uuid[]) AS id`, [ids, p.floorId]);
    const first = await request(); assert.equal(first.status, 200); assert.equal(first.body.items.length, 0); assert.ok(first.body.nextCursor);
    const second = await request({ cursor: first.body.nextCursor }); assert.equal(second.status, 200); assert.equal(second.body.items.length, 1); assert.equal(second.body.items[0].id, p.otherFloorSpaceId); assert.equal(second.body.nextCursor, null);
  });
  passed = true;
} catch (error) { console.error('F23_API_FAILED', stage, error.code ?? error.name, String(error.message).slice(0, 180)); }
finally {
  if (db) await db.end().catch(() => {});
  if (fixture) { try { await fixture.close(); cleanup = true; } catch (error) { console.error('F23_CLEANUP_FAILED', error.name, String(error.message).slice(0, 120)); } }
  writeFileSync(output, JSON.stringify({ attempt, date: new Date().toISOString(), scope: 'real shared PostgreSQL + isolated API listener + real auth', stage, observations, passed, cleanup, status: passed && cleanup ? 'PASS' : 'FAIL' }, null, 2));
}
if (!passed || !cleanup) process.exitCode = 1;
else console.log('F23 real DB/API: PASS; owned cleanup PASS;', observations.length, 'scenarios');
