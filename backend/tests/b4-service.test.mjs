import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { AdminReservationService } from '../dist/src/modules/reservations/admin-reservation.service.js';
import { SpaceBlockService } from '../dist/src/modules/reservations/space-block.service.js';
import { AuthError } from '../dist/src/modules/auth/auth-security.js';

const id = '11111111-1111-4111-8111-111111111111';
const id2 = '22222222-2222-4222-8222-222222222222';
const building = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const spaceA = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const spaceB = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const NOW = '2026-12-28T00:00:00Z';
const request = { query: {} };
const rejects = (promise, code, status) => assert.rejects(promise, error => error instanceof AuthError && error.code === code && error.getStatus() === status);
const text = sql => Array.isArray(sql) ? sql.join('') : sql.sql ?? sql.strings.join('?');
const gateFor = events => ({
  initial: async () => ({ id: 'op', tokenHash: 'hash' }),
  actor: async () => { events.push('actor'); return { id: 'op' }; },
  safe: work => work()
});
const auth = { security: { origin() { }, csrf() { } } };

function cancelHarness({ status = 'CONFIRMED', version = 1, endAt = '2026-12-28T01:00:00Z', source = null, by = null, missing = false } = {}) {
  const events = [], writes = [];
  const row = { id, spaceId: 'space', status, version, endAt: new Date(endAt), cancelledAt: status === 'CANCELLED' ? new Date('2026-12-27T00:00:00Z') : null, cancelSource: source, cancelledById: by };
  const tx = {
    $executeRaw: async () => 0,
    $queryRaw: async sql => {
      const query = text(sql);
      if (query.includes('clock_timestamp')) return [{ now: new Date(NOW) }];
      if (query.includes('193674')) { events.push('advisory'); return []; }
      if (query.includes('hashtextextended')) { events.push('detail-lock'); return []; }
      if (query.includes('FROM app.reservations')) { events.push('row-lock'); return missing ? [] : [{ ...row }];  }
      if (query.includes('app.buildings')) { events.push('building'); return [{ id: 'b' }]; }
      if (query.includes('app.floors')) { events.push('floor'); return [{ id: 'f' }]; }
      if (query.includes('app.spaces')) { events.push('space'); return [{ id: 'space' }]; }
      throw new Error('Unexpected SQL');
    },
    reservation: {
      findUnique: async () => missing ? null : { spaceId: 'space', space: { floorId: 'f', floor: { buildingId: 'b' } } },
      update: async ({ data }) => { writes.push(['update', data]); return { ...row, ...data, version: row.version + 1 }; }
    },
    reservationChange: { create: async ({ data }) => { writes.push(['change', data]); } },
    outboxEvent: { create: async ({ data }) => { writes.push(['outbox', data]); } }
  };
  const db = { $transaction: async work => work(tx) };
  return { service: new AdminReservationService(db, gateFor(events)), events, writes };
}

test('B4 admin cancel: B2 lock order, ADMIN source, history and outbox', async () => {
  const { service, events, writes } = cancelHarness();
  const result = await service.cancel(request, id, { version: 1, reason: ' 점검 ' });
  assert.deepEqual(events, ['advisory', 'actor', 'building', 'floor', 'space', 'detail-lock', 'row-lock', 'actor']);
  assert.deepEqual(result, { reservationId: id, status: 'CANCELLED', version: 2, cancelledAt: '2026-12-28T00:00:00.000Z', cancelSource: 'ADMIN' });
  assert.equal(writes[0][1].cancelSource, 'ADMIN');
  assert.equal(writes[0][1].cancelReason, '점검');
  assert.equal(writes[0][1].cancelledById, 'op');
  assert.deepEqual(writes.slice(1).map(write => [write[0], write[1].action ?? write[1].kind]), [['change', 'CANCELLED'], ['outbox', 'RESERVATION_CANCELLED']]);
});

test('B4 admin cancel: in-progress allowed; ended, other cancellations and stale versions rejected; same-operator repeat is idempotent', async () => {
  assert.equal((await cancelHarness({ endAt: '2026-12-28T00:00:00.001Z' }).service.cancel(request, id, { version: 1, reason: 'x' })).version, 2);
  await rejects(cancelHarness({ endAt: NOW }).service.cancel(request, id, { version: 1, reason: 'x' }), 'RESERVATION_NOT_EDITABLE', 409);
  await rejects(cancelHarness({ status: 'CANCELLED', source: 'SELF', by: 'member' }).service.cancel(request, id, { version: 1, reason: 'x' }), 'RESERVATION_NOT_EDITABLE', 409);
  await rejects(cancelHarness({ status: 'CANCELLED', source: 'ADMIN', by: 'other-op' }).service.cancel(request, id, { version: 1, reason: 'x' }), 'RESERVATION_NOT_EDITABLE', 409);
  const stale = cancelHarness({ version: 3 });
  await rejects(stale.service.cancel(request, id, { version: 1, reason: 'x' }), 'RESERVATION_VERSION_CONFLICT', 409);
  assert.deepEqual(stale.writes, []);
  const repeat = cancelHarness({ status: 'CANCELLED', source: 'ADMIN', by: 'op', version: 2 });
  const result = await repeat.service.cancel(request, id, { version: 1, reason: 'x' });
  assert.equal(result.version, 2);
  assert.deepEqual(repeat.writes, []);
  await rejects(cancelHarness({ missing: true }).service.cancel(request, id, { version: 1, reason: 'x' }), 'RESERVATION_NOT_FOUND', 404);
  await rejects(cancelHarness().service.cancel(request, id, { version: 1 }), 'RESERVATION_CANCEL_REASON_INVALID', 400);
  await rejects(cancelHarness().service.cancel({ query: { a: '1' } }, id, { version: 1, reason: 'x' }), 'RESERVATION_INPUT_INVALID', 400);
});

const START = '2026-12-29T01:00:00Z', END = '2026-12-29T03:00:00Z';
function blockHarness({ overlap = [], conflicts = [id, id2], second = null, badSpaces = false, createFault = null, now = NOW, release = null } = {}) {
  const events = [], writes = [];
  let conflictCalls = 0;
  const tx = {
    $executeRaw: async () => 0,
    $queryRaw: async sql => {
      const query = text(sql);
      if (query.includes('clock_timestamp')) return [{ now: new Date(now) }];
      if (query.includes('193674')) { events.push('advisory'); return []; }
      if (query.includes('hashtextextended')) { events.push('detail-lock'); return []; }
      if (query.includes('FROM app.reservations')) { events.push('row-lock'); return []; }
      if (query.includes('FROM app.space_blocks')) { events.push('block-lock'); return release ? [release] : []; }
      if (query.includes('app.buildings')) { events.push('building'); return [{ id: building, status: 'ACTIVE' }]; }
      if (query.includes('app.floors')) { events.push('floor'); return [{ status: 'ACTIVE' }]; }
      if (query.includes('app.spaces')) { events.push(query.includes('FOR UPDATE') ? 'space-x' : 'space-s'); return badSpaces ? [] : [{ status: 'ACTIVE' }, { status: 'ACTIVE' }]; }
      throw new Error('Unexpected SQL');
    },
    building: { findUnique: async () => ({ id: building }) },
    space: { findMany: async () => [{ id: spaceA, floorId: 'f', floor: { buildingId: building } }, { id: spaceB, floorId: 'f', floor: { buildingId: building } }] },
    spaceBlock: {
      findMany: async () => overlap,
      findUnique: async () => release ? { spaceId: spaceA, space: { floorId: 'f', floor: { buildingId: building } } } : null,
      createMany: async ({ data }) => { if (createFault) throw createFault; writes.push(['blocks', data]); },
      update: async ({ data }) => { writes.push(['release', data]); return { version: release.version + 1, releasedAt: data.releasedAt }; }
    },
    reservation: {
      findMany: async args => {
        if (args.select?.id && !args.select.version) {
          conflictCalls++;
          const ids = conflictCalls === 1 || !second ? conflicts : second;
          return ids.map(value => ({ id: value }));
        }
        return conflicts.map((value, index) => ({
          id: value, version: 1, startAt: new Date(START), endAt: new Date(END), status: 'CONFIRMED', visibility: index ? 'PUBLIC' : 'PRIVATE', title: 'Secret',
          cancelledAt: null, cancelSource: null, organizer: { name: 'Org', status: 'ACTIVE' },
          space: { id: spaceA, name: 'R', type: 'MEETING_ROOM', floor: { id: 'f', name: '1F' } }
        }));
      },
      update: async ({ where, data }) => { writes.push(['update', where.id, data]); return { version: 2, cancelledAt: data.cancelledAt }; }
    },
    reservationChange: { create: async ({ data }) => { writes.push(['change', data]); } },
    outboxEvent: { create: async ({ data }) => { writes.push(['outbox', data]); } }
  };
  const db = { $transaction: async work => work(tx) };
  return { service: new SpaceBlockService(db, gateFor(events), auth), events, writes };
}
const body = { buildingId: building, spaceIds: [spaceA, spaceB], startAt: START, endAt: END, reason: ' 공사 ', cancelReservationIds: [id2, id] };

test('B4 block create: ancestors then exclusive spaces then reservations, BLOCK cancels and one group', async () => {
  const { service, events, writes } = blockHarness();
  const result = await service.create(request, body);
  assert.ok(events.indexOf('building') < events.indexOf('floor') && events.indexOf('floor') < events.indexOf('space-x') && events.indexOf('space-x') < events.indexOf('detail-lock'));
  assert.deepEqual(result.cancelledReservationIds, [id, id2]);
  assert.equal(result.blocks.length, 2);
  assert.ok(result.blocks.every(block => block.version === 1));
  const updates = writes.filter(write => write[0] === 'update');
  assert.deepEqual(updates.map(write => write[1]), [id, id2]);
  assert.ok(updates.every(write => write[2].cancelSource === 'BLOCK' && write[2].cancelReason === '공사'));
  const blocks = writes.find(write => write[0] === 'blocks')[1];
  assert.equal(new Set(blocks.map(block => block.groupId)).size, 1);
  assert.equal(blocks[0].groupId, result.groupId);
  assert.ok(blocks.every(block => block.reason === '공사' && block.createdById === 'op'));
  assert.ok(writes.findIndex(write => write[0] === 'blocks') > writes.findLastIndex(write => write[0] === 'outbox'));
});

test('B4 block create: changed or mismatched conflict set is 409 with no writes', async () => {
  for (const options of [{ conflicts: [id] }, { conflicts: [id, id2, 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'] }, { second: [id] }]) {
    const { service, writes } = blockHarness(options);
    await rejects(service.create(request, body), 'BLOCK_CONFLICTS_CHANGED', 409);
    assert.deepEqual(writes, []);
  }
  const none = blockHarness({ conflicts: [] });
  await rejects(none.service.create(request, body), 'BLOCK_CONFLICTS_CHANGED', 409);
  assert.equal((await blockHarness({ conflicts: [] }).service.create(request, { ...body, cancelReservationIds: [] })).cancelledReservationIds.length, 0);
});

test('B4 block create: overlap, past start, invalid spaces, too many conflicts and exclusion violation', async () => {
  const overlap = blockHarness({ overlap: [{ spaceId: spaceA, startAt: new Date(START), endAt: new Date(END) }] });
  await rejects(overlap.service.create(request, body), 'BLOCK_OVERLAP', 409);
  assert.deepEqual(overlap.writes, []);
  await rejects(blockHarness({ now: '2026-12-29T01:00:00.001Z' }).service.create(request, body), 'BLOCK_TIME_INVALID', 400);
  await rejects(blockHarness({ badSpaces: true }).service.create(request, body), 'BLOCK_SPACES_INVALID', 400);
  const many = Array.from({ length: 501 }, (_, n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`);
  await rejects(blockHarness({ conflicts: many }).service.create(request, body), 'BLOCK_TOO_MANY_CONFLICTS', 400);
  const fault = Object.assign(new Error('x'), { code: 'P2010', meta: { code: '23P01' } });
  await rejects(blockHarness({ createFault: fault }).service.create(request, body), 'SPACE_TIME_CONFLICT', 409);
  await rejects(blockHarness().service.create({ query: { a: '1' } }, body), 'RESERVATION_INPUT_INVALID', 400);
});

test('B4 block preview: minimum operator items and already-blocked spans, no writes', async () => {
  const { service, writes } = blockHarness({ overlap: [{ spaceId: spaceA, startAt: new Date(START), endAt: new Date(END) }] });
  const result = await service.preview(request, { buildingId: building, spaceIds: [spaceA, spaceB], startAt: START, endAt: END });
  assert.equal(result.conflicts.length, 2);
  assert.equal(result.conflicts[0].title, null);
  assert.equal(result.conflicts[1].title, 'Secret');
  assert.deepEqual(result.blockedAlready, [{ spaceId: spaceA, startAt: '2026-12-29T01:00:00.000Z', endAt: '2026-12-29T03:00:00.000Z' }]);
  assert.deepEqual(writes, []);
  await rejects(blockHarness({ conflicts: Array.from({ length: 501 }, (_, n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`) }).service.preview(request, { buildingId: building, spaceIds: [spaceA, spaceB], startAt: START, endAt: END }), 'BLOCK_TOO_MANY_CONFLICTS', 400);
});

test('B4 block release: RELEASED state, repeat is idempotent, stale and ended rejected', async () => {
  const active = { id, spaceId: spaceA, status: 'ACTIVE', version: 1, endAt: new Date(END), releasedAt: null };
  const ok = blockHarness({ release: active });
  const result = await ok.service.release(request, id, { version: 1 });
  assert.equal(result.status, 'RELEASED');
  assert.equal(result.version, 2);
  assert.equal(ok.writes[0][1].status, 'RELEASED');
  assert.equal(ok.writes[0][1].releasedById, 'op');
  const repeat = blockHarness({ release: { ...active, status: 'RELEASED', version: 2, releasedAt: new Date(NOW) } });
  assert.equal((await repeat.service.release(request, id, { version: 1 })).version, 2);
  assert.deepEqual(repeat.writes, []);
  await rejects(blockHarness({ release: { ...active, status: 'RELEASED', version: 5, releasedAt: new Date(NOW) } }).service.release(request, id, { version: 1 }), 'BLOCK_VERSION_CONFLICT', 409);
  await rejects(blockHarness({ release: { ...active, version: 3 } }).service.release(request, id, { version: 1 }), 'BLOCK_VERSION_CONFLICT', 409);
  await rejects(blockHarness({ release: { ...active, endAt: new Date(NOW) } }).service.release(request, id, { version: 1 }), 'BLOCK_NOT_RELEASABLE', 409);
  await rejects(blockHarness().service.release(request, id, { version: 1 }), 'BLOCK_NOT_FOUND', 404);
});

test('B4 error filter exposes every new public code', async () => {
  const { ErrorFilter } = await import('../dist/src/common/http/error.filter.js');
  const codes = [['ADMIN_RESERVATIONS_INPUT_INVALID', 400], ['BLOCK_INPUT_INVALID', 400], ['BLOCK_TIME_INVALID', 400], ['BLOCK_REASON_INVALID', 400], ['BLOCK_SPACES_INVALID', 400],
    ['BLOCK_TOO_MANY_CONFLICTS', 400], ['BLOCK_CONFLICTS_CHANGED', 409], ['BLOCK_OVERLAP', 409], ['BLOCK_NOT_FOUND', 404], ['BLOCK_VERSION_CONFLICT', 409], ['BLOCK_NOT_RELEASABLE', 409]];
  for (const [code, status] of codes) {
    let sent;
    const response = { locals: {}, status(value) { sent = { status: value }; return this; }, json(value) { sent.body = value; return this; }, setHeader() { } };
    new ErrorFilter().catch(new AuthError(code, status), { switchToHttp: () => ({ getResponse: () => response }) });
    assert.equal(sent.status, status);
    assert.equal(sent.body.error.code, code);
  }
});
