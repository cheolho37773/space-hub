import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { openF22Database } from '../../backend/scripts/f22-fixture-support.mjs';

// argv: attempt manifest fifo. Synthetic fixture data only; fixture close cleans owned rows.
const attempt = Number(process.argv[2]);
const output = new URL(`../reports/B3/api-${attempt}.json`, import.meta.url);
assert.ok(!existsSync(output));
const m = JSON.parse(readFileSync(process.argv[3], 'utf8'));
assert.ok(m.ready && m.syntheticOnly && m.cleanupOwnedOnly);
const fifo = process.argv[4];
const p = m.targets.primary;
const obs = [], inserted = [];
let db, stage = 'init', passed = false, dayN = Number(process.env.DAY0 ?? 2);
const day = () => new Date(Date.now() + dayN++ * 86400000 + 32400000).toISOString().slice(0, 10);
const at = (d, hh, mm = '00') => `${d}T${hh}:${mm}:00+09:00`;
const code = r => r.body?.code ?? r.body?.error?.code;
async function raw(path, role = 'member', method = 'GET', body, headers = {}) {
  const r = await fetch(m.baseUrl + path, { method, signal: AbortSignal.timeout(15000),
    headers: { Origin: m.origin, ...(m.roles[role] ? { Cookie: m.roles[role].cookie, 'X-CSRF-Token': m.roles[role].csrf } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  return { status: r.status, headers: r.headers, body: await r.json().catch(() => null) };
}
const http = (...a) => raw(...a);
async function create(spaceId, d, s, e, extra = {}, role = 'member') {
  const r = await http(`/api/spaces/${spaceId}/reservations`, role, 'POST', { title: 'B3 synthetic', startAt: at(d, ...s), endAt: at(d, ...e), ...extra }, { 'Idempotency-Key': randomUUID() });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  inserted.push(r.body.reservationId);
  return r.body.reservationId;
}
const uid = name => db.query(`SELECT id,name FROM app.users WHERE id=ANY($1::uuid[]) AND name=$2`, [m.owned.userIds, `${m.namespace} ${name}`]).then(x => x.rows[0]);
const list = (q = '', role = 'member') => http(`/api/me/reservations${q}`, role);
async function all(q, role = 'member') {
  const items = [], pages = [];
  let cursor = null;
  for (let i = 0; i < 20; i++) {
    const r = await list(`?${q}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, role);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    pages.push(r.body.items.length); items.push(...r.body.items);
    cursor = r.body.nextCursor; if (!cursor) return { items, pages };
  }
  throw new Error('too many pages');
}
const ids = items => items.map(i => i.id);
async function move(id, startAt, endAt) {
  const before = Date.now();
  writeFileSync(fifo, JSON.stringify({ command: 'moveReservationToPast', reservationId: id, startAt: startAt.toISOString(), endAt: endAt.toISOString() }) + '\n', { flag: 'a' });
  for (let i = 0; i < 50; i++) { await new Promise(r => setTimeout(r, 200)); const x = (await db.query(`SELECT "startAt" FROM app.reservations WHERE id=$1`, [id])).rows[0]; if (x.startAt.getTime() === startAt.getTime()) return; }
  throw new Error('move not applied ' + before);
}
async function scenario(name, fn) { stage = name; await fn(); obs.push({ name, result: 'PASS' }); }
const ALLOWED = ['id', 'title', 'startAt', 'endAt', 'status', 'role', 'editable', 'space', 'floor', 'building'].sort();
const ctx = {};

try {
  db = await openF22Database();
  const att = await uid('attendee'), out = await uid('outsider'), mem = await uid('member');
  console.log('users', !!att, !!out, !!mem);
  assert.ok(att && out && mem, 'fixture users missing');

  await scenario('baseline: new member list empty; unauth 401; pending/suspended rejected; no-store', async () => {
    const r = await list();
    assert.equal(r.status, 200); assert.deepEqual(r.body.items, []); assert.equal(r.body.nextCursor, null);
    assert.match(r.headers.get('cache-control') ?? '', /no-store/);
    const anon = await fetch(`${m.baseUrl}/api/me/reservations`, { headers: { Origin: m.origin } });
    assert.equal(anon.status, 401);
    for (const role of ['pending', 'suspended']) { const x = await list('', role); assert.ok([401, 403].includes(x.status), role + x.status); obs.push({ name: 'status-' + role, status: x.status }); }
    obs.push({ name: 'baseline-keys', keys: Object.keys(r.body) });
  });

  await scenario('organizer / participant / both (ORGANIZER, no dup) / guest-name-same not linked', async () => {
    const d = day();
    ctx.r1 = await create(p.spaceId, d, ['09', '00'], ['09', '30']);                                  // member organizer, description+roster
    ctx.r2 = await create(p.spaceId, d, ['10', '00'], ['10', '30'], { description: '비공개설명', memberParticipantIds: [mem.id], guestParticipants: [{ name: '게스트X' }] }, 'outsider');
    // Organizer already has a MEMBER participant row (both-state occurs naturally); insert is a no-op safeguard.
    ctx.r3 = await create(p.spaceId, d, ['11', '00'], ['11', '30']);
    await db.query(`INSERT INTO app.reservation_participants(id,"reservationId","memberId",kind) VALUES (gen_random_uuid(),$1,$2,'MEMBER') ON CONFLICT DO NOTHING`, [ctx.r3, mem.id]);
    ctx.r4 = await create(p.spaceId, d, ['12', '00'], ['12', '30'], { guestParticipants: [{ name: mem.name }] }, 'attendee'); // guest named like member
    ctx.r5 = await create(p.spaceId, d, ['13', '00'], ['13', '30'], { memberParticipantIds: [att.id] }, 'outsider'); // other member's, not member
    const r = await all('scope=upcoming');
    const got = Object.fromEntries(r.items.map(i => [i.id, i.role]));
    assert.equal(got[ctx.r1], 'ORGANIZER'); assert.equal(got[ctx.r2], 'PARTICIPANT');
    if (ctx.r3) assert.equal(got[ctx.r3], 'ORGANIZER');
    assert.ok(!(ctx.r4 in got), 'guest name same as member linked'); assert.ok(!(ctx.r5 in got), 'other member reservation leaked');
    assert.equal(new Set(ids(r.items)).size, r.items.length);
    assert.equal(r.items.length, 2 + (ctx.r3 ? 1 : 0));
    for (const i of r.items) {
      assert.deepEqual(Object.keys(i).sort(), ALLOWED);
      assert.deepEqual(Object.keys(i.space).sort(), ['id', 'name', 'type']); assert.deepEqual(Object.keys(i.floor).sort(), ['id', 'name']); assert.deepEqual(Object.keys(i.building).sort(), ['id', 'name']);
      assert.equal(i.status, 'CONFIRMED');
    }
    const s = JSON.stringify(r.items);
    for (const bad of ['비공개설명', '게스트X', 'description', 'participants', 'cancelReason', att.name, out.name]) assert.ok(!s.includes(bad), 'leak ' + bad);
    assert.equal(r.items.find(i => i.id === ctx.r1).editable, true);
    assert.equal(r.items.find(i => i.id === ctx.r2).editable, false);
    assert.equal(r.items.find(i => i.id === ctx.r1).startAt && new Date(r.items.find(i => i.id === ctx.r1).startAt).toISOString(), new Date(at(d, '09')).toISOString());
    // attendee sees r2? no (not on roster) ; attendee sees r4 organizer + r5 participant
    const a = await all('scope=upcoming', 'attendee');
    assert.deepEqual(new Set(ids(a.items)), new Set([ctx.r4, ctx.r5]));
    // outsider sees r2,r3?,r5
    const o = await all('scope=upcoming', 'outsider');
    assert.ok(ids(o.items).includes(ctx.r2) && ids(o.items).includes(ctx.r5) && !ids(o.items).includes(ctx.r1));
    obs.push({ name: 'roles', got, roleAllOrganizer: ctx.r3 ? 'r3 created' : 'r3 rejected' });
  });

  await scenario('role filter organizer/participant', async () => {
    const org = await all('role=organizer'), par = await all('role=participant'), al = await all('role=all');
    assert.ok(org.items.every(i => i.role === 'ORGANIZER') && ids(org.items).includes(ctx.r1) && !ids(org.items).includes(ctx.r2));
    assert.ok(par.items.every(i => i.role === 'PARTICIPANT') && ids(par.items).includes(ctx.r2) && !ids(par.items).includes(ctx.r1));
    obs.push({ name: 'filter-counts', organizer: org.items.length, participant: par.items.length, all: al.items.length, r3InParticipant: ctx.r3 ? ids(par.items).includes(ctx.r3) : null });
    assert.equal(al.items.length, org.items.length + par.items.length);
    assert.deepEqual(ids((await all('scope=upcoming&role=organizer')).items), ids(org.items));
  });

  await scenario('removed from roster via B2 PATCH disappears immediately', async () => {
    const x = await http(`/api/reservations/${ctx.r2}`, 'outsider', 'PATCH', { version: 1, memberParticipantIds: [] });
    assert.equal(x.status, 200, JSON.stringify(x.body));
    const r = await all('scope=upcoming');
    assert.ok(!ids(r.items).includes(ctx.r2));
  });

  await scenario('cancelled tab: cancelled shown w/ status CANCELLED, absent from upcoming/past; reason not leaked; participant sees cancelled', async () => {
    const c1 = await create(p.spaceId, day(), ['09', '00'], ['09', '30'], {});
    const c2d = day();
    const c2 = await create(p.spaceId, c2d, ['09', '00'], ['09', '30'], { memberParticipantIds: [att.id] }, 'outsider');
    ctx.c1 = c1; ctx.c2 = c2;
    assert.equal((await http(`/api/reservations/${c1}/cancel`, 'member', 'POST', { version: 1, reason: '비공개사유Z' })).status, 200);
    assert.equal((await http(`/api/reservations/${c2}/cancel`, 'outsider', 'POST', { version: 1, reason: '비공개사유Y' })).status, 200);
    const cx = await all('scope=cancelled'); assert.ok(ids(cx.items).includes(c1)); assert.ok(cx.items.every(i => i.status === 'CANCELLED' && i.editable === false));
    assert.ok(!JSON.stringify(cx.body ?? cx.items).includes('비공개사유'));
    assert.ok(!ids((await all('scope=upcoming')).items).includes(c1)); assert.ok(!ids((await all('scope=past')).items).includes(c1));
    assert.ok(ids((await all('scope=cancelled', 'attendee')).items).includes(c2));
    assert.ok(!ids((await all('scope=cancelled')).items).includes(c2));
  });

  await scenario('past tab (fixture move) desc order; in-progress stays in upcoming; ended leaves upcoming', async () => {
    const now = Date.now(), H = 3600000;
    const pa = await create(p.spaceId, day(), ['14', '00'], ['14', '30']);
    const pb = await create(p.spaceId, day(), ['14', '00'], ['14', '30']);
    const ip = await create(p.otherFloorSpaceId, day(), ['14', '00'], ['14', '30']);
    await move(pa, new Date(now - 5 * H), new Date(now - 4 * H));
    await move(pb, new Date(now - 3 * H), new Date(now - 2 * H));
    await move(ip, new Date(now - 30 * 60000), new Date(now + 30 * 60000));
    const past = await all('scope=past'), up = await all('scope=upcoming');
    assert.deepEqual(ids(past.items).filter(i => [pa, pb].includes(i)), [pb, pa]);
    assert.ok(!ids(up.items).includes(pa) && !ids(up.items).includes(pb));
    const inp = up.items.find(i => i.id === ip); assert.ok(inp, 'in-progress missing from upcoming'); assert.equal(inp.editable, false); assert.ok(!ids(past.items).includes(ip));
    const starts = past.items.map(i => +new Date(i.startAt)); assert.deepEqual(starts, [...starts].sort((a, b) => b - a));
    const ust = up.items.map(i => +new Date(i.startAt)); assert.deepEqual(ust, [...ust].sort((a, b) => a - b));
    assert.equal(up.items[0].id, ip);
    ctx.past = [pa, pb]; ctx.ip = ip;
  });

  await scenario('invalid queries 400 MY_RESERVATIONS_INPUT_INVALID', async () => {
    const qs = ['?scope=bad', '?role=x', '?foo=1', '?scope=', '?scope=upcoming&scope=past', '?cursor=garbage', '?cursor=', '?SCOPE=upcoming', '?scope=UPCOMING', '?limit=5', '?scope=past&cursor=' + encodeURIComponent('e30')];
    const res = [];
    for (const q of qs) { const r = await list(q); res.push({ q, status: r.status, code: code(r) }); assert.equal(r.status, 400, q); assert.equal(code(r), 'MY_RESERVATIONS_INPUT_INVALID', q + JSON.stringify(r.body)); }
    obs.push({ name: 'invalid-query-results', res });
    // cursor from one scope reused in another
    const small = await create(p.spaceId, day(), ['15', '00'], ['15', '30']); void small;
  });

  await scenario('pagination: 23 extra upcoming, pages 20+rest, no dup/missing, stable order', async () => {
    const before = await all('scope=upcoming'), extra = [];
    for (let i = 0; i < 8; i++) { const d = day(); for (const h of ['09', '10', '11']) if (extra.length < 23) extra.push(await create(p.spaceId, d, [h, '00'], [h, '30'])); }
    const r = await all('scope=upcoming');
    assert.ok(r.pages[0] === 20 && r.pages.length >= 2, JSON.stringify(r.pages));
    assert.equal(new Set(ids(r.items)).size, r.items.length);
    const expected = new Set([...ids(before.items), ...extra]);
    assert.deepEqual(new Set(ids(r.items)), expected);
    const st = r.items.map(i => [+new Date(i.startAt), i.id]); assert.deepEqual(st, [...st].sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1)));
    const first = await list('?scope=upcoming'); assert.equal(first.body.items.length, 20); assert.ok(typeof first.body.nextCursor === 'string');
    assert.ok(!('total' in first.body) && !('count' in first.body), 'total exposed');
    // cursor tampering
    const bad = await list(`?scope=upcoming&cursor=${encodeURIComponent(first.body.nextCursor.slice(0, -3) + 'zzz')}`);
    obs.push({ name: 'tampered-cursor', status: bad.status, code: code(bad) });
    assert.equal(bad.status, 400);
    obs.push({ name: 'pages', pages: r.pages, totalUpcoming: r.items.length });
    // exact boundary: past tab cursor round trip with 2 items works
  });

  passed = true;
} catch (error) {
  obs.push({ name: stage, result: 'FAIL', message: String(error?.stack ?? error).slice(0, 900) });
  process.exitCode = 1;
} finally {
  mkdirSync(new URL('../reports/B3/', import.meta.url), { recursive: true });
  writeFileSync(output, JSON.stringify({ attempt, passed, ranAt: new Date().toISOString(), createdReservationIds: inserted, observations: obs }, null, 2));
  await db?.end().catch(() => {});
}
console.log(JSON.stringify({ passed, observations: obs }, null, 1));
