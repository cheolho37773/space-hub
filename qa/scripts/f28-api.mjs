import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { openF22Database } from '../../backend/scripts/f22-fixture-support.mjs';

const attempt = Number(process.argv[2]);
assert.ok([1, 2, 3].includes(attempt));
const output = new URL(`../reports/B1/api-${attempt}${process.argv[4] ?? ''}.json`, import.meta.url);
assert.ok(!existsSync(output));
const m = JSON.parse(readFileSync(process.argv[3], 'utf8'));
assert.ok(m.ready && m.syntheticOnly && m.cleanupOwnedOnly);
const p = m.targets.primary;
const date = new Date(Date.now() + 2 * 86400000 + 32400000).toISOString().slice(0, 10);
const observations = [], inserted = [];
let db, stage = 'init', passed = false, slot = 0;

async function http(path, role = 'member', method = 'POST', body, headers = {}) {
  const r = await fetch(m.baseUrl + path, {
    method, signal: AbortSignal.timeout(15000),
    headers: {
      Origin: m.origin,
      ...(m.roles[role] ? { Cookie: m.roles[role].cookie, 'X-CSRF-Token': m.roles[role].csrf } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });
  return { status: r.status, body: await r.json().catch(() => null) };
}

function nextBody(extra) {
  const i = slot++;
  const hh = String(10 + Math.floor(i / 2)).padStart(2, '0');
  const s = i % 2 ? '30' : '00', e = i % 2 ? `${String(11 + Math.floor(i / 2)).padStart(2, '0')}:00` : `${hh}:30`;
  return { title: 'B1 synthetic', startAt: `${date}T${hh}:${s}:00+09:00`, endAt: `${date}T${e}:00+09:00`, ...extra };
}

async function create(extra, { key = randomUUID(), role = 'member', body } = {}) {
  const data = body ?? nextBody(extra);
  const r = await http(`/api/spaces/${p.spaceId}/reservations`, role, 'POST', data, { 'Idempotency-Key': key });
  if (r.status === 201) inserted.push(r.body.reservationId);
  return { ...r, key, data };
}

const userCount = async () => (await db.query('SELECT count(*)::int n FROM app.users')).rows[0].n;
const guestRows = async id => (await db.query(`SELECT kind,"memberId","displayName",affiliation FROM app.reservation_participants WHERE "reservationId"=$1 AND kind='GUEST' ORDER BY id`, [id])).rows;
const footprint = async () => (await db.query(`SELECT (SELECT count(*)::int FROM app.reservations WHERE "spaceId"=$1) r,(SELECT count(*)::int FROM app.reservation_participants t JOIN app.reservations r ON r.id=t."reservationId" WHERE r."spaceId"=$1) p`, [p.spaceId])).rows[0];

async function scenario(name, fn) {
  stage = name;
  await fn();
  observations.push({ name, result: 'PASS' });
}

try {
  db = await openF22Database();
  const usersBefore = await userCount();
  let nameOnly, withAff, dup;

  await scenario('201 name only / affiliation / duplicate names stored as separate rows, no member link', async () => {
    nameOnly = await create({ guestParticipants: [{ name: '  홍길동  ' }] });
    assert.equal(nameOnly.status, 201);
    let g = await guestRows(nameOnly.body.reservationId);
    assert.deepEqual(g, [{ kind: 'GUEST', memberId: null, displayName: '홍길동', affiliation: null }]);
    withAff = await create({ guestParticipants: [{ name: '김외부', affiliation: ' 협력사 ' }, { name: 'x', affiliation: '  ' }] });
    assert.equal(withAff.status, 201);
    g = await guestRows(withAff.body.reservationId);
    // row order is by random uuid id (contract), so compare as a set
    assert.deepEqual(g.map(x => [x.displayName, x.affiliation]).sort(), [['x', null], ['김외부', '협력사']].sort());
    dup = await create({ guestParticipants: [{ name: '동명', affiliation: 'A' }, { name: '동명', affiliation: 'A' }] });
    assert.equal(dup.status, 201);
    assert.equal((await guestRows(dup.body.reservationId)).length, 2);
    const ob = (await db.query(`SELECT count(*)::int n FROM app.outbox_events WHERE "reservationId"=$1`, [dup.body.reservationId])).rows[0].n;
    assert.ok(ob <= 1);
  });

  await scenario('400 RESERVATION_PARTICIPANTS_INVALID: 51 entries, 51 chars, control chars, email key, empty name, unknown key, bad types; zero partial writes', async () => {
    const before = await footprint();
    const bad = [
      Array.from({ length: 51 }, (_, i) => ({ name: `n${i}` })),
      [{ name: 'a'.repeat(51) }],
      [{ name: 'ok', affiliation: 'b'.repeat(51) }],
      [{ name: 'a\u0000b' }], [{ name: 'a\u0085b' }], [{ name: 'a\u007fb' }], [{ name: 'ok', affiliation: 'x\u001fy' }],
      [{ name: 'ok', email: 'a@b.co' }], [{ name: 'ok', foo: 1 }],
      [{ name: '   ' }], [{ name: '' }], [{}], ['str'], [null], [{ name: 5 }]
    ];
    for (const list of bad) {
      const r = await create({ guestParticipants: list });
      assert.equal(r.status, 400, JSON.stringify(list).slice(0, 60));
      assert.equal(r.body.code ?? r.body.error?.code ?? r.body.errorCode, 'RESERVATION_PARTICIPANTS_INVALID', JSON.stringify(r.body));
      assert.ok(!JSON.stringify(r.body).includes('a@b.co'));
    }
    const nonArray = await create({ guestParticipants: 'x' });
    assert.equal(nonArray.status, 400);
    assert.deepEqual(await footprint(), before);
  });

  await scenario('boundary accepted: 50 chars name/affiliation (code points), 4 guests rejected over capacity', async () => {
    const emoji = '😀'.repeat(50);
    const ok = await create({ guestParticipants: [{ name: emoji, affiliation: 'c'.repeat(50) }] });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    const cap = (await db.query('SELECT capacity c FROM app.spaces WHERE id=$1', [p.spaceId])).rows[0].c;
    const before = await footprint();
    const over = await create({ guestParticipants: Array.from({ length: cap }, (_, i) => ({ name: `g${i}` })) });
    assert.equal(over.status, 400);
    assert.equal(over.body.code ?? over.body.error?.code ?? over.body.errorCode, 'RESERVATION_CAPACITY_EXCEEDED', JSON.stringify(over.body));
    assert.deepEqual(await footprint(), before);
    const fit = await create({ guestParticipants: Array.from({ length: cap - 1 }, (_, i) => ({ name: `g${i}` })) });
    assert.equal(fit.status, 201);
  });

  await scenario('idempotency: replay 200 same id, order-only difference same, different list 409, no new rows', async () => {
    const a = await create({ guestParticipants: [{ name: '가', affiliation: 'X' }, { name: '나' }] });
    assert.equal(a.status, 201);
    const before = await footprint();
    const replay = await create(undefined, { key: a.key, body: a.data });
    assert.equal(replay.status, 200);
    assert.equal(replay.body.reservationId, a.body.reservationId);
    const reordered = await create(undefined, { key: a.key, body: { ...a.data, guestParticipants: [...a.data.guestParticipants].reverse() } });
    assert.equal(reordered.status, 200);
    assert.equal(reordered.body.reservationId, a.body.reservationId);
    const diff = await create(undefined, { key: a.key, body: { ...a.data, guestParticipants: [{ name: '가', affiliation: 'X' }, { name: '다' }] } });
    assert.equal(diff.status, 409);
    assert.equal(diff.body.code ?? diff.body.error?.code ?? diff.body.errorCode, 'IDEMPOTENCY_MISMATCH', JSON.stringify(diff.body));
    const none = await create(undefined, { key: a.key, body: { ...a.data, guestParticipants: undefined } });
    assert.equal(none.status, 409);
    assert.deepEqual(await footprint(), before);
    // empty array == omitted fingerprint
    const e = await create({ guestParticipants: [] });
    assert.equal(e.status, 201);
    const e2 = await create(undefined, { key: e.key, body: { ...e.data, guestParticipants: undefined } });
    assert.equal(e2.status, 200);
    assert.equal(e2.body.reservationId, e.body.reservationId);
  });

  await scenario('no User rows / member links created by guests', async () => {
    assert.equal(await userCount(), usersBefore);
    const n = (await db.query(`SELECT count(*)::int n FROM app.reservation_participants WHERE kind='GUEST' AND "memberId" IS NOT NULL`)).rows[0].n;
    assert.equal(n, 0);
  });

  await scenario('detail: FULL for reserver has kind/affiliation ordered MEMBER then GUEST; SUMMARY outsider has no participants key; mixed member+guest; guest grants no access', async () => {
    const attId = (await db.query(`SELECT id FROM app.users WHERE id=ANY($1::uuid[]) AND name=$2`, [m.owned.userIds, `${m.namespace} attendee`])).rows[0].id;
    const mixed = await create({ memberParticipantIds: [attId], guestParticipants: [{ name: '게스트1', affiliation: '외부' }, { name: '게스트2' }] });
    assert.equal(mixed.status, 201, JSON.stringify(mixed.body));
    const full = await http(`/api/reservations/${mixed.body.reservationId}`, 'member', 'GET');
    assert.equal(full.status, 200);
    const parts = full.body.participants;
    assert.ok(Array.isArray(parts));
    const kinds = parts.map(x => x.kind);
    assert.deepEqual(kinds, [...kinds].sort((x, y) => (x === 'MEMBER' ? 0 : 1) - (y === 'MEMBER' ? 0 : 1)));
    const byName = (a, b) => a.name.localeCompare(b.name);
    assert.deepEqual(parts.filter(x => x.kind === 'GUEST').sort(byName), [{ kind: 'GUEST', name: '게스트1', affiliation: '외부' }, { kind: 'GUEST', name: '게스트2', affiliation: null }]);
    assert.ok(parts.filter(x => x.kind === 'MEMBER').every(x => Object.keys(x).sort().join() === 'kind,name'));
    const attView = await http(`/api/reservations/${mixed.body.reservationId}`, 'attendee', 'GET');
    assert.equal(attView.status, 200);
    assert.ok(attView.body.participants.some(x => x.kind === 'GUEST'));
    const out = await http(`/api/reservations/${mixed.body.reservationId}`, 'outsider', 'GET');
    assert.ok(out.status === 200 || out.status === 404, String(out.status));
    assert.ok(!('participants' in (out.body ?? {})));
    assert.ok(!JSON.stringify(out.body).includes('게스트1'));
    // guest-only reservation: outsider must not become related
    const outG = await http(`/api/reservations/${nameOnly.body.reservationId}`, 'outsider', 'GET');
    assert.ok(!('participants' in (outG.body ?? {})));
    assert.ok(!JSON.stringify(outG.body).includes('홍길동'));
    observations.push({ name: 'detail-statuses', outsiderStatus: out.status });
  });

  await scenario('auth: no session 401, missing CSRF rejected, bad Origin rejected; no rows written', async () => {
    const before = await footprint();
    const path = `/api/spaces/${p.spaceId}/reservations`;
    const b = nextBody({ guestParticipants: [{ name: 'noauth' }] });
    const h = { 'Idempotency-Key': randomUUID() };
    const anon = await fetch(m.baseUrl + path, { method: 'POST', headers: { Origin: m.origin, 'Content-Type': 'application/json', ...h }, body: JSON.stringify(b) });
    assert.ok([401, 403].includes(anon.status), `anon ${anon.status}`);
    const noCsrf = await fetch(m.baseUrl + path, { method: 'POST', headers: { Origin: m.origin, Cookie: m.roles.member.cookie, 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() }, body: JSON.stringify(b) });
    assert.equal(noCsrf.status, 403);
    const badOrigin = await fetch(m.baseUrl + path, { method: 'POST', headers: { Origin: 'http://evil.example', Cookie: m.roles.member.cookie, 'X-CSRF-Token': m.roles.member.csrf, 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() }, body: JSON.stringify(b) });
    assert.equal(badOrigin.status, 403);
    observations.push({ name: 'auth-statuses', anon: anon.status, noCsrf: noCsrf.status, badOrigin: badOrigin.status });
    assert.deepEqual(await footprint(), before);
  });

  await scenario('DB CHECK rejects invalid shapes (rolled back)', async () => {
    const rid = inserted[0];
    const memberId = m.owned.userIds[0];
    const bads = [
      `INSERT INTO app.reservation_participants(id,"reservationId",kind,"memberId","displayName") VALUES (gen_random_uuid(),$1,'GUEST',NULL,NULL)`,
      `INSERT INTO app.reservation_participants(id,"reservationId",kind,"memberId","displayName") VALUES (gen_random_uuid(),$1,'GUEST',$2,'x')`,
      `INSERT INTO app.reservation_participants(id,"reservationId",kind,"memberId") VALUES (gen_random_uuid(),$1,'MEMBER',NULL)`,
      `INSERT INTO app.reservation_participants(id,"reservationId",kind,"memberId","displayName") VALUES (gen_random_uuid(),$1,'MEMBER',$2,'x')`,
      `INSERT INTO app.reservation_participants(id,"reservationId",kind,"memberId",affiliation) VALUES (gen_random_uuid(),$1,'MEMBER',$2,'x')`
    ];
    const before = (await db.query('SELECT count(*)::int n FROM app.reservation_participants')).rows[0].n;
    await db.query('BEGIN');
    try {
      for (const sql of bads) {
        await db.query('SAVEPOINT s');
        const args = sql.includes('$2') ? [rid, memberId] : [rid];
        await assert.rejects(db.query(sql, args), e => e.code === '23514' && /kind_shape/.test(e.constraint ?? e.message), sql);
        await db.query('ROLLBACK TO SAVEPOINT s');
      }
    } finally {
      await db.query('ROLLBACK');
    }
    const after = (await db.query('SELECT count(*)::int n FROM app.reservation_participants')).rows[0].n;
    assert.equal(after, before);
  });

  assert.equal(await userCount(), usersBefore);
  passed = true;
} catch (error) {
  observations.push({ name: stage, result: 'FAIL', message: String(error?.message ?? error).slice(0, 600) });
  process.exitCode = 1;
} finally {
  mkdirSync(new URL('../reports/B1/', import.meta.url), { recursive: true });
  writeFileSync(output, JSON.stringify({ attempt, passed, ranAt: new Date().toISOString(), createdReservationIds: inserted, observations }, null, 2));
  await db?.end().catch(() => { });
}
console.log(JSON.stringify({ passed, observations }, null, 1));
