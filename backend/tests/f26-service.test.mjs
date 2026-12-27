import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { ReservationDetailService } from '../dist/src/modules/reservations/reservation-detail.service.js';
import { AuthError } from '../dist/src/modules/auth/auth-security.js';

const id = '11111111-1111-4111-8111-111111111111';
function harness({ access = 'FULL', inactive = false, loseRelation = false, expire = false } = {}) {
  const events = [], selects = [];
  let actors = 0;
  const relation = access === 'FULL' ? [{ memberId: 'actor', kind: 'MEMBER' }] : [];
  const acl = { spaceId: 'space', organizerId: 'organizer', visibility: access === 'NONE' ? 'PRIVATE' : 'PUBLIC', participants: relation };
  const tx = {
    $executeRaw: async () => 0,
    $queryRaw: async sql => {
      const query = sql.join('');
      if (query.includes('app.buildings')) { events.push('building'); return [{ name: 'Building', status: inactive ? 'INACTIVE' : 'ACTIVE' }]; }
      if (query.includes('app.floors')) { events.push('floor'); return [{ name: 'Floor', status: 'ACTIVE' }]; }
      if (query.includes('app.spaces')) { events.push('space'); return [{ name: 'Room', status: 'ACTIVE', type: 'MEETING_ROOM' }]; }
      if (query.includes('pg_advisory_xact_lock')) { events.push('reservation'); return []; }
      throw new Error('Unexpected SQL');
    },
    reservation: { findUnique: async ({ select }) => {
      selects.push(select);
      if (select.space) return { spaceId: 'space', space: { floorId: 'floor', floor: { buildingId: 'building' } } };
      if (select.description) return { description: 'Private description', participants: [{ kind: 'MEMBER', displayName: null, affiliation: null, member: { name: 'Participant', status: 'ACTIVE' } }] };
      if (!select.title) return acl;
      return { ...acl, id, version: 2, status: 'CANCELLED', title: null,
        startAt: new Date('2026-12-01T14:30:00Z'), endAt: new Date('2026-12-01T15:30:00Z'),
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
  assert.deepEqual(Object.keys(dto).sort(), ['access', 'description', 'endAt', 'id', 'organizer', 'participants', 'space', 'startAt', 'status', 'title', 'version']);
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
