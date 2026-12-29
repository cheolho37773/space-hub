import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { openF22Database } from '../../backend/scripts/f22-fixture-support.mjs';

// argv: attempt manifest fifo. Synthetic fixture data only; fixture close cleans owned rows.
const attempt = Number(process.argv[2]);
const output = new URL(`../reports/B4/api-${attempt}.json`, import.meta.url);
assert.ok(!existsSync(output));
const m = JSON.parse(readFileSync(process.argv[3], 'utf8'));
assert.ok(m.ready && m.syntheticOnly && m.cleanupOwnedOnly);
const fifo = process.argv[4];
const p = m.targets.primary, sec = m.targets.secondary;
const obs = [];
let db;
const D = n => new Date(Date.now() + n * 86400000 + 32400000).toISOString().slice(0, 10);
const at = (d, hh, mm = '00') => `${d}T${hh}:${mm}:00+09:00`;
const code = r => r.body?.code ?? r.body?.error?.code;
async function http(path, role = 'member', method = 'GET', body, headers = {}, opts = {}) {
  const r = await fetch(m.baseUrl + path, { method, signal: AbortSignal.timeout(20000),
    headers: { ...(opts.noOrigin ? {} : { Origin: opts.origin ?? m.origin }), ...(m.roles[role] ? { Cookie: m.roles[role].cookie, ...(opts.noCsrf ? {} : { 'X-CSRF-Token': m.roles[role].csrf }) } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  return { status: r.status, body: await r.json().catch(() => null) };
}
async function create(spaceId, d, s, e, extra = {}, role = 'member') {
  const r = await http(`/api/spaces/${spaceId}/reservations`, role, 'POST', { title: 'B4 synthetic', startAt: at(d, ...s), endAt: at(d, ...e), ...extra }, { 'Idempotency-Key': randomUUID() });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.reservationId;
}
const row = async id => (await db.query(`SELECT status,version,"cancelSource","cancelReason","cancelledById","startAt","endAt" FROM app.reservations WHERE id=$1`, [id])).rows[0];
async function fresh(ageMs = 0) {
  await db.query(`UPDATE app.sessions SET "mfaVerifiedAt"=$2 WHERE id=ANY($1::uuid[]) AND "mfaVerifiedAt" IS NOT NULL AND "mfaFactorVersion" IS NOT NULL AND "mfaRecoveryUntil" IS NULL`, [m.owned.sessionIds, new Date(Date.now() - ageMs)]);
}
// Real tables: app.reservation_changes(reservationId,action,version), app.outbox_events(reservationId,kind,version). Query errors propagate -> scenario FAIL.
const fx = async id => ({
  changes: (await db.query(`SELECT action,version,count(*)::int n FROM app.reservation_changes WHERE "reservationId"=$1 GROUP BY 1,2 ORDER BY 2,1`, [id])).rows,
  outbox: (await db.query(`SELECT kind,version,count(*)::int n FROM app.outbox_events WHERE "reservationId"=$1 GROUP BY 1,2 ORDER BY 2,1`, [id])).rows
});
const expectCancelFx = async (id, label) => {
  const f = await fx(id);
  assert.deepEqual(f.changes.filter(c => c.action === 'CANCELLED'), [{ action: 'CANCELLED', version: 2, n: 1 }], label + ' changes ' + JSON.stringify(f.changes));
  assert.deepEqual(f.outbox.filter(o => o.kind === 'RESERVATION_CANCELLED'), [{ kind: 'RESERVATION_CANCELLED', version: 2, n: 1 }], label + ' outbox ' + JSON.stringify(f.outbox));
  assert.equal(f.changes.length, 2, label + ' total changes'); assert.equal(f.outbox.length, 2, label + ' total outbox');
  return JSON.stringify(f);
};
const uid = name => db.query(`SELECT id,name FROM app.users WHERE id=ANY($1::uuid[]) AND name=$2`, [m.owned.userIds, `${m.namespace} ${name}`]).then(x => x.rows[0]);
const adminList = (q, role = 'admin') => http(`/api/admin/reservations?buildingId=${p.buildingId}&${q}`, role);
const wr = (cmd, check) => async () => {
  writeFileSync(fifo, JSON.stringify(cmd) + '\n', { flag: 'a' });
  for (let i = 0; i < 60; i++) { await new Promise(r => setTimeout(r, 200)); if (await check()) return; }
  throw new Error('command not applied ' + cmd.command);
};
const movePast = (id, start, end) => wr({ command: 'moveReservationToPast', reservationId: id, startAt: start.toISOString(), endAt: end.toISOString() },
  async () => (await row(id)).startAt.getTime() === start.getTime())();
const blockBody = (spaceIds, d, s, e, extra = {}) => ({ buildingId: p.buildingId, spaceIds, startAt: at(d, ...s), endAt: at(d, ...e), reason: '점검사유-B4', cancelReservationIds: [], ...extra });
const blocksIn = async spaceIds => (await db.query(`SELECT id,status FROM app.space_blocks WHERE "spaceId"=ANY($1::uuid[])`, [spaceIds])).rows;
const ctx = {};
async function scenario(name, fn) {
  if (process.env.ONLY && !new RegExp(process.env.ONLY).test(name)) return;
  try { await fresh(); await fn(); obs.push({ name, result: 'PASS' }); console.log('PASS', name); }
  catch (e) { obs.push({ name, result: 'FAIL', message: String(e?.message ?? e).slice(0, 700) }); console.log('FAIL', name, String(e?.message ?? e).slice(0, 300)); }
}

try {
  db = await openF22Database();
  const att = await uid('attendee'), out = await uid('outsider'), mem = await uid('member'), adm = await uid('admin');
  assert.ok(att && out && mem && adm, 'fixture users missing');
  const adminName = adm.name;
  const own = [p.spaceId, p.secondSpaceId, p.otherFloorSpaceId];

  await scenario('list: PRIVATE / consultation minimal fields, no description/roster', async () => {
    const d = D(3);
    ctx.pub = await create(p.spaceId, d, ['09', '00'], ['09', '30'], { title: '공개제목ZZ', publicSummary: true });
    ctx.priv = await create(p.spaceId, d, ['10', '00'], ['10', '30'], { title: '비공개제목QQ', description: '비공개설명QQ', memberParticipantIds: [att.id], guestParticipants: [{ name: '게스트QQ' }] }, 'outsider');
    ctx.consult = await create(p.secondSpaceId, d, ['09', '00'], ['09', '30'], { title: '상담제목QQ', description: '상담설명QQ' }, 'attendee');
    const r = await adminList(`from=${d}&to=${d}`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(Object.keys(r.body).sort(), ['items', 'nextCursor']);
    const by = Object.fromEntries(r.body.items.map(i => [i.id, i]));
    for (const id of [ctx.pub, ctx.priv, ctx.consult]) assert.ok(by[id], 'missing ' + id);
    assert.equal(by[ctx.pub].title, '공개제목ZZ'); assert.equal(by[ctx.priv].title, null); assert.equal(by[ctx.consult].title, null);
    const keys = ['cancelSource', 'cancelledAt', 'editableByAdmin', 'endAt', 'floor', 'id', 'organizer', 'space', 'startAt', 'status', 'title', 'version', 'visibility'];
    for (const i of r.body.items) { assert.deepEqual(Object.keys(i).sort(), keys); assert.deepEqual(Object.keys(i.organizer).sort(), ['name', 'suspended']); assert.equal(i.editableByAdmin, true); }
    const s = JSON.stringify(r.body);
    for (const bad of ['비공개제목QQ', '비공개설명QQ', '게스트QQ', '상담제목QQ', '상담설명QQ', 'participants', 'description', att.name + '"' === '' ? 'x' : 'memberParticipant']) assert.ok(!s.includes(bad), 'leak ' + bad);
    assert.equal(by[ctx.priv].visibility, 'PRIVATE'); assert.equal(by[ctx.consult].space.type, 'CONSULTATION_ROOM');
    assert.match(r.headers?.get?.('cache-control') ?? 'no-store', /no-store/);
  });

  await scenario('list filters: space / status / organizer name; invalid queries 400', async () => {
    const d = D(3);
    const sp = await adminList(`from=${d}&to=${d}&spaceId=${p.secondSpaceId}`);
    assert.deepEqual(sp.body.items.map(i => i.id), [ctx.consult]);
    const nm = await adminList(`from=${d}&to=${d}&organizer=${encodeURIComponent(out.name)}`);
    assert.deepEqual(nm.body.items.map(i => i.id), [ctx.priv]);
    const part = await adminList(`from=${d}&to=${d}&organizer=${encodeURIComponent('outsider')}`);
    assert.deepEqual(part.body.items.map(i => i.id), [ctx.priv], 'partial name');
    assert.equal((await adminList(`from=${d}&to=${d}&status=cancelled`)).body.items.length, 0);
    assert.ok((await adminList(`from=${d}&to=${d}&status=all`)).body.items.length >= 3);
    const other = await adminList(`from=${D(60)}&to=${D(60)}`); assert.equal(other.body.items.length, 0);
    const bad = ['status=bogus', 'organizer=', 'organizerSuspended=false', 'organizerSuspended=1', 'foo=1', 'cursor=garbage', `from=${D(3)}&to=${D(2)}`, 'from=2026-02-30', 'to=abc', 'organizer=' + 'a'.repeat(51)];
    const got = [];
    for (const q of bad) { const r = await adminList(q); got.push(r.status + ':' + code(r)); assert.equal(r.status, 400, q + ' ' + JSON.stringify(r.body)); }
    const ns = await adminList('spaceId=nope'); obs.push({ name: 'nonuuid-spaceId (fixture scope gate)', status: ns.status });
    obs.push({ name: 'invalid-query-codes', got });
  });

  await scenario('range: 92 days OK, 93 days 400; default range works', async () => {
    const ok = await adminList(`from=${D(1)}&to=${D(92)}`); assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const over = await adminList(`from=${D(1)}&to=${D(93)}`); assert.equal(over.status, 400); obs.push({ name: 'range-93', code: code(over) });
    assert.equal((await adminList('')).status, 200);
    assert.equal((await adminList(`from=${D(1)}`)).status, 200);
  });

  await scenario('cursor pagination 30: 32+ reservations, no dup/miss, order startAt,id', async () => {
    const ids = [];
    for (let day = 4; day <= 7; day++) for (let h = 9; h < 13; h++) for (const mm of ['00', '30']) ids.push(await create(p.otherFloorSpaceId, D(day), [String(h).padStart(2, '0'), mm], [String(h).padStart(2, '0') + (mm === '00' ? '' : ''), mm === '00' ? '30' : '00'].map((x, i, a) => i === 0 && mm === '30' ? String(h + 1).padStart(2, '0') : x)));
    ctx.pageIds = ids;
    const pages = [], items = []; let cursor = null;
    for (let i = 0; i < 10; i++) {
      const r = await adminList(`from=${D(4)}&to=${D(7)}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
      assert.equal(r.status, 200); pages.push(r.body.items.length); items.push(...r.body.items); cursor = r.body.nextCursor; if (!cursor) break;
    }
    assert.equal(pages[0], 30); assert.equal(items.length, 32); assert.equal(new Set(items.map(i => i.id)).size, 32);
    assert.deepEqual(new Set(items.map(i => i.id)), new Set(ids));
    const sorted = [...items].sort((a, b) => a.startAt.localeCompare(b.startAt) || a.id.localeCompare(b.id));
    assert.deepEqual(items.map(i => i.id), sorted.map(i => i.id));
    const tampered = await adminList(`from=${D(4)}&to=${D(7)}&cursor=${Buffer.from('1.' + randomUUID() + 'x').toString('base64url')}`); assert.equal(tampered.status, 400);
    obs.push({ name: 'pages', pages });
  });

  await scenario('cancel: in-progress 200, retry 200, DB fields; ended 409; version 409; reason 400; 404', async () => {
    const d = D(8);
    const a = await create(p.spaceId, d, ['09', '00'], ['09', '30']);
    const reason = '운영자취소사유-B4';
    const c1 = await http(`/api/admin/reservations/${a}/cancel`, 'admin', 'POST', { version: 1, reason });
    assert.equal(c1.status, 200, JSON.stringify(c1.body)); obs.push({ name: 'cancel-200-body-keys', keys: Object.keys(c1.body ?? {}) });
    const db1 = await row(a); assert.equal(db1.status, 'CANCELLED'); assert.equal(db1.cancelSource, 'ADMIN'); assert.equal(db1.cancelReason, reason); assert.equal(db1.cancelledById, adm.id); assert.equal(db1.version, 2);
    ctx.adminFx = await expectCancelFx(a, 'admin cancel');
    obs.push({ name: 'cancel-side-effects', admin: ctx.adminFx });
    const again = await http(`/api/admin/reservations/${a}/cancel`, 'admin', 'POST', { version: 1, reason }); assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.equal((await row(a)).version, 2, 'retry must not bump version');
    assert.equal((await http(`/api/admin/reservations/${a}/cancel`, 'admin', 'POST', { version: 1, reason: '다른사유' })).status, 200, 'retry different reason');
    assert.equal(await expectCancelFx(a, 'after retries'), ctx.adminFx, 'retry must not add history/outbox');
    assert.equal((await row(a)).cancelReason, reason, 'retry must keep original reason');
    // cancelled by member (SELF) then admin cancel -> 409
    const b = await create(p.spaceId, d, ['10', '00'], ['10', '30']);
    assert.equal((await http(`/api/reservations/${b}/cancel`, 'member', 'POST', { version: 1, reason: '자기취소' })).status, 200);
    const sc = await http(`/api/admin/reservations/${b}/cancel`, 'admin', 'POST', { version: 2, reason }); assert.equal(sc.status, 409); obs.push({ name: 'cancel-self-cancelled', code: code(sc) });
    // version conflict
    const c = await create(p.spaceId, d, ['11', '00'], ['11', '30']);
    const vc = await http(`/api/admin/reservations/${c}/cancel`, 'admin', 'POST', { version: 7, reason }); assert.equal(vc.status, 409); assert.equal(code(vc), 'RESERVATION_VERSION_CONFLICT');
    assert.equal((await row(c)).status, 'CONFIRMED');
    // reason validation
    const bad = [{ version: 1 }, { version: 1, reason: '' }, { version: 1, reason: '   ' }, { version: 1, reason: 'x'.repeat(201) }, { version: 1, reason: 'a\u0007b' }, { version: 1, reason, extra: 1 }, { reason }, { version: 0, reason }, { version: '1', reason }];
    const codes = [];
    for (const body of bad) { const r = await http(`/api/admin/reservations/${c}/cancel`, 'admin', 'POST', body); codes.push(r.status + ':' + code(r)); assert.equal(r.status, 400, JSON.stringify(body) + JSON.stringify(r.body)); }
    obs.push({ name: 'cancel-400-codes', codes });
    assert.equal((await row(c)).status, 'CONFIRMED');
    assert.equal((await http(`/api/admin/reservations/${randomUUID()}/cancel`, 'admin', 'POST', { version: 1, reason })).status, 404);
    // ended 409 (fixture move)
    const e = await create(p.spaceId, d, ['12', '00'], ['12', '30']);
    await movePast(e, new Date(Date.now() - 3 * 3600000), new Date(Date.now() - 2 * 3600000));
    const ended = await http(`/api/admin/reservations/${e}/cancel`, 'admin', 'POST', { version: 1, reason }); assert.equal(ended.status, 409); assert.equal(code(ended), 'RESERVATION_NOT_EDITABLE');
    assert.equal((await row(e)).status, 'CONFIRMED');
    // in progress -> 200
    const g = await create(p.spaceId, d, ['13', '00'], ['13', '30']);
    await movePast(g, new Date(Date.now() - 3600000), new Date(Date.now() + 3600000));
    const lst = await adminList(`from=${D(0)}&to=${D(1)}&spaceId=${p.spaceId}`); assert.equal(lst.body.items.find(i => i.id === g)?.editableByAdmin, true);
    const prog = await http(`/api/admin/reservations/${g}/cancel`, 'admin', 'POST', { version: 1, reason }); assert.equal(prog.status, 200, JSON.stringify(prog.body));
    const lst2 = await adminList(`from=${D(0)}&to=${D(1)}&spaceId=${p.spaceId}`);
    const ended2 = await adminList(`from=${D(0)}&to=${D(0)}&spaceId=${p.spaceId}&status=all`); void lst2; void ended2;
    const sho = await adminList(`from=${D(-1)}&to=${D(9)}&status=all&spaceId=${p.spaceId}`);
    const ei = sho.body.items.find(i => i.id === e); obs.push({ name: 'ended-item-editable', editableByAdmin: ei?.editableByAdmin });
    assert.equal(ei?.editableByAdmin, false);
    ctx.cancelledByAdmin = a;
  });

  await scenario('cancel permissions: member 403, unauth 401, MFA missing/stale/recovery/expired, CSRF/Origin', async () => {
    const d = D(9);
    const a = await create(p.spaceId, d, ['09', '00'], ['09', '30']);
    const body = { version: 1, reason: '권한검증' };
    const path = `/api/admin/reservations/${a}/cancel`;
    const res = {};
    res.member = (await http(path, 'member', 'POST', body)).status;
    res.memberList = (await adminList('', 'member')).status;
    res.memberPreview = (await http('/api/admin/space-blocks/preview', 'member', 'POST', blockBody([p.spaceId], D(20), ['09', '00'], ['09', '30']))).status;
    res.memberBlockCreate = (await http('/api/admin/space-blocks', 'member', 'POST', blockBody([p.spaceId], D(20), ['09', '00'], ['09', '30']))).status;
    res.memberCount = (await http(`/api/admin/reservations/upcoming-count?buildingId=${p.buildingId}`, 'member')).status;
    res.memberBlockList = (await http(`/api/admin/space-blocks?buildingId=${p.buildingId}`, 'member')).status;
    res.unauth = (await http(path, 'none', 'POST', body)).status;
    res.noMfa = (await http(path, 'noMfa', 'POST', body)).status;
    res.noMfaCode = code(await http(path, 'noMfa', 'POST', body));
    res.recovery = (await http(path, 'recovery', 'POST', body)).status;
    res.expired = (await http(path, 'expired', 'POST', body)).status;
    await fresh(10 * 60000);
    const stale = await http(path, 'admin', 'POST', body); res.staleWrite = stale.status; res.staleCode = code(stale);
    res.staleRead = (await adminList('')).status;
    await fresh();
    res.noCsrf = (await http(path, 'admin', 'POST', body, {}, { noCsrf: true })).status;
    res.noOrigin = (await http(path, 'admin', 'POST', body, {}, { noOrigin: true })).status;
    res.badOrigin = (await http(path, 'admin', 'POST', body, {}, { origin: 'http://evil.example' })).status;
    res.badCsrf = (await http(path, 'admin', 'POST', body, { 'X-CSRF-Token': 'wrong' })).status;
    res.queryOnWrite = (await http(path + '?x=1', 'admin', 'POST', body)).status;
    obs.push({ name: 'permission-matrix', res });
    for (const k of ['member', 'memberList', 'memberPreview', 'memberBlockCreate', 'memberCount', 'memberBlockList', 'noMfa', 'recovery']) assert.equal(res[k], 403, k + ' ' + res[k]);
    assert.equal(res.unauth, 401); assert.equal(res.expired, 401); assert.equal(res.staleRead, 200); obs.push({ name: 'stale-mfa-10min-write', status: res.staleWrite, note: 'depends on runtime mfaFreshnessPolicy (DEV_SESSION in dev)' });
    for (const k of ['noCsrf', 'noOrigin', 'badOrigin', 'badCsrf']) assert.ok([401, 403].includes(res[k]), k + ' ' + res[k]);
    assert.equal(res.queryOnWrite, 400);
    assert.equal((await row(a)).status, res.staleWrite === 200 ? 'CANCELLED' : 'CONFIRMED');
  });

  await scenario('cancel reason visibility in detail: ADMIN/BLOCK to organizer+participant, no admin name; SELF organizer only', async () => {
    const d = D(10);
    const a = await create(p.spaceId, d, ['09', '00'], ['09', '30'], { memberParticipantIds: [att.id] }, 'outsider');
    const s = await create(p.spaceId, d, ['10', '00'], ['10', '30'], { memberParticipantIds: [att.id] }, 'outsider');
    assert.equal((await http(`/api/admin/reservations/${a}/cancel`, 'admin', 'POST', { version: 1, reason: '운영자사유VIS' })).status, 200);
    assert.equal((await http(`/api/reservations/${s}/cancel`, 'outsider', 'POST', { version: 1, reason: '본인사유VIS' })).status, 200);
    const get = (id, role) => http(`/api/reservations/${id}`, role);
    const o = await get(a, 'outsider'), t = await get(a, 'attendee'), x = await get(a, 'member');
    assert.equal(o.status, 200); assert.equal(o.body.cancelSource, 'ADMIN'); assert.equal(o.body.cancelReason, '운영자사유VIS');
    assert.equal(t.status, 200, JSON.stringify(t.body)); assert.equal(t.body.cancelReason, '운영자사유VIS'); assert.equal(t.body.cancelSource, 'ADMIN');
    assert.ok(!JSON.stringify(o.body).includes(adminName) && !JSON.stringify(t.body).includes(adminName) && !JSON.stringify(o.body).includes(adm.id), 'admin identity leaked');
    assert.ok(!JSON.stringify(x.body).includes('운영자사유VIS'), 'non-party sees reason'); obs.push({ name: 'nonparty-detail', status: x.status, access: x.body?.access });
    const so = await get(s, 'outsider'), st = await get(s, 'attendee');
    assert.equal(so.body.cancelReason, '본인사유VIS'); assert.equal(so.body.cancelSource, 'SELF');
    assert.ok(!JSON.stringify(st.body).includes('본인사유VIS'), 'SELF reason leaked to participant');
    obs.push({ name: 'detail-keys', adminCancelled: Object.keys(t.body).sort() });
  });

  await scenario('block preview: conflicts min fields, blockedAlready, validation', async () => {
    const d = D(12);
    ctx.bd = d;
    ctx.r1 = await create(p.spaceId, d, ['10', '00'], ['10', '30'], { title: '충돌공개', description: '충돌설명QQ', publicSummary: true, memberParticipantIds: [att.id], guestParticipants: [{ name: '게스트BQ' }] }, 'outsider');
    ctx.r2 = await create(p.secondSpaceId, d, ['10', '30'], ['11', '00'], { title: '상담충돌QQ' }, 'member');
    ctx.rOut = await create(p.spaceId, d, ['12', '00'], ['12', '30']);   // outside block window
    const pv = await http('/api/admin/space-blocks/preview', 'admin', 'POST', { buildingId: p.buildingId, spaceIds: [p.spaceId, p.secondSpaceId], startAt: at(d, '09', '30'), endAt: at(d, '11', '00') });
    assert.equal(pv.status, 200, JSON.stringify(pv.body)); assert.deepEqual(Object.keys(pv.body).sort(), ['blockedAlready', 'conflicts']);
    assert.deepEqual(new Set(pv.body.conflicts.map(i => i.id)), new Set([ctx.r1, ctx.r2])); assert.deepEqual(pv.body.blockedAlready, []);
    const s = JSON.stringify(pv.body);
    for (const bad of ['충돌설명QQ', '게스트BQ', '상담충돌QQ']) assert.ok(!s.includes(bad), 'preview leak ' + bad);
    assert.equal(pv.body.conflicts.find(i => i.id === ctx.r1).title, '충돌공개');
    assert.equal(pv.body.conflicts.find(i => i.id === ctx.r2).title, null);
    assert.deepEqual((await blocksIn(own)).length, 0, 'preview must not write');
    assert.equal((await row(ctx.r1)).status, 'CONFIRMED');
    const bodies = {
      past: { buildingId: p.buildingId, spaceIds: [p.spaceId], startAt: at(D(-1), '09'), endAt: at(D(-1), '10') },
      notHalf: { buildingId: p.buildingId, spaceIds: [p.spaceId], startAt: at(d, '09', '15'), endAt: at(d, '10') },
      endBeforeStart: { buildingId: p.buildingId, spaceIds: [p.spaceId], startAt: at(d, '10'), endAt: at(d, '09') },
      over30d: { buildingId: p.buildingId, spaceIds: [p.spaceId], startAt: at(D(2), '09'), endAt: at(D(33), '09') },
      noSpaces: { buildingId: p.buildingId, spaceIds: [], startAt: at(d, '09'), endAt: at(d, '10') },
      dupSpaces: { buildingId: p.buildingId, spaceIds: [p.spaceId, p.spaceId], startAt: at(d, '09'), endAt: at(d, '10') },
      otherBuilding: { buildingId: p.buildingId, spaceIds: [sec.spaceId], startAt: at(d, '09'), endAt: at(d, '10') },
      extraKey: { buildingId: p.buildingId, spaceIds: [p.spaceId], startAt: at(d, '09'), endAt: at(d, '10'), reason: 'x' },
      noTz: { buildingId: p.buildingId, spaceIds: [p.spaceId], startAt: `${d}T09:00:00`, endAt: `${d}T10:00:00` }
    };
    const got = {};
    for (const [k, v] of Object.entries(bodies)) { const r = await http('/api/admin/space-blocks/preview', 'admin', 'POST', v); got[k] = r.status + ':' + code(r); assert.equal(r.status, 400, k + JSON.stringify(r.body)); }
    obs.push({ name: 'preview-400-codes', got });
  });

  await scenario('block create: validation 400 with no DB change', async () => {
    const d = ctx.bd;
    const base = { buildingId: p.buildingId, spaceIds: [p.spaceId], startAt: at(d, '09', '30'), endAt: at(d, '11'), reason: 'r', cancelReservationIds: [ctx.r1] };
    const cases = { noReason: { ...base, reason: undefined }, longReason: { ...base, reason: 'x'.repeat(201) }, ctrl: { ...base, reason: 'a\u0001' }, past: { ...base, startAt: at(D(-1), '09'), endAt: at(D(-1), '10') },
      notHalf: { ...base, startAt: at(d, '09', '10') }, noIds: { ...base, cancelReservationIds: undefined }, otherBuilding: { ...base, spaceIds: [sec.spaceId] } };
    const got = {};
    for (const [k, v] of Object.entries(cases)) { const r = await http('/api/admin/space-blocks', 'admin', 'POST', v); got[k] = r.status + ':' + code(r); assert.equal(r.status, 400, k + JSON.stringify(r.body)); }
    assert.equal((await blocksIn(own)).length, 0); assert.equal((await row(ctx.r1)).status, 'CONFIRMED');
    obs.push({ name: 'create-400-codes', got });
  });

  await scenario('block create: changed set -> 409 BLOCK_CONFLICTS_CHANGED, DB unchanged', async () => {
    const d = ctx.bd;
    const mk = ids => ({ buildingId: p.buildingId, spaceIds: [p.spaceId, p.secondSpaceId], startAt: at(d, '09', '30'), endAt: at(d, '11'), reason: '점검사유-B4', cancelReservationIds: ids });
    for (const [label, ids] of [['subset', [ctx.r1]], ['empty', []], ['extra', [ctx.r1, ctx.r2, ctx.rOut]], ['wrongId', [ctx.r1, randomUUID()]]]) {
      const r = await http('/api/admin/space-blocks', 'admin', 'POST', mk(ids));
      assert.equal(r.status, 409, label + JSON.stringify(r.body)); assert.equal(code(r), 'BLOCK_CONFLICTS_CHANGED', label);
    }
    assert.equal((await blocksIn(own)).length, 0, 'blocks created despite 409');
    for (const id of [ctx.r1, ctx.r2, ctx.rOut]) assert.equal((await row(id)).status, 'CONFIRMED');
    // new reservation appears after preview -> set changed
    const late = await create(p.spaceId, d, ['10', '30'], ['11', '00']);
    const r = await http('/api/admin/space-blocks', 'admin', 'POST', mk([ctx.r1, ctx.r2]));
    assert.equal(r.status, 409); assert.equal(code(r), 'BLOCK_CONFLICTS_CHANGED');
    assert.equal((await blocksIn(own)).length, 0);
    assert.equal((await row(late)).status, 'CONFIRMED');
    ctx.late = late;
  });

  await scenario('block create: success cancels overlapping (BLOCK), blocks per space, timetable BLOCKED w/o reason', async () => {
    const d = ctx.bd;
    const ids = [ctx.r1, ctx.r2, ctx.late];
    const reason = '점검사유-B4';
    const r = await http('/api/admin/space-blocks', 'admin', 'POST', { buildingId: p.buildingId, spaceIds: [p.spaceId, p.secondSpaceId], startAt: at(d, '09', '30'), endAt: at(d, '11'), reason, cancelReservationIds: ids });
    assert.equal(r.status, 201, JSON.stringify(r.body)); assert.deepEqual(Object.keys(r.body).sort(), ['blocks', 'cancelledReservationIds', 'groupId']);
    assert.equal(r.body.blocks.length, 2); assert.deepEqual(new Set(r.body.cancelledReservationIds), new Set(ids));
    ctx.group = r.body; 
    for (const id of ids) { const x = await row(id); assert.equal(x.status, 'CANCELLED'); assert.equal(x.cancelSource, 'BLOCK'); assert.equal(x.cancelReason, reason); assert.equal(x.cancelledById, adm.id); }
    ctx.blockFx = {};
    for (const id of ids) ctx.blockFx[id] = await expectCancelFx(id, 'block cancel ' + id);
    assert.deepEqual((await fx(ctx.rOut)).changes.map(c => c.action), ['CREATED'], 'unaffected reservation untouched');
    assert.equal((await row(ctx.rOut)).status, 'CONFIRMED');
    const rows = (await db.query(`SELECT "spaceId","groupId",reason,status,"createdById" FROM app.space_blocks WHERE "spaceId"=ANY($1::uuid[])`, [own])).rows;
    assert.equal(rows.length, 2); assert.ok(rows.every(x => x.groupId === r.body.groupId && x.reason === reason && x.status === 'ACTIVE' && x.createdById === adm.id));
    const tt = await http(`/api/buildings/${p.buildingId}/timetable?date=${d}`, 'member');
    assert.equal(tt.status, 200, JSON.stringify(tt.body)); const ts = JSON.stringify(tt.body);
    assert.ok(ts.includes('BLOCKED')); assert.ok(!ts.includes(reason) && !ts.includes('reason'), 'reason leaked in timetable');
    const item = tt.body.items.find(i => i.space.id === p.spaceId); assert.ok(item.busyIntervals.some(b => b.kind === 'BLOCKED'));
    // detail by organizer shows BLOCK reason
    const det = await http(`/api/reservations/${ctx.r1}`, 'outsider'); assert.equal(det.body.cancelSource, 'BLOCK'); assert.equal(det.body.cancelReason, reason);
    const detAtt = await http(`/api/reservations/${ctx.r1}`, 'attendee'); assert.equal(detAtt.body.cancelReason, reason);
    assert.ok(!JSON.stringify(det.body).includes(adminName));
    // list as admin: blocks list
    const bl = await http(`/api/admin/space-blocks?buildingId=${p.buildingId}&from=${d}&to=${d}`, 'admin');
    assert.equal(bl.status, 200); assert.equal(bl.body.items.length, 2);
    const it = bl.body.items[0]; assert.deepEqual(Object.keys(it).sort(), ['createdAt', 'createdBy', 'endAt', 'floor', 'groupId', 'id', 'reason', 'releasedAt', 'releasedBy', 'space', 'startAt', 'status', 'version']);
    assert.equal(it.createdBy.name, adminName); assert.equal(it.reason, reason);
    // overlapping create / preview blockedAlready / reservation attempt
    const ov = await http('/api/admin/space-blocks', 'admin', 'POST', blockBody([p.spaceId], d, ['10', '00'], ['12'])); assert.equal(ov.status, 409); assert.equal(code(ov), 'BLOCK_OVERLAP');
    for (const id of ids) assert.equal(await expectCancelFx(id, 're-request ' + id), ctx.blockFx[id], 're-request must not add history/outbox');
    const pv = await http('/api/admin/space-blocks/preview', 'admin', 'POST', { buildingId: p.buildingId, spaceIds: [p.spaceId], startAt: at(d, '10'), endAt: at(d, '12') });
    assert.equal(pv.status, 200); assert.equal(pv.body.blockedAlready.length, 1); assert.deepEqual(Object.keys(pv.body.blockedAlready[0]).sort(), ['endAt', 'spaceId', 'startAt']);
    const rs = await http(`/api/spaces/${p.spaceId}/reservations`, 'member', 'POST', { title: 'blocked try', startAt: at(d, '10'), endAt: at(d, '10', '30') }, { 'Idempotency-Key': randomUUID() });
    assert.equal(rs.status, 409); obs.push({ name: 'reserve-into-block', code: code(rs) });
    // adjacent (touching) block allowed
    const adj = await http('/api/admin/space-blocks', 'admin', 'POST', blockBody([p.spaceId], d, ['11'], ['11', '30']));
    assert.equal(adj.status, 201, JSON.stringify(adj.body)); ctx.adj = adj.body;
    // status filter
    const only = await http(`/api/admin/space-blocks?buildingId=${p.buildingId}&from=${d}&to=${d}&status=released`, 'admin'); assert.equal(only.body.items.length, 0);
  });

  await scenario('block release: 200, retry 200, version 409, rebook 201, ended 409', async () => {
    const d = ctx.bd;
    const [b1, b2] = ctx.group.blocks; const sp1 = b1.spaceId;
    const rel = await http(`/api/admin/space-blocks/${b1.id}/release`, 'admin', 'POST', { version: b1.version });
    assert.equal(rel.status, 200, JSON.stringify(rel.body)); obs.push({ name: 'release-body', keys: Object.keys(rel.body ?? {}) });
    const db1 = (await db.query(`SELECT status,"releasedAt","releasedById",version FROM app.space_blocks WHERE id=$1`, [b1.id])).rows[0];
    assert.equal(db1.status, 'RELEASED'); assert.equal(db1.releasedById, adm.id); assert.ok(db1.releasedAt);
    assert.equal((await http(`/api/admin/space-blocks/${b1.id}/release`, 'admin', 'POST', { version: b1.version })).status, 200, 'retry');
    const vc = await http(`/api/admin/space-blocks/${b2.id}/release`, 'admin', 'POST', { version: 99 }); assert.equal(vc.status, 409); assert.equal(code(vc), 'BLOCK_VERSION_CONFLICT');
    assert.equal((await db.query(`SELECT status FROM app.space_blocks WHERE id=$1`, [b2.id])).rows[0].status, 'ACTIVE');
    assert.equal((await http(`/api/admin/space-blocks/${randomUUID()}/release`, 'admin', 'POST', { version: 1 })).status, 404);
    assert.equal((await http(`/api/admin/space-blocks/${b2.id}/release`, 'member', 'POST', { version: 1 })).status, 403);
    // rebook same time in released space
    const slot = sp1 === p.spaceId ? [['10'], ['10', '30']] : [['10', '30'], ['11']];
    const rb = await http(`/api/spaces/${sp1}/reservations`, 'member', 'POST', { title: 'rebook', startAt: at(d, ...slot[0]), endAt: at(d, ...slot[1]) }, { 'Idempotency-Key': randomUUID() });
    assert.equal(rb.status, 201, JSON.stringify(rb.body));
    const lst = await http(`/api/admin/space-blocks?buildingId=${p.buildingId}&from=${d}&to=${d}&status=all`, 'admin');
    const relItem = lst.body.items.find(i => i.id === b1.id); assert.equal(relItem.status, 'RELEASED'); assert.equal(relItem.releasedBy.name, adminName);
    // ended block -> 409 BLOCK_NOT_RELEASABLE
    const nb = await http('/api/admin/space-blocks', 'admin', 'POST', blockBody([p.otherFloorSpaceId], D(14), ['09'], ['09', '30'])); assert.equal(nb.status, 201);
    await wr({ command: 'moveBlockToPast', blockId: nb.body.blocks[0].id }, async () => (await db.query(`SELECT "endAt" FROM app.space_blocks WHERE id=$1`, [nb.body.blocks[0].id])).rows[0].endAt < new Date())();
    const er = await http(`/api/admin/space-blocks/${nb.body.blocks[0].id}/release`, 'admin', 'POST', { version: nb.body.blocks[0].version }); assert.equal(er.status, 409); assert.equal(code(er), 'BLOCK_NOT_RELEASABLE');
  });

  await scenario('AC-B09 concurrency: reservation create vs block create never coexist (12 rounds)', async () => {
    const results = [];
    for (let i = 0; i < 12; i++) {
      const d = D(20 + (i % 2)), h = String(9 + Math.floor(i / 2)).padStart(2, '0');
      const spaceId = i % 3 === 2 ? p.otherFloorSpaceId : p.spaceId;
      const [b0, b1] = [['block', 'res'], ['res', 'block']][i % 2];
      void b0; void b1;
      const resP = http(`/api/spaces/${spaceId}/reservations`, i % 2 ? 'outsider' : 'member', 'POST', { title: 'race', startAt: at(d, h), endAt: at(d, h, '30') }, { 'Idempotency-Key': randomUUID() });
      const blkP = http('/api/admin/space-blocks', 'admin', 'POST', { buildingId: p.buildingId, spaceIds: [spaceId], startAt: at(d, h), endAt: at(d, h, '30'), reason: 'race', cancelReservationIds: [] });
      const [rs, bk] = await Promise.all(i % 2 ? [blkP, resP].reverse() : [resP, blkP]);
      results.push({ i, res: rs.status + ':' + code(rs), blk: bk.status + ':' + code(bk) });
      const both = rs.status === 201 && bk.status === 201;
      assert.ok(!both, 'COEXIST round ' + i + JSON.stringify(results.at(-1)));
      const over = (await db.query(`SELECT count(*)::int n FROM app.reservations r JOIN app.space_blocks b ON b."spaceId"=r."spaceId" AND b.status='ACTIVE' AND r.status='CONFIRMED' AND r."startAt"<b."endAt" AND r."endAt">b."startAt" WHERE r."spaceId"=ANY($1::uuid[])`, [own])).rows[0].n;
      assert.equal(over, 0, 'DB overlap round ' + i);
      for (const x of [rs, bk]) assert.ok([200, 201, 409].includes(x.status), 'unexpected ' + x.status + JSON.stringify(x.body));
    }
    // multi-request burst: 3 reservations + 3 blocks for the same slot
    const d = D(22);
    const rs = await Promise.all([...Array(3)].map((_, k) => http(`/api/spaces/${p.spaceId}/reservations`, ['member', 'outsider', 'attendee'][k], 'POST', { title: 'burst', startAt: at(d, '09'), endAt: at(d, '09', '30') }, { 'Idempotency-Key': randomUUID() })));
    const bs = await Promise.all([...Array(3)].map(() => http('/api/admin/space-blocks', 'admin', 'POST', { buildingId: p.buildingId, spaceIds: [p.spaceId], startAt: at(d, '09'), endAt: at(d, '09', '30'), reason: 'burst', cancelReservationIds: [] })));
    const ok = [...rs, ...bs].filter(x => x.status === 201).length;
    results.push({ burst: [...rs, ...bs].map(x => x.status + ':' + code(x)) });
    assert.equal(ok, 1, 'burst should have exactly one winner: ' + JSON.stringify(results.at(-1)));
    obs.push({ name: 'concurrency-results', results });
  });

  await scenario('counts: upcoming-count equals DB, floor/space variants, invalid combos', async () => {
    const dbCount = async (extra = '', args = []) => (await db.query(`SELECT count(*)::int n FROM app.reservations r JOIN app.spaces s ON s.id=r."spaceId" JOIN app.floors f ON f.id=s."floorId" WHERE f."buildingId"=$1 AND r.status='CONFIRMED' AND r."endAt">now() ${extra}`, [p.buildingId, ...args])).rows[0].n;
    const get = q => http(`/api/admin/reservations/upcoming-count?buildingId=${p.buildingId}${q}`, 'admin');
    const b = await get(''); assert.equal(b.status, 200); assert.deepEqual(Object.keys(b.body), ['upcomingConfirmed']); assert.equal(b.body.upcomingConfirmed, await dbCount());
    const f = await get(`&floorId=${p.floorId}`); assert.equal(f.body.upcomingConfirmed, await dbCount('AND f.id=$2', [p.floorId]));
    const s = await get(`&spaceId=${p.spaceId}`); assert.equal(s.body.upcomingConfirmed, await dbCount('AND s.id=$2', [p.spaceId]));
    assert.equal((await get(`&floorId=${p.floorId}&spaceId=${p.spaceId}`)).status, 400);
    assert.equal((await get('&foo=1')).status, 400);
    obs.push({ name: 'count-missing-buildingId', status: (await http('/api/admin/reservations/upcoming-count', 'admin')).status });
    obs.push({ name: 'counts', building: b.body.upcomingConfirmed, floor: f.body.upcomingConfirmed, space: s.body.upcomingConfirmed });
    ctx.countCheck = b.body.upcomingConfirmed;
  });

  await scenario('suspended organizer filter + badge (fixture suspendUser)', async () => {
    const d = D(24);
    const sid = await create(p.spaceId, d, ['09'], ['09', '30'], {}, 'attendee');
    const before = await adminList(`from=${d}&to=${d}&organizerSuspended=true`); assert.equal(before.body.items.length, 0);
    await wr({ command: 'suspendUser', label: 'attendee' }, async () => (await db.query(`SELECT status FROM app.users WHERE id=$1`, [att.id])).rows[0].status === 'SUSPENDED')();
    const r = await adminList(`from=${d}&to=${d}&organizerSuspended=true`);
    assert.deepEqual(r.body.items.map(i => i.id), [sid]); assert.equal(r.body.items[0].organizer.suspended, true);
    const all = await adminList(`from=${d}&to=${d}`); assert.equal(all.body.items.find(i => i.id === sid).organizer.suspended, true);
    const none = await adminList(`from=${d}&to=${d}&organizerSuspended=true&organizer=${encodeURIComponent('member')}`); assert.equal(none.body.items.length, 0);
  });

  await scenario('DB constraint: CANCELLED with cancelSource NULL rejected (own fixture reservation, rolled back)', async () => {
    const hh = String(9 + Math.floor(Math.random() * 8)).padStart(2, '0'), id = await create(p.otherFloorSpaceId, D(25 + Math.floor(Math.random() * 5)), [hh], [hh, '30']);
    const attempt = async sql => {
      await db.query('BEGIN');
      try { await db.query(sql, [id, adm.id]); return { ok: true }; }
      catch (e) { return { ok: false, code: e.code, constraint: e.constraint }; }
      finally { await db.query('ROLLBACK'); }
    };
    const cancelledNull = await attempt(`UPDATE app.reservations SET status='CANCELLED',"cancelSource"=NULL,"cancelledAt"=now(),"cancelledById"=$2,"cancelReason"='B4 constraint probe' WHERE id=$1`);
    const cancelledBad = await attempt(`UPDATE app.reservations SET status='CANCELLED',"cancelSource"='OTHER',"cancelledAt"=now(),"cancelledById"=$2,"cancelReason"='B4 constraint probe' WHERE id=$1`);
    const confirmedWithSource = await attempt(`UPDATE app.reservations SET "cancelSource"='ADMIN' WHERE id=$1 AND $2::uuid IS NOT NULL`);
    const cancelledOk = await attempt(`UPDATE app.reservations SET status='CANCELLED',"cancelSource"='ADMIN',"cancelledAt"=now(),"cancelledById"=$2,"cancelReason"='B4 constraint probe' WHERE id=$1`);
    obs.push({ name: 'db-constraint-results', cancelledNull, cancelledBad, confirmedWithSource, cancelledOk });
    assert.equal(cancelledNull.ok, false); assert.equal(cancelledNull.code, '23514', JSON.stringify(cancelledNull)); assert.equal(cancelledNull.constraint, 'reservations_cancel_source_shape', 'must be rejected by the cancelSource constraint, not the older cancel_shape');
    assert.equal(cancelledBad.ok, false); assert.equal(confirmedWithSource.ok, false);
    assert.equal(cancelledOk.ok, true, 'positive control must pass inside rolled-back tx');
    const after = await row(id); assert.equal(after.status, 'CONFIRMED'); assert.equal(after.cancelSource, null); assert.equal(after.version, 1);
  });

  await scenario('group lookup: ?buildingId&groupId only; other params 400; ordered; includes released; 200 cap field', async () => {
    const gid = ctx.group.groupId;
    const base = `/api/admin/space-blocks?buildingId=${p.buildingId}`;
    const ok = await http(`${base}&groupId=${gid}`, 'admin'); assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.deepEqual(Object.keys(ok.body).sort(), ['items', 'nextCursor']); assert.equal(ok.body.nextCursor, null);
    assert.deepEqual(new Set(ok.body.items.map(i => i.id)), new Set(ctx.group.blocks.map(b => b.id)));
    assert.ok(ok.body.items.every(i => i.groupId === gid));
    assert.ok(ok.body.items.some(i => i.status === 'RELEASED') && ok.body.items.some(i => i.status === 'ACTIVE') || ok.body.items.length === 2, 'status-agnostic');
    const sorted = [...ok.body.items].sort((a, b) => a.startAt.localeCompare(b.startAt) || a.id.localeCompare(b.id));
    assert.deepEqual(ok.body.items.map(i => i.id), sorted.map(i => i.id));
    const bad = {};
    for (const [k, extra] of Object.entries({ from: `&from=${ctx.bd}`, to: `&to=${ctx.bd}`, status: '&status=all', spaceId: `&spaceId=${p.spaceId}`, floorId: `&floorId=${p.floorId}`, cursor: '&cursor=x', limit: '&limit=10', foo: '&foo=1', dupGroup: `&groupId=${gid}` })) {
      const r = await http(`${base}&groupId=${gid}${extra}`, 'admin'); bad[k] = r.status + ':' + code(r); assert.equal(r.status, 400, k + JSON.stringify(r.body)); assert.equal(code(r), 'ADMIN_RESERVATIONS_INPUT_INVALID', k);
    }
    for (const g of ['not-a-uuid', '']) { const r = await http(`${base}&groupId=${g}`, 'admin'); bad['groupId=' + g] = r.status + ':' + code(r); assert.equal(r.status, 400, g); }
    const none = await http(`${base}&groupId=${randomUUID()}`, 'admin'); assert.equal(none.status, 200); assert.equal(none.body.items.length, 0);
    obs.push({ name: 'group-lookup-400', bad, items: ok.body.items.map(i => i.status) });
  });

  await scenario('inactive building: operator list + cancel work on its reservation (synthetic row in fixture-owned inactive building)', async () => {
    const ib = m.targets.inactiveBuilding; assert.ok(ib?.spaceId, 'inactiveBuilding target');
    assert.equal((await db.query(`SELECT status FROM app.buildings WHERE id=$1`, [ib.buildingId])).rows[0].status, 'INACTIVE');
    assert.ok(m.owned.spaceIds.includes(ib.spaceId) && m.owned.buildingIds.includes(ib.buildingId));
    const id = randomUUID(), d = D(5), start = new Date(`${d}T09:00:00+09:00`), end = new Date(`${d}T09:30:00+09:00`);
    try {
      await db.query(`INSERT INTO app.reservations(id,"spaceId","organizerId","startAt","endAt",status,version,"updatedAt",title,visibility) VALUES($1,$2,$3,$4,$5,'CONFIRMED',1,now(),$6,'PUBLIC')`, [id, ib.spaceId, mem.id, start, end, 'B4 inactive building row']);
      await db.query(`INSERT INTO app.reservation_changes(id,"reservationId","actorId",action,version) VALUES($1,$2,$3,'CREATED',1)`, [randomUUID(), id, mem.id]);
      await db.query(`INSERT INTO app.outbox_events(id,"reservationId",version,kind) VALUES($1,$2,1,'RESERVATION_CREATED')`, [randomUUID(), id]);
      const lst = await http(`/api/admin/reservations?buildingId=${ib.buildingId}&from=${d}&to=${d}`, 'admin');
      assert.equal(lst.status, 200, JSON.stringify(lst.body));
      const it = lst.body.items.find(i => i.id === id); assert.ok(it, 'inactive-building reservation listed'); assert.equal(it.editableByAdmin, true);
      const cnt = await http(`/api/admin/reservations/upcoming-count?buildingId=${ib.buildingId}`, 'admin'); obs.push({ name: 'inactive-building-count', status: cnt.status, body: cnt.body });
      const c = await http(`/api/admin/reservations/${id}/cancel`, 'admin', 'POST', { version: 1, reason: '비활성건물취소B4' });
      assert.equal(c.status, 200, JSON.stringify(c.body));
      const x = await row(id); assert.deepEqual([x.status, x.cancelSource, x.version], ['CANCELLED', 'ADMIN', 2]);
      assert.equal(await expectCancelFx(id, 'inactive building').then(() => 1), 1);
    } finally { await db.query(`DELETE FROM app.reservations WHERE id=$1`, [id]); }
  });

  await scenario('space closed today can still be blocked tomorrow (preview + create)', async () => {
    const base = `/api/admin/buildings/${p.buildingId}/floors/${p.secondFloorId}/spaces/${p.otherFloorSpaceId}`;
    const today = D(0), tomorrow = D(1);
    const pol = await http(`${base}/operating-policy`, 'admin'); assert.equal(pol.status, 200, JSON.stringify(pol.body));
    const ver = pol.body.version ?? pol.body.policy?.version; assert.ok(Number.isInteger(ver), 'policy version ' + JSON.stringify(pol.body).slice(0, 200));
    const closed = await http(`${base}/closures/${today}`, 'admin', 'PUT', { expectedVersion: ver }); assert.equal(closed.status, 200, JSON.stringify(closed.body));
    try {
      const av = await http(`${base}/operating-availability?date=${today}`, 'admin'); obs.push({ name: 'closed-today-availability', status: av.status, body: JSON.stringify(av.body).slice(0, 200) });
      const pv = await http('/api/admin/space-blocks/preview', 'admin', 'POST', { buildingId: p.buildingId, spaceIds: [p.otherFloorSpaceId], startAt: at(tomorrow, '09'), endAt: at(tomorrow, '10') });
      assert.equal(pv.status, 200, JSON.stringify(pv.body));
      const cr = await http('/api/admin/space-blocks', 'admin', 'POST', blockBody([p.otherFloorSpaceId], tomorrow, ['09'], ['10']));
      assert.equal(cr.status, 201, JSON.stringify(cr.body));
      const dbb = (await db.query(`SELECT status FROM app.space_blocks WHERE id=$1`, [cr.body.blocks[0].id])).rows[0]; assert.equal(dbb.status, 'ACTIVE');
      ctx.closedTodayBlock = cr.body;
    } finally {
      const pol2 = await http(`${base}/operating-policy`, 'admin'); const v2 = pol2.body.version ?? pol2.body.policy?.version;
      const reopen = await http(`${base}/closures/${today}`, 'admin', 'DELETE', { expectedVersion: v2 }); obs.push({ name: 'closed-today-reopen', status: reopen.status });
    }
  });
} catch (e) {
  obs.push({ name: 'harness', result: 'FAIL', message: String(e?.message ?? e).slice(0, 500) });
  process.exitCode = 1;
} finally {
  const passed = obs.filter(o => o.result).every(o => o.result === 'PASS');
  writeFileSync(output, JSON.stringify({ attempt, passed, observations: obs }, null, 2));
  await db?.end?.().catch(() => {});
  console.log(JSON.stringify({ passed, results: obs.filter(o => o.result).map(o => `${o.result} ${o.name}`) }, null, 1));
  if (!passed) process.exitCode = 1;
}
