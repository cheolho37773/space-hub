import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createOperatingFixture } from '../../backend/scripts/f22-qa-fixture.mjs';
import { openF22Database } from '../../backend/scripts/f22-fixture-support.mjs';
const attempt = Number(process.argv[2]); assert.ok([1, 2, 3].includes(attempt));
const output = new URL(`../reports/F24/api-${attempt}.json`, import.meta.url); assert.ok(!existsSync(output));
const date = '2026-12-04', observations = [];
let fixture, db, stage = 'fixture', passed = false, cleanup = false;
try {
  fixture = await createOperatingFixture({ floorExceptions: true, timetable: true, port: 0 });
  const manifest = JSON.parse(readFileSync(fixture.manifestPath, 'utf8')), { roles, targets, owned } = manifest, p = targets.primary;
  db = await openF22Database();
  async function http(path, role = 'member', method = 'GET', body) {
    const response = await fetch(fixture.baseUrl+path, { method, signal: AbortSignal.timeout(12000), headers: {
      Origin: manifest.origin, ...(roles[role] ? { Cookie: roles[role].cookie, 'X-CSRF-Token': roles[role].csrf } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: response.status, body: response.status === 204 ? null : await response.json() };
  }
  const request = (query = {}, role = 'member', target = p) => http(`/api/buildings/${target.buildingId}/timetable?${new URLSearchParams({ date, ...query })}`, role);
  async function scenario(name, action) { stage = name; await action(); observations.push({ name, result: 'PASS' }); }
  async function insert(kind, spaceId, start, end, status) {
    assert.ok(owned.spaceIds.includes(spaceId));
    const id = randomUUID(), userId = owned.userIds[1];
    assert.ok(owned.userIds.includes(userId));
    await db.query('BEGIN');
    try {
      // Match the public hierarchy lock order so parent deletion cannot race fixture writes.
      await db.query('SELECT b.id FROM app.buildings b JOIN app.floors f ON f."buildingId"=b.id JOIN app.spaces s ON s."floorId"=f.id WHERE s.id=$1 FOR SHARE OF b', [spaceId]);
      await db.query('SELECT f.id FROM app.floors f JOIN app.spaces s ON s."floorId"=f.id WHERE s.id=$1 FOR SHARE OF f', [spaceId]);
      await db.query('SELECT id FROM app.spaces WHERE id=$1 FOR SHARE', [spaceId]);
      if (kind === 'reservation') await db.query('INSERT INTO app.reservations(id,"spaceId","organizerId","startAt","endAt",status) VALUES($1,$2,$3,$4,$5,$6)', [id,spaceId,userId,start,end,status]);
      else await db.query('INSERT INTO app.space_blocks(id,"spaceId","createdById","startAt","endAt",status) VALUES($1,$2,$3,$4,$5,$6)', [id,spaceId,userId,start,end,status]);
      await db.query('COMMIT'); return id;
    } catch (error) { await db.query('ROLLBACK'); throw error; }
  }
  const at = time => `${date}T${time}:00+09:00`;
  await insert('reservation',p.spaceId,at('09:00'),at('10:00'),'CONFIRMED');
  await insert('reservation',p.spaceId,at('10:00'),at('11:00'),'CANCELLED');
  await insert('block',p.spaceId,at('10:30'),at('11:30'),'ACTIVE');
  await insert('block',p.spaceId,at('12:00'),at('13:00'),'RELEASED');
  await insert('reservation',p.secondSpaceId,'2026-12-03T23:30:00+09:00',at('00:30'),'CONFIRMED');
  await scenario('real-DB-status-clipping-free-time-and-private-projection', async () => {
    const result = await request(); assert.equal(result.status,200); assert.equal(result.body.items.length,3);
    const row = result.body.items.find(row => row.space.id === p.spaceId);
    assert.deepEqual(row.busyIntervals.map(row => row.kind), ['RESERVED','BLOCKED']);
    assert.equal(row.unoccupiedIntervals.length,3);
    assert.ok(result.body.items.find(row => row.space.id===p.secondSpaceId).busyIntervals[0].startAt.endsWith('T15:00:00.000Z'));
    const text = JSON.stringify(result.body);
    for (const key of ['organizerId','createdById','title','attendees','description','reason']) assert.ok(!text.includes('"'+key+'"'));
    for (const user of owned.userIds) assert.ok(!text.includes(user));
    const permissions = (await db.query("SELECT has_table_privilege('space_hub_app','app.reservations','SELECT') AS read,has_table_privilege('space_hub_app','app.reservations','INSERT') AS write,has_table_privilege('space_hub_app','app.space_blocks','DELETE') AS delete")).rows[0];
    assert.deepEqual(permissions,{ read:true,write:false,delete:false });
  });
  await scenario('auth-active-parents-and-signed-space-pages', async () => {
    for (const role of ['anonymous','pending','suspended','expired']) assert.ok([401,403].includes((await request({},role)).status));
    assert.equal((await request({},'member',targets.inactiveBuilding)).status,404);
    assert.equal((await request({},'member',targets.inactiveFloor)).body.items.length,0);
    for (const query of [{start:'09:00'},{limit:'51'},{date:'2026-02-29'},{cursor:'bad'}]) assert.equal((await request(query)).status,400);
    assert.equal((await request({ floorId:targets.secondary.floorId })).status,404);
    const first = await request({limit:'1'}); assert.ok(first.body.nextCursor);
    assert.equal((await request({limit:'1',cursor:first.body.nextCursor,date:'2026-12-05'})).status,400);
    const second = await request({limit:'1',cursor:first.body.nextCursor}); assert.notEqual(second.body.items[0].space.id, first.body.items[0].space.id);
  });
  await scenario('closure-retains-occupied-but-removes-free-and-cap-fails-closed', async () => {
    const policy = (await db.query('SELECT id FROM app.operating_policies WHERE "buildingId"=$1',[p.buildingId])).rows[0].id;
    await db.query('INSERT INTO app.operating_closures("policyId",date) VALUES($1,$2::date)',[policy,date]);
    const row = (await request()).body.items.find(row=>row.space.id===p.spaceId);
    assert.equal(row.operatingIntervals.length,0);assert.equal(row.unoccupiedIntervals.length,0);assert.equal(row.busyIntervals.length,2);
    await db.query('DELETE FROM app.operating_closures WHERE "policyId"=$1 AND date=$2::date',[policy,date]);
    const ids=Array.from({length:5001},()=>randomUUID());
    await db.query(`INSERT INTO app.reservations(id,"spaceId","organizerId","startAt","endAt") SELECT id,$2::uuid,$3::uuid,$4::timestamptz,$5::timestamptz FROM unnest($1::uuid[]) AS id`,[ids,p.spaceId,owned.userIds[1],at('08:00'),at('08:30')]);
    const result = await request(); assert.equal(result.status,503);assert.equal(result.body.error.code,'TIMETABLE_LIMIT_EXCEEDED');assert.ok(!('items' in result.body));
    await db.query('DELETE FROM app.reservations WHERE id=ANY($1::uuid[]) AND "spaceId"=$2',[ids,p.spaceId]);
  });
  await scenario('deletion-preview-stale-token-and-space-floor-building-cascade', async () => {
    const base=`/api/admin/buildings/${p.buildingId}/floors/${p.floorId}/spaces/${p.spaceId}`;
    const preview=await http(base+'/deletion-preview','admin');assert.equal(preview.status,200);assert.equal(preview.body.impact.reservations,2);assert.equal(preview.body.impact.spaceBlocks,2);
    for (const key of ['reservationParticipants', 'spaceOccupancies', 'reservationChanges', 'outboxEvents']) {
      assert.ok(Number.isSafeInteger(preview.body.impact[key]) && preview.body.impact[key] >= 0);
    }
    await insert('block',p.spaceId,at('14:00'),at('15:00'),'ACTIVE');
    assert.equal((await http(base,'admin','DELETE',{confirmationToken:preview.body.confirmationToken})).status,409);
    const fresh=await http(base+'/deletion-preview','admin');assert.equal((await http(base,'admin','DELETE',{confirmationToken:fresh.body.confirmationToken})).status,204);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM app.reservations WHERE "spaceId"=$1',[p.spaceId])).rows[0].n,0);
    const floorPath=`/api/admin/buildings/${p.buildingId}/floors/${p.floorId}`;
    const floorPreview=await http(floorPath+'/deletion-preview','admin');assert.equal(floorPreview.body.impact.reservations,1);
    assert.equal((await http(floorPath,'admin','DELETE',{confirmationToken:floorPreview.body.confirmationToken})).status,204);
    const other=targets.secondary;
    await insert('reservation',other.spaceId,at('09:00'),at('10:00'),'CONFIRMED');
    const buildingPath=`/api/admin/buildings/${other.buildingId}`;
    const bp=await http(buildingPath+'/deletion-preview','admin');assert.equal(bp.body.impact.reservations,1);
    assert.equal((await http(buildingPath,'admin','DELETE',{confirmationToken:bp.body.confirmationToken})).status,204);
    assert.equal((await request()).body.items.length,1); // other floor survives
    assert.equal((await db.query('SELECT count(*)::int AS n FROM app.users WHERE id=ANY($1::uuid[])',[owned.userIds])).rows[0].n,owned.userIds.length);
  });
  passed=true;
} catch(error) { console.error('F24_API_FAILED',stage,error.code??error.name,String(error.message).slice(0,180)); }
finally {
  if(db)await db.end().catch(()=>{});
  if(fixture)try{await fixture.close();cleanup=true;}catch(error){console.error('F24_CLEANUP_FAILED',error.name,String(error.message).slice(0,120));}
  writeFileSync(output,JSON.stringify({attempt,stage,observations,passed,cleanup,status:passed&&cleanup?'PASS':'FAIL',date:new Date().toISOString()},null,2));
}
if(!passed||!cleanup)process.exitCode=1;else console.log('F24 real shared DB/API: PASS; cleanup PASS;',observations.length,'scenarios');
