import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { openF22Database } from '../../backend/scripts/f22-fixture-support.mjs';
const attempt = Number(process.argv[2]);
assert.ok([1, 2, 3].includes(attempt));
const output = new URL(`../reports/F27/api-${attempt}.json`, import.meta.url);
assert.ok(!existsSync(output));
const m = JSON.parse(readFileSync(process.argv[3], 'utf8'));
assert.ok(m.ready && m.syntheticOnly && m.cleanupOwnedOnly);
const p = m.targets.primary, fault = m.targets.secondary;
assert.ok(m.owned.spaceIds.includes(p.spaceId) && m.owned.spaceIds.includes(fault.spaceId));
const observations = [], inserted = [], pending = [];
let baselineCapacity, attendeeId;
let db, blocker, transaction = false, stage = 'database-gate', passed = false, cleanup = false;
const date = new Date(Date.now() + 2 * 86400000 + 32400000).toISOString().slice(0, 10);

async function scenario(name, fn) {
  stage = name;
  await fn();
  observations.push({
    name, result: 'PASS'
  });
}

async function http(path, role = 'member', method = 'POST', body, headers = {}) {
  const r = await fetch(m.baseUrl + path, {
    method, signal: AbortSignal.timeout(15000), headers: {
      Origin: m.origin, ...(m.roles[role] ? {
        Cookie: m.roles[role].cookie, 'X-CSRF-Token': m.roles[role].csrf
      } : {}),
      ...(body !== undefined ? {
        'Content-Type': 'application/json'
      } : {}), ...headers,
    }, ...(body !== undefined ? {
      body: JSON.stringify(body)
    } : {}),
  });
  return {
    status: r.status, cache: r.headers.get('cache-control'), body: await r.json()
  };
}
const search = (query, extra = {}, role = 'member', headers = {}, suffix = '') => http('/api/reservation-participants/search' + suffix, role, 'POST', {
  query, ...extra
}, headers);
const body = (hour, ids, extra = {}) => ({
  title: 'F27 synthetic reservation', startAt: `${date}T${hour}:00:00+09:00`, endAt: `${date}T${hour}:30:00+09:00`, ...(ids === undefined ? {} : {
    memberParticipantIds: ids
  }), ...extra
});

async function create(data, key = randomUUID(), space = p.spaceId, role = 'member') {
  const r = await http(`/api/spaces/${space}/reservations`, role, 'POST', data, {
    'Idempotency-Key': key
  });
  if (r.status === 201)
    inserted.push(r.body.reservationId);
  return r;
}

async function footprint(space) {
  return (await db.query(`SELECT
(SELECT count(*)::int FROM app.reservations WHERE "spaceId"=$1) AS reservations,
(SELECT count(*)::int FROM app.space_occupancies WHERE "spaceId"=$1) AS occupancies,
(SELECT count(*)::int FROM app.reservation_participants t JOIN app.reservations r ON r.id=t."reservationId" WHERE r."spaceId"=$1) AS participants,
(SELECT count(*)::int FROM app.reservation_changes t JOIN app.reservations r ON r.id=t."reservationId" WHERE r."spaceId"=$1) AS changes,
(SELECT count(*)::int FROM app.outbox_events t JOIN app.reservations r ON r.id=t."reservationId" WHERE r."spaceId"=$1) AS outbox,
(SELECT count(*)::int FROM app.reservation_requests WHERE "sessionId"=ANY($2::uuid[])) AS requests`, [space, m.owned.sessionIds])).rows[0];
}

async function waitBlocked() {
  const pid = (await blocker.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  for (let i = 0; i < 80; i++) {
    if ((await db.query('SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE $1::int=ANY(pg_blocking_pids(pid))) AS blocked', [pid])).rows[0].blocked)
      return;
    await delay(10);
  }
  throw new Error('ACTUAL_LOCK_WAIT_NOT_OBSERVED');
}

try {
  db = await openF22Database();
  blocker = await openF22Database();
  const users = (await db.query('SELECT id,name,department,status FROM app.users WHERE id=ANY($1::uuid[])', [m.owned.userIds])).rows;
  assert.ok(users.every(u => u.name.startsWith(m.namespace)));
  const user = label => {
    const found = users.find(u => u.name === `${m.namespace} ${label}`);
    assert.ok(found);
    return found.id;
  };
  const actor = user('member'), attendee = user('attendee'), outsider = user('outsider');
  // This participant has no session, so ACTIVE restoration does not invalidate an account used later.
  const statusMember = user('search-00');
  attendeeId = statusMember;
  const active = users.filter(u => u.status === 'ACTIVE' && u.id !== actor);
  baselineCapacity = (await db.query('SELECT capacity FROM app.spaces WHERE id=$1', [p.spaceId])).rows[0].capacity;
  await scenario('search-namespace-pagination-minimal-dto-status-and-literal-wildcards', async () => {
    let offset = 0, rows = [];
    do {
      const r = await search(m.namespace, {
        offset
      });
      assert.equal(r.status, 200);
      assert.equal(r.cache, 'no-store');
      assert.deepEqual(Object.keys(r.body).sort(), ['items', 'nextOffset']);
      assert.ok(r.body.items.length <= 20);
      assert.ok(r.body.items.every(u => Object.keys(u).sort().join() === 'department,id,name' && active.some(v => v.id === u.id)));
      rows.push(...r.body.items);
      offset = r.body.nextOffset;
    } while (offset !== null);
    assert.equal(new Set(rows.map(u => u.id)).size, active.length);
    const expected = (await db.query('SELECT id FROM app.users WHERE id=ANY($1::uuid[]) AND status=\'ACTIVE\' AND id<>$2 ORDER BY name,department NULLS LAST,id', [m.owned.userIds, actor])).rows.map(u => u.id);
    assert.deepEqual(rows.map(u => u.id), expected);
    for (const suffix of [' department %_', ' department %_\\', ' %MISSING']) {
      const r = await search(m.namespace + suffix);
      assert.equal(r.status, 200);
      assert.ok(r.body.items.every(u => u.department.includes(m.namespace + suffix)));
      if (suffix.includes('MISSING'))
        assert.equal(r.body.items.length, 0);
      else
        assert.ok(r.body.items.length > 0);
    }
  });
  await scenario('search-validation-auth-origin-csrf', async () => {
    for (const [query, extra, suffix] of [['', {}, ''], ['x'.repeat(101), {}, ''], [m.namespace, {
          offset: -1
        }, ''], [m.namespace, {
          offset: 1.5
        }, ''], [m.namespace, {
          offset: 1001
        }, ''], [m.namespace, {
          unexpected: true
        }, ''], [m.namespace, {}, '?query=blocked']]) {
      const r = await search(query, extra, 'member', {}, suffix);
      assert.equal(r.status, 400);
    }
    for (const role of ['anonymous', 'pending', 'suspended', 'expired', 'recovery'])
      assert.ok([401, 403].includes((await search(m.namespace, {}, role)).status));
    assert.equal((await search(m.namespace, {}, 'member', {
      Origin: 'https://invalid.example'
    })).status, 403);
    assert.equal((await search(m.namespace, {}, 'member', {
      'X-CSRF-Token': 'invalid'
    })).status, 403);
  });
  await scenario('create-invalid-status-capacity-no-partial-writes', async () => {
    const before = await footprint(p.spaceId);
    for (const ids of [[actor], [attendee, attendee], ['invalid'], 'invalid', Array.from({
        length: 1000
      }, () => randomUUID())]) {
      const r = await create(body('08', ids));
      assert.equal(r.status, 400);
      assert.equal(r.body.error.code, 'RESERVATION_PARTICIPANTS_INVALID');
    }
    for (const ids of [[randomUUID()], [user('pending')], [user('suspended')]]) {
      const r = await create(body('08', ids));
      assert.equal(r.status, 409);
      assert.equal(r.body.error.code, 'RESERVATION_PARTICIPANTS_UNAVAILABLE');
      for (const id of ids)
        assert.ok(!JSON.stringify(r.body).includes(id));
    }
    await db.query('UPDATE app.spaces SET capacity=1 WHERE id=$1', [p.spaceId]);
    try {
      const r = await create(body('08', [attendee]));
      assert.equal(r.status, 400);
      assert.equal(r.body.error.code, 'RESERVATION_CAPACITY_EXCEEDED');
    }
    finally {
      await db.query('UPDATE app.spaces SET capacity=$2 WHERE id=$1', [p.spaceId, baselineCapacity]);
    }
    assert.deepEqual(await footprint(p.spaceId), before);
  });
  await scenario('atomic-participant-fault-rollback-and-retry-same-key', async () => {
    const before = await footprint(fault.spaceId), key = randomUUID(), input = body('09', [attendee]);
    const failed = await create(input, key, fault.spaceId);
    assert.equal(failed.status, 503);
    assert.deepEqual(await footprint(fault.spaceId), before);
    const success = await create(input, key, fault.spaceId);
    assert.equal(success.status, 201);
    assert.equal((await create(input, key, fault.spaceId)).status, 200);
  });
  await scenario('normalized-set-idempotency-legacy-empty-and-F26-access', async () => {
    const key = randomUUID(), input = body('10', [attendee, statusMember], {
      publicSummary: true
    });
    const r = await create(input, key);
    assert.equal(r.status, 201);
    const replay = await create({
      ...input, memberParticipantIds: [statusMember.toUpperCase(), attendee]
    }, key);
    assert.equal(replay.status, 200);
    assert.equal(replay.body.reservationId, r.body.reservationId);
    assert.equal((await create({
      ...input, memberParticipantIds: [attendee]
    }, key)).body.error.code, 'IDEMPOTENCY_MISMATCH');
    const stored = (await db.query('SELECT "memberId" FROM app.reservation_participants WHERE "reservationId"=$1', [r.body.reservationId])).rows.map(u => u.memberId).sort();
    assert.deepEqual(stored, [actor, attendee, statusMember].sort());
    for (const role of ['member', 'attendee'])
      assert.equal((await http(`/api/reservations/${r.body.reservationId}`, role, 'GET')).body.access, 'FULL');
    const summary = await http(`/api/reservations/${r.body.reservationId}`, 'admin', 'GET');
    assert.equal(summary.body.access, 'SUMMARY');
    assert.ok(!('participants' in summary.body));
    const privateR = await create(body('11', [attendee]));
    assert.equal(privateR.status, 201);
    assert.equal((await http(`/api/reservations/${privateR.body.reservationId}`, 'outsider', 'GET')).status, 404);
    const consult = await create(body('12', [attendee], {
      publicSummary: true
    }), randomUUID(), p.secondSpaceId);
    assert.equal(consult.status, 201);
    assert.equal((await http(`/api/reservations/${consult.body.reservationId}`, 'attendee', 'GET')).body.access, 'FULL');
    assert.equal((await http(`/api/reservations/${consult.body.reservationId}`, 'admin', 'GET')).status, 404);
    const legacyKey = randomUUID(), legacy = body('13');
    assert.equal((await create(legacy, legacyKey)).status, 201);
    assert.equal((await create({
      ...legacy, memberParticipantIds: []
    }, legacyKey)).status, 200);
    await db.query("UPDATE app.users SET status='SUSPENDED' WHERE id=$1", [statusMember]);
    try {
      assert.equal((await create(input, key)).status, 200);
      assert.equal((await create(body('14', [statusMember]))).status, 409);
    }
    finally {
      await db.query("UPDATE app.users SET status='ACTIVE' WHERE id=$1", [statusMember]);
    }
  });
  await scenario('mutual-participant-creates-and-space-competition', async () => {
    const mutual = await Promise.all([create(body('15', [attendee])), create(body('16', [actor]), randomUUID(), p.secondSpaceId, 'attendee')]);
    assert.deepEqual(mutual.map(r => r.status), [201, 201]);
    const competition = await Promise.all([create(body('17', [attendee])), create(body('17', [attendee]), randomUUID(), p.spaceId, 'outsider')]);
    assert.deepEqual(competition.map(r => r.status).sort(), [201, 409]);
  });
  await scenario('participant-status-and-capacity-change-during-observed-lock-wait', async () => {
    for (const mode of ['status', 'capacity']) {
      const before = await footprint(p.spaceId);
      await blocker.query('BEGIN');
      transaction = true;
      if (mode === 'status') {
        await blocker.query('SELECT pg_advisory_xact_lock(193674,9)');
        await blocker.query("UPDATE app.users SET status='SUSPENDED' WHERE id=$1", [statusMember]);
      }
      else
        await blocker.query('UPDATE app.spaces SET capacity=1 WHERE id=$1', [p.spaceId]);
      const request = create(body('18', [statusMember]));
      pending.push(request);
      await waitBlocked();
      await blocker.query('COMMIT');
      transaction = false;
      const r = await request;
      assert.equal(r.status, mode === 'status' ? 409 : 400);
      if (mode === 'status')
        await db.query("UPDATE app.users SET status='ACTIVE' WHERE id=$1", [statusMember]);
      else
        await db.query('UPDATE app.spaces SET capacity=$2 WHERE id=$1', [p.spaceId, baselineCapacity]);
      assert.deepEqual(await footprint(p.spaceId), before);
    }
  });
  await scenario('dedicated-real-search-rate-429-LAST', async () => {
    let limited = false;
    for (let n = 0; n < 61; n++) {
      const r = await search(m.namespace);
      if (r.status === 429) {
        assert.equal(r.cache, 'no-store');
        limited = true;
        break;
      }
      assert.equal(r.status, 200);
    }
    assert.ok(limited);
    // The attendee has a distinct valid user bucket; shared fixture IP must still reject.
    const otherUser = await search(m.namespace, {}, 'attendee');
    assert.equal(otherUser.status, 429);
    assert.equal(otherUser.cache, 'no-store');
  });
  passed = true;
}
catch (error) {
  console.error('F27_API_FAILED', stage, error.code ?? error.name, String(error.message).slice(0, 180));
}
finally {
  if (transaction)
    await blocker.query('ROLLBACK').catch(() => {
    });
  await Promise.allSettled(pending);
  if (db) {
    try {
      if (attendeeId)
        await db.query("UPDATE app.users SET status='ACTIVE' WHERE id=$1", [attendeeId]);
      if (baselineCapacity !== undefined)
        await db.query('UPDATE app.spaces SET capacity=$2 WHERE id=$1', [p.spaceId, baselineCapacity]);
      // Every deleted reservation is returned by this run's real creation API in fixture-owned spaces.
      if (inserted.length)
        await db.query('DELETE FROM app.reservations WHERE id=ANY($1::uuid[]) AND "spaceId"=ANY($2::uuid[])', [inserted, m.owned.spaceIds]);
      cleanup = true;
    }
    catch {
      console.error('F27_OWNED_CLEANUP_FAILED');
    }
    await db.end();
  }
  if (blocker)
    await blocker.end();
  writeFileSync(output, JSON.stringify({
    attempt, passed, stage, cleanup, syntheticOnly: true, autoRetries: 0, observations
  }, null, 2));
}
assert.ok(passed && cleanup, 'F27_API_NOT_PASSED');
