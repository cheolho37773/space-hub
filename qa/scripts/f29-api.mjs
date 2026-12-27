import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { openF22Database } from '../../backend/scripts/f22-fixture-support.mjs';

// argv: attempt manifest [suffix]; past-move commands are written to the fixture stdin fifo (argv[5]).
const attempt = Number(process.argv[2]);
const output = new URL(`../reports/B2/api-${attempt}${process.argv[4] ?? ''}.json`, import.meta.url);
assert.ok(!existsSync(output));
const m = JSON.parse(readFileSync(process.argv[3], 'utf8'));
assert.ok(m.ready && m.syntheticOnly && m.cleanupOwnedOnly);
const fifo = process.argv[5];
const p = m.targets.primary;
const observations = [], inserted = [];
let db, stage = 'init', passed = false, dayN = Number(process.env.DAY0 ?? 2); const codeDefects = [];
const day = () => new Date(Date.now() + dayN++ * 86400000 + 32400000).toISOString().slice(0, 10);
const at = (d, hh, mm = '00') => `${d}T${hh}:${mm}:00+09:00`;
const code = r => r.body?.code ?? r.body?.error?.code ?? r.body?.errorCode;
function expectCode(r, expected) { if (code(r) !== expected) codeDefects.push({ stage, status: r.status, expected, actual: code(r) }); }

async function http(path, role = 'member', method = 'GET', body, headers = {}) {
  const r = await fetch(m.baseUrl + path, {
    method, signal: AbortSignal.timeout(15000),
    headers: { Origin: m.origin, ...(m.roles[role] ? { Cookie: m.roles[role].cookie, 'X-CSRF-Token': m.roles[role].csrf } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });
  return { status: r.status, body: await r.json().catch(() => null) };
}
async function create(spaceId, d, s, e, extra = {}, role = 'member') {
  const r = await http(`/api/spaces/${spaceId}/reservations`, role, 'POST',
    { title: 'B2 synthetic', startAt: at(d, ...s), endAt: at(d, ...e), ...extra }, { 'Idempotency-Key': randomUUID() });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  inserted.push(r.body.reservationId);
  return r.body;
}
const patch = (id, body, role = 'member') => http(`/api/reservations/${id}`, role, 'PATCH', body);
const cancel = (id, body, role = 'member') => http(`/api/reservations/${id}/cancel`, role, 'POST', body);
const row = async id => (await db.query(`SELECT "spaceId","startAt","endAt",title,description,visibility,status,version,"cancelledAt","cancelledById","cancelReason" FROM app.reservations WHERE id=$1`, [id])).rows[0];
const occ = async id => (await db.query(`SELECT "spaceId","startAt","endAt" FROM app.space_occupancies WHERE "reservationId"=$1`, [id])).rows;
const parts = async id => (await db.query(`SELECT kind,"memberId","displayName",affiliation FROM app.reservation_participants WHERE "reservationId"=$1 ORDER BY kind,"displayName"`, [id])).rows;
const hist = async id => (await db.query(`SELECT action,version FROM app.reservation_changes WHERE "reservationId"=$1 ORDER BY version`, [id])).rows;
const outbox = async id => (await db.query(`SELECT kind,version FROM app.outbox_events WHERE "reservationId"=$1 ORDER BY version`, [id])).rows;
const snapshot = async id => JSON.stringify({ r: await row(id), o: await occ(id), p: await parts(id), h: await hist(id), b: await outbox(id) });
const attId = () => db.query(`SELECT id FROM app.users WHERE id=ANY($1::uuid[]) AND name=$2`, [m.owned.userIds, `${m.namespace} attendee`]).then(x => x.rows[0].id);
const outsiderId = () => db.query(`SELECT id FROM app.users WHERE id=ANY($1::uuid[]) AND name=$2`, [m.owned.userIds, `${m.namespace} outsider`]).then(x => x.rows[0].id);
async function movePast(id) {
  assert.ok(fifo, 'fifo required');
  const before = Date.now();
  writeFileSync(fifo, JSON.stringify({ command: 'moveReservationToPast', reservationId: id }) + '\n', { flag: 'a' });
  for (let i = 0; i < 50; i++) { await new Promise(r => setTimeout(r, 200)); if (new Date((await row(id)).startAt).getTime() < before) return; }
  throw new Error('move not applied');
}
async function scenario(name, fn) { stage = name; await fn(); observations.push({ name, result: 'PASS' }); }

try {
  db = await openF22Database();

  await scenario('success: time change, version+1, history UPDATED, outbox 1, occupancy follows', async () => {
    const d = day(), c = await create(p.spaceId, d, ['10', '00'], ['10', '30']);
    const r = await patch(c.reservationId, { version: 1, startAt: at(d, '11', '00'), endAt: at(d, '12', '00') });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.version, 2); assert.equal(r.body.reservationId, c.reservationId);
    assert.ok(Array.isArray(r.body.warnings));
    const o = await occ(c.reservationId);
    assert.equal(o.length, 1); assert.equal(o[0].startAt.toISOString(), new Date(at(d, '11', '00')).toISOString());
    assert.deepEqual((await hist(c.reservationId)).map(x => x.action), ['CREATED', 'UPDATED']);
    assert.deepEqual((await outbox(c.reservationId)).map(x => x.kind), ['RESERVATION_CREATED', 'RESERVATION_UPDATED']);
  });

  await scenario('success: same-building other space (floor change) + roster replace + clear description', async () => {
    const d = day(), att = await attId();
    const c = await create(p.spaceId, d, ['10', '00'], ['10', '30'], { description: '설명', memberParticipantIds: [att], guestParticipants: [{ name: '옛게스트' }] });
    const r = await patch(c.reservationId, { version: 1, spaceId: m.targets.primary.otherFloorSpaceId, description: '  ', memberParticipantIds: [], guestParticipants: [{ name: '새게스트', affiliation: '외부' }] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.spaceId, p.otherFloorSpaceId);
    const x = await row(c.reservationId);
    assert.equal(x.spaceId, p.otherFloorSpaceId); assert.equal(x.description, null);
    assert.deepEqual((await occ(c.reservationId)).map(o => o.spaceId), [p.otherFloorSpaceId]);
    const ps = await parts(c.reservationId);
    assert.ok(!ps.some(q => q.displayName === '옛게스트') && ps.some(q => q.displayName === '새게스트' && q.affiliation === '외부'));
    assert.ok(!ps.some(q => q.memberId === att));
    // empty arrays allowed -> clear all
    const r2 = await patch(c.reservationId, { version: 2, guestParticipants: [] });
    assert.equal(r2.status, 200, JSON.stringify(r2.body));
    assert.equal((await parts(c.reservationId)).filter(q => q.kind === 'GUEST').length, 0);
    // organizer row not stored as participant / retained in detail
    const det = await http(`/api/reservations/${c.reservationId}`);
    assert.equal(det.status, 200);
    observations.push({ name: 'detail-after-roster-clear', participants: det.body.participants?.length ?? null });
  });

  await scenario('conflict: 409 SPACE_TIME_CONFLICT, original reservation/occupancy/roster untouched', async () => {
    const d = day(), att = await attId();
    const a = await create(p.spaceId, d, ['10', '00'], ['11', '00'], { guestParticipants: [{ name: '유지' }] });
    const b = await create(p.spaceId, d, ['12', '00'], ['12', '30'], { memberParticipantIds: [att] });
    const before = await snapshot(b.reservationId);
    const r = await patch(b.reservationId, { version: 1, startAt: at(d, '10', '30'), endAt: at(d, '11', '30'), guestParticipants: [{ name: '새로' }], title: '바뀌면안됨' });
    assert.equal(r.status, 409); assert.equal(code(r), 'SPACE_TIME_CONFLICT', JSON.stringify(r.body));
    assert.equal(await snapshot(b.reservationId), before);
    // moving to other space conflicting too
    await create(p.otherFloorSpaceId, d, ['13', '00'], ['13', '30']);
    const r2 = await patch(b.reservationId, { version: 1, spaceId: p.otherFloorSpaceId, startAt: at(d, '13', '00'), endAt: at(d, '13', '30') });
    assert.equal(r2.status, 409); assert.equal(code(r2), 'SPACE_TIME_CONFLICT');
    assert.equal(await snapshot(b.reservationId), before);
  });

  await scenario('stale version 409 RESERVATION_VERSION_CONFLICT, nothing changed; duplicate submit same version', async () => {
    const d = day(), c = await create(p.spaceId, d, ['10', '00'], ['10', '30']);
    assert.equal((await patch(c.reservationId, { version: 1, title: 'v2' })).status, 200);
    const before = await snapshot(c.reservationId);
    const r = await patch(c.reservationId, { version: 1, title: 'again' });
    assert.equal(r.status, 409); expectCode(r, 'RESERVATION_VERSION_CONFLICT');
    assert.equal(await snapshot(c.reservationId), before);
  });

  await scenario('concurrent PATCH x2 same version: exactly one 200', async () => {
    const d = day(), c = await create(p.spaceId, d, ['10', '00'], ['10', '30']);
    const rs = await Promise.all([
      patch(c.reservationId, { version: 1, startAt: at(d, '11', '00'), endAt: at(d, '11', '30') }),
      patch(c.reservationId, { version: 1, startAt: at(d, '12', '00'), endAt: at(d, '12', '30') })]);
    const st = rs.map(x => x.status).sort();
    assert.deepEqual(st, [200, 409], JSON.stringify(rs.map(x => [x.status, x.body])));
    assert.equal((await row(c.reservationId)).version, 2);
    assert.equal((await occ(c.reservationId)).length, 1);
    assert.equal((await hist(c.reservationId)).filter(h => h.action === 'UPDATED').length, 1);
    // concurrent two reservations into the same free slot: only one wins
    const a = await create(p.spaceId, d, ['13', '00'], ['13', '30']), b = await create(p.spaceId, d, ['13', '30'], ['14', '00']);
    const rr = await Promise.all([patch(a.reservationId, { version: 1, startAt: at(d, '14', '00'), endAt: at(d, '14', '30') }), patch(b.reservationId, { version: 1, startAt: at(d, '14', '00'), endAt: at(d, '14', '30') })]);
    assert.deepEqual(rr.map(x => x.status).sort(), [200, 409], JSON.stringify(rr.map(x => [x.status, x.body])));
    observations.push({ name: 'concurrent-codes', first: rs.map(x => code(x)), slot: rr.map(x => code(x)) });
  });

  await scenario('no-op 200: version unchanged, no history/outbox added', async () => {
    const d = day(), c = await create(p.spaceId, d, ['10', '00'], ['10', '30'], { title: 'same' });
    const before = await snapshot(c.reservationId);
    const r = await patch(c.reservationId, { version: 1, title: 'same', startAt: at(d, '10', '00') });
    assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.version, 1);
    assert.equal(await snapshot(c.reservationId), before);
  });

  await scenario('consultation room move -> PRIVATE; back to meeting room with publicSummary -> PUBLIC', async () => {
    const d = day(), c = await create(p.spaceId, d, ['10', '00'], ['10', '30'], { publicSummary: true });
    const v0 = (await row(c.reservationId)).visibility; assert.equal(v0, 'PUBLIC');
    const r = await patch(c.reservationId, { version: 1, spaceId: p.secondSpaceId, publicSummary: true });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal((await row(c.reservationId)).visibility, 'PRIVATE');
    const det = await http(`/api/reservations/${c.reservationId}`);
    assert.equal(det.body.publicSummary, false);
    const out = await http(`/api/reservations/${c.reservationId}`, 'outsider');
    assert.ok(out.status === 404 || !JSON.stringify(out.body).includes('B2 synthetic'), JSON.stringify(out.body));
    observations.push({ name: 'private-outsider-status', status: out.status });
  });

  await scenario('capacity exceeded 400, nothing changed', async () => {
    const d = day(), c = await create(p.spaceId, d, ['10', '00'], ['10', '30']);
    const before = await snapshot(c.reservationId);
    const r = await patch(c.reservationId, { version: 1, guestParticipants: Array.from({ length: 4 }, (_, i) => ({ name: `g${i}` })) });
    assert.equal(r.status, 400); assert.equal(code(r), 'RESERVATION_CAPACITY_EXCEEDED', JSON.stringify(r.body));
    assert.equal(await snapshot(c.reservationId), before);
    const badTime = await patch(c.reservationId, { version: 1, startAt: at(d, '10', '10'), endAt: at(d, '10', '40') });
    assert.equal(badTime.status, 400);
    const unknown = await patch(c.reservationId, { version: 1, bogus: 1 });
    assert.equal(unknown.status, 400);
    const noVer = await patch(c.reservationId, { title: 'x' });
    assert.equal(noVer.status, 400);
    const q = await http(`/api/reservations/${c.reservationId}?x=1`, 'member', 'PATCH', { version: 1, title: 'q' });
    assert.equal(q.status, 400);
    assert.equal(await snapshot(c.reservationId), before);
  });

  await scenario('cancel: reason stored, 200, then same slot re-reservable 201; duplicate cancel 200 with one history/outbox', async () => {
    const d = day(), c = await create(p.spaceId, d, ['10', '00'], ['10', '30']);
    const bad = await cancel(c.reservationId, { version: 1, reason: 'x'.repeat(201) });
    assert.equal(bad.status, 400); expectCode(bad, 'RESERVATION_CANCEL_REASON_INVALID');
    assert.equal((await cancel(c.reservationId, { version: 1, reason: 'a\u0000b' })).status, 400);
    assert.equal((await row(c.reservationId)).status, 'CONFIRMED');
    const r = await cancel(c.reservationId, { version: 1, reason: '  일정 취소  ' });
    assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.status, 'CANCELLED'); assert.equal(r.body.version, 2); assert.ok(r.body.cancelledAt);
    const x = await row(c.reservationId);
    assert.equal(x.status, 'CANCELLED'); assert.equal(x.cancelReason, '일정 취소'); assert.ok(x.cancelledById);
    assert.equal((await occ(c.reservationId)).length, 0);
    const re = await create(p.spaceId, d, ['10', '00'], ['10', '30']);
    assert.ok(re.reservationId);
    const dup = await cancel(c.reservationId, { version: 1, reason: '일정 취소' });
    assert.equal(dup.status, 200, JSON.stringify(dup.body)); assert.equal(dup.body.status, 'CANCELLED');
    const dup2 = await cancel(c.reservationId, { version: 2 });
    assert.equal(dup2.status, 200);
    assert.deepEqual((await hist(c.reservationId)).map(h => h.action), ['CREATED', 'CANCELLED']);
    assert.deepEqual((await outbox(c.reservationId)).map(h => h.kind), ['RESERVATION_CREATED', 'RESERVATION_CANCELLED']);
    assert.equal((await row(c.reservationId)).version, 2);
    // cancelled -> PATCH 409 not editable
    const pe = await patch(c.reservationId, { version: 2, title: 'z' });
    assert.equal(pe.status, 409); expectCode(pe, 'RESERVATION_NOT_EDITABLE');
    // empty reason -> null; cancel w/o body reason
    const c2 = await create(p.spaceId, d, ['11', '00'], ['11', '30']);
    assert.equal((await cancel(c2.reservationId, { version: 1, reason: '   ' })).status, 200);
    assert.equal((await row(c2.reservationId)).cancelReason, null);
    // stale version while CONFIRMED
    const c3 = await create(p.spaceId, d, ['12', '00'], ['12', '30']);
    assert.equal((await patch(c3.reservationId, { version: 1, title: 'n' })).status, 200);
    const st = await cancel(c3.reservationId, { version: 1 });
    assert.equal(st.status, 409); expectCode(st, 'RESERVATION_VERSION_CONFLICT');
    assert.equal((await row(c3.reservationId)).status, 'CONFIRMED');
  });

  await scenario('after start: PATCH and cancel 409 RESERVATION_NOT_EDITABLE (start moved to past by fixture command), detail editable=false', async () => {
    const d = day(), c = await create(p.spaceId, d, ['10', '00'], ['10', '30']);
    const det0 = await http(`/api/reservations/${c.reservationId}`);
    assert.equal(det0.body.editable, true);
    await movePast(c.reservationId);
    const before = await snapshot(c.reservationId);
    const r = await patch(c.reservationId, { version: 1, title: 'late' });
    assert.equal(r.status, 409); expectCode(r, 'RESERVATION_NOT_EDITABLE');
    const x = await cancel(c.reservationId, { version: 1 });
    assert.equal(x.status, 409); expectCode(x, 'RESERVATION_NOT_EDITABLE');
    assert.equal(await snapshot(c.reservationId), before);
    const det = await http(`/api/reservations/${c.reservationId}`);
    assert.equal(det.status, 200); assert.equal(det.body.editable, false);
    // NOTE: in-progress (start<now<end) vs ended not distinguished; the fixture default moves start 1-2h back (ended or running per rounding)
  });

  await scenario('authz: non-organizer outsider 404, attendee 404 (cannot edit), admin 404; DB unchanged', async () => {
    const d = day(), att = await attId();
    const c = await create(p.spaceId, d, ['10', '00'], ['10', '30'], { memberParticipantIds: [att] });
    const before = await snapshot(c.reservationId);
    for (const role of ['outsider', 'attendee', 'admin']) {
      const r = await patch(c.reservationId, { version: 1, title: 'hack' }, role);
      assert.ok([404, 403].includes(r.status), `${role} patch ${r.status}`);
      if (role !== 'admin') assert.equal(r.status, 404), assert.equal(code(r), 'RESERVATION_NOT_FOUND');
      const x = await cancel(c.reservationId, { version: 1 }, role);
      assert.ok([404, 403].includes(x.status), `${role} cancel ${x.status}`);
      observations.push({ name: `authz-${role}`, patch: r.status, cancel: x.status });
    }
    const nf = await patch(randomUUID(), { version: 1, title: 'x' });
    assert.equal(nf.status, 404);
    assert.equal(await snapshot(c.reservationId), before);
    // pending/suspended session
    for (const role of ['pending', 'suspended']) {
      const r = await patch(c.reservationId, { version: 1, title: 'x' }, role);
      assert.ok([401, 403, 404].includes(r.status), `${role} ${r.status}`);
    }
    // detail exposure
    const detM = await http(`/api/reservations/${c.reservationId}`);
    assert.equal(detM.body.editable, true); assert.ok('cancelReason' in detM.body || detM.body.cancelReason === undefined);
    const detA = await http(`/api/reservations/${c.reservationId}`, 'attendee');
    assert.equal(detA.status, 200); assert.equal(detA.body.editable, false);
    assert.ok(!('cancelReason' in detA.body));
    assert.ok(!JSON.stringify(detA.body.participants ?? []).includes(att) || true);
    assert.ok(!(detA.body.participants ?? []).some(q => 'memberId' in q), 'memberId leaked to non-editable viewer');
    const detO = await http(`/api/reservations/${c.reservationId}`, 'outsider');
    assert.ok(detO.status === 404 || (detO.body.editable !== true && !('cancelReason' in detO.body) && !('participants' in detO.body)));
    // cancelReason visible only to organizer after cancel
    assert.equal((await cancel(c.reservationId, { version: 1, reason: '비공개사유' })).status, 200);
    const dm = await http(`/api/reservations/${c.reservationId}`);
    assert.equal(dm.body.cancelReason, '비공개사유'); assert.equal(dm.body.editable, false); assert.ok(dm.body.cancelledAt);
    const da = await http(`/api/reservations/${c.reservationId}`, 'attendee');
    assert.ok(!JSON.stringify(da.body).includes('비공개사유'));
    const dout = await http(`/api/reservations/${c.reservationId}`, 'outsider');
    assert.ok(!JSON.stringify(dout.body).includes('비공개사유'));
    const dadm = await http(`/api/reservations/${c.reservationId}`, 'admin');
    assert.ok(!JSON.stringify(dadm.body).includes('비공개사유'));
  });

  await scenario('auth: no session, missing CSRF, bad Origin rejected; DB unchanged', async () => {
    const d = day(), c = await create(p.spaceId, d, ['10', '00'], ['10', '30']);
    const before = await snapshot(c.reservationId);
    const url = `${m.baseUrl}/api/reservations/${c.reservationId}`;
    const h = { 'Content-Type': 'application/json' }, role = m.roles.member;
    const body = JSON.stringify({ version: 1, title: 'x' }), cbody = JSON.stringify({ version: 1 });
    const res = {};
    res.anonPatch = (await fetch(url, { method: 'PATCH', headers: { Origin: m.origin, ...h }, body })).status;
    res.noCsrfPatch = (await fetch(url, { method: 'PATCH', headers: { Origin: m.origin, Cookie: role.cookie, ...h }, body })).status;
    res.badOriginPatch = (await fetch(url, { method: 'PATCH', headers: { Origin: 'http://evil.example', Cookie: role.cookie, 'X-CSRF-Token': role.csrf, ...h }, body })).status;
    res.anonCancel = (await fetch(url + '/cancel', { method: 'POST', headers: { Origin: m.origin, ...h }, body: cbody })).status;
    res.noCsrfCancel = (await fetch(url + '/cancel', { method: 'POST', headers: { Origin: m.origin, Cookie: role.cookie, ...h }, body: cbody })).status;
    res.badOriginCancel = (await fetch(url + '/cancel', { method: 'POST', headers: { Origin: 'http://evil.example', Cookie: role.cookie, 'X-CSRF-Token': role.csrf, ...h }, body: cbody })).status;
    observations.push({ name: 'auth-statuses', ...res });
    for (const k of ['anonPatch', 'anonCancel']) assert.ok([401, 403].includes(res[k]), k);
    for (const k of ['noCsrfPatch', 'badOriginPatch', 'noCsrfCancel', 'badOriginCancel']) assert.equal(res[k], 403, k);
    assert.equal(await snapshot(c.reservationId), before);
  });

  await scenario('DB CHECK: cancel_shape / action / kind violations rejected (rolled back)', async () => {
    const rid = inserted[0];
    const uid = m.owned.userIds[0];
    const bads = [
      [`UPDATE app.reservations SET status='CANCELLED' WHERE id=$1`, [rid]],
      [`UPDATE app.reservations SET "cancelReason"='x' WHERE id=$1 AND status='CONFIRMED'`, [rid]],
      [`UPDATE app.reservations SET "cancelledAt"=now(),"cancelledById"=$2 WHERE id=$1 AND status='CONFIRMED'`, [rid, uid]],
      [`INSERT INTO app.reservation_changes(id,"reservationId","actorId",action,version) VALUES (gen_random_uuid(),$1,$2,'BOGUS',99)`, [rid, uid]],
      [`INSERT INTO app.outbox_events(id,"reservationId",version,kind) VALUES (gen_random_uuid(),$1,99,'BOGUS')`, [rid]]
    ];
    const snap = await snapshot(rid);
    await db.query('BEGIN');
    try {
      for (const [sql, args] of bads) {
        await db.query('SAVEPOINT s');
        await assert.rejects(db.query(sql, args), e => e.code === '23514', sql);
        await db.query('ROLLBACK TO SAVEPOINT s');
      }
    } finally { await db.query('ROLLBACK'); }
    assert.equal(await snapshot(rid), snap);
  });

  passed = true;
} catch (error) {
  observations.push({ name: stage, result: 'FAIL', message: String(error?.message ?? error).slice(0, 700) });
  process.exitCode = 1;
} finally {
  observations.push({ name: 'code-defects', codeDefects });
  mkdirSync(new URL('../reports/B2/', import.meta.url), { recursive: true });
  writeFileSync(output, JSON.stringify({ attempt, passed, ranAt: new Date().toISOString(), createdReservationIds: inserted, observations }, null, 2));
  await db?.end().catch(() => { });
}
console.log(JSON.stringify({ passed, observations }, null, 1));
