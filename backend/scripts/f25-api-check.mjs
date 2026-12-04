import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createReservationFixture } from './f25-qa-fixture.mjs';
import { openF22Database } from './f22-fixture-support.mjs';

const fixture = await createReservationFixture();
const manifest = JSON.parse(readFileSync(fixture.manifestPath, 'utf8'));
const client = await openF22Database();
let assertions = 0;
const { roles, targets, owned } = manifest;
const primary = targets.primary;
const date = new Date(Date.now() + 86400000 + 9 * 3600000).toISOString().slice(0, 10);
const body = (start = '10:00', end = '10:30', title = 'F25 synthetic reservation') => ({
  title, startAt: date + 'T' + start + ':00+09:00', endAt: date + 'T' + end + ':00+09:00'
});
async function request(role, spaceId, value, key = randomUUID(), headers = {}) {
  const response = await fetch(fixture.baseUrl + '/api/spaces/' + spaceId + '/reservations', {
    method: 'POST', signal: AbortSignal.timeout(15000), headers: {
      Origin: manifest.origin, Cookie: roles[role].cookie, 'X-CSRF-Token': roles[role].csrf,
      'Idempotency-Key': key, 'Content-Type': 'application/json', Connection: 'close', ...headers
    }, body: JSON.stringify(value)
  });
  const data = await response.json();
  assert.match(response.headers.get('cache-control') ?? '', /no-store/);
  return { status: response.status, data };
}
function expect(result, status, code) {
  assert.equal(result.status, status, code ?? 'HTTP status');
  if (code) assert.equal(result.data.error?.code, code);
  assertions++;
}
async function rows(id) {
  return (await client.query(`SELECT
    (SELECT count(*)::int FROM app.reservations WHERE id=$1) AS reservations,
    (SELECT count(*)::int FROM app.reservation_participants WHERE "reservationId"=$1) AS participants,
    (SELECT count(*)::int FROM app.space_occupancies WHERE "reservationId"=$1) AS occupancies,
    (SELECT count(*)::int FROM app.reservation_changes WHERE "reservationId"=$1) AS changes,
    (SELECT count(*)::int FROM app.outbox_events WHERE "reservationId"=$1) AS outbox`, [id])).rows[0];
}
try {
  // Own fixture buildings use the default full-week policy; never alter real resources.
  const key = randomUUID();
  const created = await request('member', primary.spaceId, body(), key);
  expect(created, 201);
  const id = created.data.reservationId;
  assert.deepEqual(await rows(id), { reservations: 1, participants: 1, occupancies: 1, changes: 1, outbox: 1 });
  const participant = (await client.query(`SELECT p."memberId"=r."organizerId" AS self,r.visibility FROM app.reservation_participants p JOIN app.reservations r ON r.id=p."reservationId" WHERE r.id=$1`, [id])).rows[0];
  assert.deepEqual(participant, { self: true, visibility: 'PRIVATE' });
  expect(await request('member', primary.spaceId, body(), key), 200);
  expect(await request('member', primary.spaceId, body('10:30', '11:00'), key), 409, 'IDEMPOTENCY_MISMATCH');
  expect(await request('member', primary.spaceId, body()), 409, 'SPACE_TIME_CONFLICT');
  expect(await request('member', primary.spaceId, body('10:30', '11:00')), 201);
  const warning = await request('member', primary.secondSpaceId, body());
  expect(warning, 201);
  assert.deepEqual(warning.data.warnings, ['ORGANIZER_TIME_OVERLAP']);
  for (const role of ['pending', 'recovery']) expect(await request(role, primary.spaceId, body('11:00', '11:30')), 403);
  expect(await request('suspended', primary.spaceId, body('11:00', '11:30')), 401, 'SESSION_INVALID');
  expect(await request('expired', primary.spaceId, body('11:00', '11:30')), 401);
  expect(await request('member', targets.inactiveSpace.spaceId, body()), 404, 'SPACE_NOT_FOUND');
  expect(await request('member', primary.spaceId, { ...body(), organizerId: randomUUID() }), 400, 'RESERVATION_INPUT_INVALID');
  expect(await request('member', primary.spaceId, { ...body(), title: '' }), 400, 'RESERVATION_TITLE_INVALID');
  expect(await request('member', primary.spaceId, body('11:15', '11:45')), 400, 'RESERVATION_TIME_ALIGNMENT');
  expect(await request('member', primary.spaceId, body(), 'invalid'), 400, 'IDEMPOTENCY_KEY_INVALID');
  expect(await request('member', primary.spaceId, body(), randomUUID(), { 'X-CSRF-Token': 'invalid' }), 403, 'CSRF_INVALID');
  expect(await request('member', primary.spaceId, body(), randomUUID(), { Origin: 'https://invalid.example' }), 403, 'ORIGIN_FORBIDDEN');
  const concurrent = await Promise.all([
    request('member', primary.spaceId, body('12:00', '12:30')),
    request('admin', primary.spaceId, body('12:00', '12:30'))
  ]);
  assert.deepEqual(concurrent.map(row => row.status).sort(), [201, 409]);
  const sameKey = randomUUID();
  const duplicate = await Promise.all([
    request('member', primary.spaceId, body('13:00', '13:30'), sameKey),
    request('member', primary.spaceId, body('13:00', '13:30'), sameKey)
  ]);
  assert.deepEqual(duplicate.map(row => row.status).sort(), [200, 201]);
  assert.equal(duplicate[0].data.reservationId, duplicate[1].data.reservationId);
  const blockId = randomUUID();
  const owner = (await client.query('SELECT "organizerId" FROM app.reservations WHERE id=$1', [id])).rows[0].organizerId;
  await client.query(`INSERT INTO app.space_blocks(id,"spaceId","createdById","startAt","endAt") VALUES($1,$2,$3,$4,$5)`, [blockId, primary.spaceId, owner, body('14:00', '14:30').startAt, body('14:00', '14:30').endAt]);
  expect(await request('member', primary.spaceId, body('14:00', '14:30')), 409, 'SPACE_TIME_CONFLICT');
  await client.query(`UPDATE app.space_blocks SET status='RELEASED',version=version+1 WHERE id=$1`, [blockId]);
  expect(await request('member', primary.spaceId, body('14:00', '14:30')), 201);
  // Validate trigger inverse paths, cancellation removes occupancy and active return rechecks exclusion.
  await client.query(`UPDATE app.reservations SET status='CANCELLED',version=version+1 WHERE id=$1`, [id]);
  assert.equal((await rows(id)).occupancies, 0);
  const replacement = await request('member', primary.spaceId, body());
  expect(replacement, 201);
  await assert.rejects(client.query(`UPDATE app.reservations SET status='CONFIRMED',version=version+1 WHERE id=$1`, [id]), error => error.code === '23P01');
  // Forced participant/outbox failures in real transactions leave no reservation or related rows.
  for (const failure of ['participant', 'outbox']) {
    const failedId = randomUUID();
    await client.query('BEGIN');
    try {
      await client.query(`INSERT INTO app.reservations(id,"spaceId","organizerId","startAt","endAt",title) VALUES($1,$2,$3,$4,$5,'F25 rollback')`, [failedId, primary.spaceId, owner, body('15:00', '15:30').startAt, body('15:00', '15:30').endAt]);
      if (failure === 'participant') await assert.rejects(client.query(`INSERT INTO app.reservation_participants(id,"reservationId","memberId") VALUES($1,$2,$3)`, [randomUUID(), failedId, randomUUID()]), error => error.code === '23503');
      else await assert.rejects(client.query(`INSERT INTO app.outbox_events(id,"reservationId",kind) VALUES($1,$2,'INVALID')`, [randomUUID(), failedId]), error => error.code === '23514');
    } finally { await client.query('ROLLBACK'); }
    assert.deepEqual(await rows(failedId), { reservations: 0, participants: 0, occupancies: 0, changes: 0, outbox: 0 });
  }
  // Inject after actual runtime reservation/occupancy writes; PostgreSQL transaction must roll back.
  for (const stage of ['participant', 'outbox']) {
    const before = (await client.query('SELECT count(*)::int AS count FROM app.reservations WHERE "spaceId"=$1', [primary.spaceId])).rows[0].count;
    fixture.failNextReservationWrite(primary.spaceId, stage);
    expect(await request('member', primary.spaceId, body('15:00', '15:30')), 503, 'RESERVATION_TEMPORARILY_UNAVAILABLE');
    const after = (await client.query('SELECT count(*)::int AS count FROM app.reservations WHERE "spaceId"=$1', [primary.spaceId])).rows[0].count;
    assert.equal(after, before);
  }
  const privileges = (await client.query(`SELECT
    has_table_privilege('space_hub_app','app.reservations','INSERT') AS create,
    has_table_privilege('space_hub_app','app.reservations','UPDATE') AS update,
    has_table_privilege('space_hub_app','app.reservations','DELETE') AS delete,
    has_table_privilege('space_hub_app','app.space_blocks','INSERT') AS block,
    has_table_privilege('space_hub_app','app.space_occupancies','INSERT') AS occupancy,
    has_function_privilege('space_hub_app','app.sync_space_occupancy()','EXECUTE') AS trigger`)).rows[0];
  assert.deepEqual(privileges, { create: true, update: false, delete: false, block: false, occupancy: false, trigger: false });
  const deletionPath = fixture.baseUrl + `/api/admin/buildings/${primary.buildingId}/floors/${primary.floorId}/spaces/${primary.spaceId}`;
  const adminRequest = async (path, method = 'GET', value) => {
    const response = await fetch(path, { method, headers: { Origin: manifest.origin, Cookie: roles.admin.cookie, 'X-CSRF-Token': roles.admin.csrf, 'Content-Type': 'application/json', Connection: 'close' }, ...(value ? { body: JSON.stringify(value) } : {}) });
    return { status: response.status, data: response.status === 204 ? null : await response.json() };
  };
  const preview = await adminRequest(deletionPath + '/deletion-preview');
  expect(preview, 200);
  for (const kind of ['reservationParticipants', 'spaceOccupancies', 'reservationChanges', 'outboxEvents']) assert.ok(preview.data.impact[kind] > 0);
  expect(await request('member', primary.spaceId, body('16:00', '16:30')), 201);
  expect(await adminRequest(deletionPath, 'DELETE', { confirmationToken: preview.data.confirmationToken }), 409, 'DELETE_PREVIEW_STALE');
  const fresh = await adminRequest(deletionPath + '/deletion-preview');
  expect(await adminRequest(deletionPath, 'DELETE', { confirmationToken: fresh.data.confirmationToken }), 204);
  expect(await request('member', primary.spaceId, body(), key), 410, 'IDEMPOTENCY_RESULT_REMOVED');
  assert.deepEqual(await rows(id), { reservations: 0, participants: 0, occupancies: 0, changes: 0, outbox: 0 });
  assert.equal((await client.query('SELECT count(*)::int AS count FROM app.users WHERE id=ANY($1::uuid[])', [owned.userIds])).rows[0].count, owned.userIds.length);
  console.log(JSON.stringify({ event: 'F25_API_CHECK_PASS', assertions, syntheticOnly: true, cleanup: 'pending' }));
} finally {
  await client.end();
  await fixture.close();
  console.log(JSON.stringify({ event: 'F25_API_CLEANUP_COMPLETE', syntheticOnly: true, state: 'preserved' }));
}
