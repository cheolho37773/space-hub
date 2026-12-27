import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { ReservationEditService } from '../dist/src/modules/reservations/reservation-edit.service.js';
import { AuthError } from '../dist/src/modules/auth/auth-security.js';

const id = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const member = '33333333-3333-4333-8333-333333333333';
const NOW = '2026-12-28T00:00:00Z';
const START = '2026-12-30T01:00:00Z';
const END = '2026-12-30T02:00:00Z';

function harness({ organizer = 'me', status = 'CONFIRMED', version = 1, now = NOW, startAt = START, capacity = 10, missing = false, spaceType = 'MEETING_ROOM' } = {}) {
  const events = [], writes = [];
  const row = {
    id, spaceId: 'space', organizerId: organizer, status, version, title: 'Team', description: null,
    startAt: new Date(startAt), endAt: new Date(END), visibility: 'PRIVATE', cancelledAt: status === 'CANCELLED' ? new Date('2026-12-27T00:00:00Z') : null
  };
  const participants = [{ kind: 'MEMBER', memberId: 'me', displayName: null, affiliation: null },
    { kind: 'GUEST', memberId: null, displayName: 'Guest', affiliation: null }];
  const tx = {
    $executeRaw: async () => 0,
    $queryRaw: async sql => {
      const query = sql.join('');
      if (query.includes('clock_timestamp')) return [{ now: new Date(now) }];
      if (query.includes('193674')) { events.push('advisory'); return []; }
      if (query.includes('hashtextextended')) { events.push('detail-lock'); return []; }
      if (query.includes('FROM app.reservations')) { events.push('row-lock'); return missing ? [] : [{ ...row }]; }
      if (query.includes('FROM app.users')) { events.push('member'); return [{ status: 'ACTIVE' }]; }
      if (query.includes('app.buildings')) { events.push('building'); return [{ status: 'ACTIVE' }]; }
      if (query.includes('app.floors')) { events.push('floor'); return [{ status: 'ACTIVE' }]; }
      if (query.includes('app.spaces')) { events.push('space'); return [{ status: 'ACTIVE', capacity, type: spaceType }]; }
      if (query.includes('operating_policies')) return [{ id: 'p', buildingId: 'building', floorId: null, spaceId: null, mode: 'WEEKLY', version: 1 }];
      if (query.includes('operating_windows')) return Array.from({ length: 7 }, (_, weekday) => ({ policyId: 'p', weekday, startMinute: 0, endMinute: 1440 }));
      if (query.includes('operating_closures')) return [];
      throw new Error('Unexpected SQL');
    },
    reservation: {
      findUnique: async () => missing ? null : { organizerId: row.organizerId, spaceId: row.spaceId },
      findFirst: async () => null,
      update: async ({ data }) => {
        writes.push(['update', data]);
        return { ...row, ...data, version: row.version + 1, spaceId: data.spaceId ?? row.spaceId, cancelledAt: data.cancelledAt ?? null };
      }
    },
    space: { findUnique: async () => ({ floorId: 'floor', floor: { buildingId: 'building' } }) },
    reservationParticipant: {
      findMany: async () => participants,
      deleteMany: async arg => { writes.push(['deleteMany', arg.where]); },
      createMany: async arg => { writes.push(['createMany', arg.data]); }
    },
    reservationChange: { create: async ({ data }) => { writes.push(['change', data]); } },
    outboxEvent: { create: async ({ data }) => { writes.push(['outbox', data]); } }
  };
  const gate = { initial: async () => ({ id: 'me', tokenHash: 'hash' }), actor: async () => { events.push('actor'); } };
  const auth = { security: { origin() { }, csrf() { } } };
  const db = { $transaction: async work => work(tx) };
  return { service: new ReservationEditService(db, gate, auth), events, writes };
}
const request = { query: {} };
const rejects = (promise, code, status) => assert.rejects(promise, error => error instanceof AuthError && error.code === code && error.getStatus() === status);

test('F29 PATCH time change: lock order, version+1, UPDATED history and outbox', async () => {
  const { service, events, writes } = harness();
  const result = await service.update(request, id, { version: 1, startAt: '2026-12-30T02:00:00Z', endAt: '2026-12-30T03:00:00Z' });
  assert.deepEqual(events.slice(0, 5), ['advisory', 'actor', 'building', 'floor', 'space']);
  assert.ok(events.indexOf('detail-lock') < events.indexOf('row-lock') && events.indexOf('space') < events.indexOf('detail-lock'));
  assert.equal(result.version, 2);
  assert.equal(result.status, 'CONFIRMED');
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(writes.map(write => write[0]), ['update', 'change', 'outbox']);
  assert.equal(writes[0][1].version.increment, 1);
  assert.equal(writes[1][1].action, 'UPDATED');
  assert.equal(writes[2][1].kind, 'RESERVATION_UPDATED');
  assert.equal(writes[2][1].version, 2);
});

test('F29 PATCH no-op returns current values without writes; blank description is null', async () => {
  const { service, writes } = harness();
  const result = await service.update(request, id, { version: 1, title: ' Team ', startAt: START, description: '  ' });
  assert.equal(result.version, 1);
  assert.equal(result.startAt, '2026-12-30T01:00:00.000Z');
  assert.deepEqual(writes, []);
});

test('F29 PATCH replaces the whole roster when either list is sent and keeps the organizer', async () => {
  const { service, writes } = harness();
  await service.update(request, id, { version: 1, memberParticipantIds: [member] });
  assert.deepEqual(writes.map(write => write[0]), ['update', 'deleteMany', 'createMany', 'deleteMany', 'change', 'outbox']);
  assert.deepEqual(writes[1][1], { reservationId: id, kind: 'MEMBER', memberId: { not: 'me' } });
  assert.deepEqual(writes[2][1].map(item => item.memberId), [member]);
  assert.equal(writes[3][1].kind, 'GUEST');
  const guests = harness();
  await guests.service.update(request, id, { version: 1, guestParticipants: [] });
  assert.deepEqual(guests.writes.map(write => write[0]), ['update', 'deleteMany', 'deleteMany', 'change', 'outbox']);
  const untouched = harness();
  await untouched.service.update(request, id, { version: 1, title: 'New' });
  assert.deepEqual(untouched.writes.map(write => write[0]), ['update', 'change', 'outbox']);
  await rejects(harness().service.update(request, id, { version: 1, memberParticipantIds: [member, 'ME'] }), 'RESERVATION_PARTICIPANTS_INVALID', 400);
});

test('F29 PATCH rejects stale version, started/cancelled reservation and non-organizer without writes', async () => {
  const stale = harness({ version: 3 });
  await rejects(stale.service.update(request, id, { version: 1, title: 'New' }), 'RESERVATION_VERSION_CONFLICT', 409);
  assert.deepEqual(stale.writes, []);
  await rejects(harness({ now: START }).service.update(request, id, { version: 1, title: 'New' }), 'RESERVATION_NOT_EDITABLE', 409);
  await rejects(harness({ now: '2026-12-30T01:00:00.001Z' }).service.update(request, id, { version: 1, title: 'New' }), 'RESERVATION_NOT_EDITABLE', 409);
  const justBefore = harness({ now: '2026-12-30T00:59:59.999Z' });
  assert.equal((await justBefore.service.update(request, id, { version: 1, title: 'New', startAt: '2026-12-30T01:30:00Z', endAt: '2026-12-30T02:30:00Z' })).version, 2);
  await rejects(harness({ status: 'CANCELLED' }).service.update(request, id, { version: 1, title: 'New' }), 'RESERVATION_NOT_EDITABLE', 409);
  await rejects(harness({ organizer: other }).service.update(request, id, { version: 1, title: 'New' }), 'RESERVATION_NOT_FOUND', 404);
  await rejects(harness({ missing: true }).service.update(request, id, { version: 1, title: 'New' }), 'RESERVATION_NOT_FOUND', 404);
});

test('F29 PATCH re-checks creation rules on the merged input', async () => {
  await rejects(harness({ capacity: 2 }).service.update(request, id, { version: 1, guestParticipants: [{ name: 'a' }, { name: 'b' }] }), 'RESERVATION_CAPACITY_EXCEEDED', 400);
  await rejects(harness().service.update(request, id, { version: 1, endAt: '2026-12-30T05:00:00Z' }), 'RESERVATION_DURATION_INVALID', 400);
  await rejects(harness().service.update(request, id, { version: 1, startAt: '2026-12-27T01:00:00Z', endAt: '2026-12-27T02:00:00Z' }), 'RESERVATION_START_PAST', 400);
  const consult = await harness({ spaceType: 'CONSULTATION_ROOM' }).service.update(request, id, { version: 1, publicSummary: true });
  assert.equal(consult.version, 1);
  const publicRoom = harness();
  await publicRoom.service.update(request, id, { version: 1, publicSummary: true });
  assert.equal(publicRoom.writes[0][1].visibility, 'PUBLIC');
});

test('F29 PATCH body and query validation', async () => {
  for (const body of [null, [], {}, { version: 0 }, { version: '1' }, { version: 1, extra: 1 }, { version: 1, title: '' }, { version: 1, spaceId: 'x' }, { version: 1, startAt: 'x' }]) {
    await assert.rejects(harness().service.update(request, id, body), error => error instanceof AuthError && error.getStatus() === 400);
  }
  await rejects(harness().service.update({ query: { a: '1' } }, id, { version: 1 }), 'RESERVATION_INPUT_INVALID', 400);
});

test('F29 cancel: CANCELLED state, history, outbox and optional reason', async () => {
  const { service, events, writes } = harness();
  const result = await service.cancel(request, id, { version: 1, reason: '  일정 변경  ' });
  assert.deepEqual(events.slice(0, 2), ['advisory', 'actor']);
  assert.equal(result.status, 'CANCELLED');
  assert.equal(result.version, 2);
  assert.equal(result.cancelledAt, '2026-12-28T00:00:00.000Z');
  assert.equal(writes[0][1].status, 'CANCELLED');
  assert.equal(writes[0][1].cancelReason, '일정 변경');
  assert.equal(writes[0][1].cancelledById, 'me');
  assert.equal(writes[0][1].cancelSource, 'SELF');
  assert.deepEqual(writes.slice(1).map(write => [write[0], write[1].action ?? write[1].kind]), [['change', 'CANCELLED'], ['outbox', 'RESERVATION_CANCELLED']]);
  const blank = harness();
  await blank.service.cancel(request, id, { version: 1, reason: '   ' });
  assert.equal(blank.writes[0][1].cancelReason, null);
  const none = harness();
  await none.service.cancel(request, id, { version: 1 });
  assert.equal(none.writes[0][1].cancelReason, null);
});

test('F29 cancel: duplicate is idempotent; stale version, started and non-organizer are rejected', async () => {
  const again = harness({ status: 'CANCELLED', version: 2 });
  const result = await again.service.cancel(request, id, { version: 1 });
  assert.equal(result.status, 'CANCELLED');
  assert.equal(result.version, 2);
  assert.deepEqual(again.writes, []);
  await rejects(harness({ version: 4 }).service.cancel(request, id, { version: 1 }), 'RESERVATION_VERSION_CONFLICT', 409);
  await rejects(harness({ now: START }).service.cancel(request, id, { version: 1 }), 'RESERVATION_NOT_EDITABLE', 409);
  await rejects(harness({ organizer: other }).service.cancel(request, id, { version: 1 }), 'RESERVATION_NOT_FOUND', 404);
  await rejects(harness({ organizer: other, status: 'CANCELLED' }).service.cancel(request, id, { version: 1 }), 'RESERVATION_NOT_FOUND', 404);
});

test('F29 cancel reason and body validation', async () => {
  assert.equal((await harness().service.cancel(request, id, { version: 1, reason: '가'.repeat(200) })).version, 2);
  for (const reason of ['가'.repeat(201), 'a\nb', 'a\u0000', 5, {}]) {
    await rejects(harness().service.cancel(request, id, { version: 1, reason }), 'RESERVATION_CANCEL_REASON_INVALID', 400);
  }
  await rejects(harness().service.cancel(request, id, { version: 1, other: 1 }), 'RESERVATION_INPUT_INVALID', 400);
  await rejects(harness().service.cancel(request, id, { reason: 'x' }), 'RESERVATION_INPUT_INVALID', 400);
  await rejects(harness().service.cancel({ query: { a: 1 } }, id, { version: 1 }), 'RESERVATION_INPUT_INVALID', 400);
});

test('F29 error filter exposes the fixed public codes for edit and cancel failures', async () => {
  const { ErrorFilter } = await import('../dist/src/common/http/error.filter.js');
  for (const [code, status] of [['RESERVATION_VERSION_CONFLICT', 409], ['RESERVATION_NOT_EDITABLE', 409], ['RESERVATION_CANCEL_REASON_INVALID', 400], ['RESERVATION_NOT_FOUND', 404], ['SPACE_TIME_CONFLICT', 409]]) {
    let sent;
    const response = { locals: {}, status(value) { sent = { status: value }; return this; }, json(body) { sent.body = body; return this; }, setHeader() { } };
    new ErrorFilter().catch(new AuthError(code, status), { switchToHttp: () => ({ getResponse: () => response }) });
    assert.equal(sent.status, status);
    assert.equal(sent.body.code ?? sent.body.error?.code, code);
  }
});
