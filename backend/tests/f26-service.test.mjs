import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { ReservationDetailService } from '../dist/src/modules/reservations/reservation-detail.service.js';
import { AuthError } from '../dist/src/modules/auth/auth-security.js';

const id = '11111111-1111-4111-8111-111111111111';
function harness({ access = 'FULL', inactive = false, loseRelation = false, expire = false, self = false, status = 'CANCELLED', source = 'SELF', startAt = '2026-12-01T14:30:00Z', now = '2026-12-01T00:00:00Z' } = {}) {
  const events = [], selects = [];
  let actors = 0;
  const relation = access === 'FULL' ? [{ memberId: 'actor', kind: 'MEMBER' }] : [];
  const acl = { spaceId: 'space', organizerId: self ? 'actor' : 'organizer', visibility: access === 'NONE' ? 'PRIVATE' : 'PUBLIC', participants: relation };
  const tx = {
    $executeRaw: async () => 0,
    $queryRaw: async sql => {
      const query = sql.join('');
      if (query.includes('app.buildings')) { events.push('building'); return [{ name: 'Building', status: inactive ? 'INACTIVE' : 'ACTIVE' }]; }
      if (query.includes('app.floors')) { events.push('floor'); return [{ name: 'Floor', status: 'ACTIVE' }]; }
      if (query.includes('app.spaces')) { events.push('space'); return [{ name: 'Room', status: 'ACTIVE', type: 'MEETING_ROOM' }]; }
      if (query.includes('clock_timestamp')) return [{ now: new Date(now) }];
      if (query.includes('pg_advisory_xact_lock')) { events.push('reservation'); return []; }
      throw new Error('Unexpected SQL');
    },
    reservation: { findUnique: async ({ select }) => {
      selects.push(select);
      if (select.space) return { spaceId: 'space', space: { floorId: 'floor', floor: { buildingId: 'building' } } };
      if (select.description) return { description: 'Private description', ...(select.cancelReason ? { cancelReason: 'Because' } : {}), participants: [{ kind: 'MEMBER', memberId: 'pm', displayName: null, affiliation: null, member: { name: 'Participant', status: 'ACTIVE' } }] };
      if (!select.title) return acl;
      return { ...acl, id, version: 2, status, title: null, cancelledAt: status === 'CANCELLED' ? new Date('2026-12-01T01:00:00Z') : null, cancelSource: status === 'CANCELLED' ? source : null,
        startAt: new Date(startAt), endAt: new Date('2026-12-01T15:30:00Z'),
        organizer: { name: 'Organizer', status: 'ACTIVE' }, participants: loseRelation ? [] : relation };
    } }
  };
  const gate = {
    initial: async () => ({ id: 'actor' }),
    actor: async () => {
      events.push('actor');
      actors++;
      if (expire && actors === 2) throw new AuthError('SESSION_EXPIRED', 401);
    },
    safe: work => work()
  };
  const db = { $transaction: async (work, options) => {
    assert.equal(options.isolationLevel, 'ReadCommitted');
    return work(tx);
  } };
  return { service: new ReservationDetailService(db, gate), events, selects };
}

test('F26 FULL DTO allowlist, historical cancelled state and actor/ancestor/reservation lock order', async () => {
  const { service, events } = harness();
  const dto = await service.read({}, id);
  assert.deepEqual(events, ['actor', 'building', 'floor', 'space', 'reservation', 'actor']);
  assert.equal(dto.access, 'FULL');
  assert.equal(dto.status, 'CANCELLED');
  assert.equal(dto.title, null);
  assert.equal(dto.description, 'Private description');
  assert.deepEqual(dto.participants, [{ kind: 'MEMBER', name: 'Participant' }]);
  assert.deepEqual(Object.keys(dto).sort(), ['access', 'cancelSource', 'cancelledAt', 'description', 'editable', 'endAt', 'id', 'organizer', 'participants', 'space', 'startAt', 'status', 'title', 'version']);
  assert.deepEqual(Object.keys(dto.organizer), ['name']);
});

test('F26 SUMMARY neither selects sensitive detail columns nor serializes hidden keys', async () => {
  const { service, selects } = harness({ access: 'SUMMARY' });
  const dto = await service.read({}, id);
  assert.equal(dto.access, 'SUMMARY');
  assert.equal(Object.hasOwn(dto, 'description'), false);
  assert.equal(Object.hasOwn(dto, 'participants'), false);
  assert.equal(selects.some(select => select.description), false);
  assert.equal(selects.some(select => select.participants?.select?.member), false);
});

test('F26 private/inactive/missing relation denies uniformly and auth expiry after lock conceals payload', async () => {
  for (const options of [{ access: 'NONE' }, { inactive: true }, { loseRelation: true }]) {
    await assert.rejects(() => harness(options).service.read({}, id), error => error instanceof AuthError && error.code === 'RESERVATION_NOT_FOUND');
  }
  await assert.rejects(() => harness({ expire: true }).service.read({}, id), error => error instanceof AuthError && error.code === 'SESSION_EXPIRED');
});

test('F29 detail: editable only for the organizer of a confirmed future reservation; cancelReason only for the organizer', async () => {
  const future = { status: 'CONFIRMED', startAt: '2026-12-01T14:30:00Z' };
  const own = await harness({ ...future, self: true }).service.read({}, id);
  assert.equal(own.editable, true);
  assert.equal(own.cancelledAt, null);
  assert.equal(own.publicSummary, true);
  assert.deepEqual(own.participants, [{ kind: 'MEMBER', name: 'Participant', memberId: 'pm' }]);
  assert.equal(own.cancelReason, 'Because');
  const other = await harness({ ...future }).service.read({}, id);
  assert.equal(other.editable, false);
  assert.equal(Object.hasOwn(other, 'publicSummary'), false);
  assert.deepEqual(other.participants, [{ kind: 'MEMBER', name: 'Participant' }]);
  assert.equal(Object.hasOwn(other, 'cancelReason'), false);
  // Boundary: start exactly now and one millisecond ahead.
  assert.equal((await harness({ ...future, self: true, now: '2026-12-01T14:30:00Z' }).service.read({}, id)).editable, false);
  assert.equal((await harness({ ...future, self: true, now: '2026-12-01T14:29:59.999Z' }).service.read({}, id)).editable, true);
  const cancelled = await harness({ self: true }).service.read({}, id);
  assert.equal(cancelled.editable, false);
  assert.equal(cancelled.cancelledAt, '2026-12-01T01:00:00.000Z');
  const summary = await harness({ access: 'SUMMARY', ...future }).service.read({}, id);
  assert.equal(Object.hasOwn(summary, 'editable'), false);
  assert.equal(Object.hasOwn(summary, 'cancelledAt'), false);
});

test('B4 detail: operator and block cancel reasons reach full-access participants; self reasons stay with the organizer', async () => {
  for (const source of ['ADMIN', 'BLOCK']) {
    const participant = await harness({ source }).service.read({}, id);
    assert.equal(participant.cancelSource, source);
    assert.equal(participant.cancelReason, 'Because');
    assert.equal(Object.hasOwn(participant, 'cancelledById'), false);
  }
  const selfParticipant = await harness({ source: 'SELF' }).service.read({}, id);
  assert.equal(selfParticipant.cancelSource, 'SELF');
  assert.equal(Object.hasOwn(selfParticipant, 'cancelReason'), false);
  const selfOrganizer = await harness({ source: 'SELF', self: true }).service.read({}, id);
  assert.equal(selfOrganizer.cancelReason, 'Because');
  const confirmed = await harness({ status: 'CONFIRMED', startAt: '2026-12-01T14:30:00Z' }).service.read({}, id);
  assert.equal(confirmed.cancelSource, null);
  const summary = await harness({ access: 'SUMMARY', source: 'ADMIN' }).service.read({}, id);
  assert.equal(Object.hasOwn(summary, 'cancelSource'), false);
  assert.equal(Object.hasOwn(summary, 'cancelReason'), false);
});
