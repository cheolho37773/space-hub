import assert from 'node:assert/strict';
import test from 'node:test';
import { AuthError } from '../src/modules/auth/auth-security.js';
import {
  adminCancelInput, adminCanCancel, adminCursorDecode, adminCursorEncode, adminListQuery, adminReservationItem, blockInput, blockListQuery,
  blockReleaseInput, blockStartAllowed, cancelReasonVisible, sameIdSet, upcomingCountQuery
} from '../src/modules/reservations/admin-reservation-policy.js';

const b = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const s1 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const s2 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const now = Date.parse('2026-12-27T01:00:00Z');
const code = (expected: string) => (error: unknown) => error instanceof AuthError && error.code === expected;

test('B4 list query defaults, range and strict keys', () => {
  const q = adminListQuery({ buildingId: b }, now);
  assert.equal(q.status, 'confirmed');
  assert.equal(q.from.toISOString(), '2026-12-26T15:00:00.000Z');
  assert.equal(q.to.toISOString(), '2027-01-26T15:00:00.000Z');
  assert.equal(adminListQuery({ buildingId: b, from: '2026-12-01', to: '2027-03-02' }, now).to.toISOString(), '2027-03-02T15:00:00.000Z');
  for (const bad of [{}, { buildingId: 'x' }, { buildingId: b, x: '1' }, { buildingId: b, status: 'ALL' }, { buildingId: b, organizerSuspended: 'false' },
    { buildingId: b, organizer: ' ' }, { buildingId: b, organizer: 'a'.repeat(51) }, { buildingId: b, from: '2026-12-01', to: '2027-03-03' },
    { buildingId: b, from: '2026-13-01' }, { buildingId: b, from: '2026-12-05', to: '2026-12-01' }, { buildingId: b, spaceId: ['x'] }, { buildingId: b, cursor: '!!' }]) {
    assert.throws(() => adminListQuery(bad, now), code('ADMIN_RESERVATIONS_INPUT_INVALID'));
  }
  assert.equal(adminListQuery({ buildingId: b, organizer: ' 김 ', organizerSuspended: 'true' }, now).organizer, '김');
});

test('B4 cursor round trip and forged cursors', () => {
  const row = { startAt: new Date('2026-12-28T00:00:00Z'), id: s1 };
  assert.deepEqual(adminCursorDecode(adminCursorEncode(row)), row);
  for (const value of ['', 'zz', Buffer.from(`abc.${s1}`).toString('base64url')]) assert.throws(() => adminCursorDecode(value), code('ADMIN_RESERVATIONS_INPUT_INVALID'));
});

test('B4 block list and upcoming-count queries', () => {
  assert.equal(blockListQuery({ buildingId: b }, now).status, 'active');
  assert.throws(() => blockListQuery({ buildingId: b, status: 'x' }, now), code('ADMIN_RESERVATIONS_INPUT_INVALID'));
  const grouped = blockListQuery({ buildingId: b, groupId: s1 }, now);
  assert.equal(grouped.groupId, s1);
  assert.equal(grouped.status, 'all');
  assert.equal(grouped.cursor, null);
  assert.equal(blockListQuery({ buildingId: b }, now).groupId, null);
  for (const extra of [{ from: '2026-12-28' }, { to: '2026-12-29' }, { status: 'active' }, { cursor: 'x' }, { groupId: 'bad' }]) {
    assert.throws(() => blockListQuery({ buildingId: b, groupId: s1, ...extra }, now), code('ADMIN_RESERVATIONS_INPUT_INVALID'));
  }
  assert.throws(() => blockListQuery({ groupId: s1 }, now), code('ADMIN_RESERVATIONS_INPUT_INVALID'));
  assert.deepEqual(upcomingCountQuery({ buildingId: b }), { buildingId: b, floorId: null, spaceId: null });
  assert.throws(() => upcomingCountQuery({ buildingId: b, floorId: s1, spaceId: s2 }), code('ADMIN_RESERVATIONS_INPUT_INVALID'));
});

test('B4 reason validation trims, requires 1-200 chars and rejects control characters', () => {
  assert.deepEqual(adminCancelInput({ version: 2, reason: '  점검  ' }), { version: 2, reason: '점검' });
  assert.equal(adminCancelInput({ version: 1, reason: '가'.repeat(200) }).reason.length, 200);
  for (const reason of [undefined, null, '', '   ', '가'.repeat(201), 'a\nb', 'a\u0000', 5]) {
    assert.throws(() => adminCancelInput({ version: 1, reason }), code('RESERVATION_CANCEL_REASON_INVALID'));
  }
  assert.throws(() => adminCancelInput({ version: 1, reason: 'x', extra: 1 }), code('RESERVATION_INPUT_INVALID'));
  assert.throws(() => blockReleaseInput({ version: 0 }), code('BLOCK_INPUT_INVALID'));
});

test('B4 block input: time rules, space/id lists and exact keys', () => {
  const base = { buildingId: b, spaceIds: [s2, s1], startAt: '2026-12-28T01:00:00Z', endAt: '2026-12-28T02:00:00Z', reason: ' 공사 ', cancelReservationIds: [s2, s1] };
  const input = blockInput(base, true);
  assert.deepEqual(input.spaceIds, [s1, s2]);
  assert.equal(input.reason, '공사');
  assert.deepEqual(input.cancelReservationIds, [s1, s2]);
  assert.equal(blockInput({ ...base, endAt: '2027-01-27T01:00:00Z' }, true).endAt.toISOString(), '2027-01-27T01:00:00.000Z');
  for (const patch of [{ startAt: '2026-12-28T01:10:00Z' }, { endAt: '2026-12-28T01:00:00Z' }, { endAt: '2027-01-27T01:30:00Z' }, { startAt: 'x' }, { endAt: '2026-12-28' }]) {
    assert.throws(() => blockInput({ ...base, ...patch }, true), code('BLOCK_TIME_INVALID'));
  }
  for (const patch of [{ spaceIds: [] }, { spaceIds: [s1, s1] }, { spaceIds: ['x'] }, { spaceIds: Array.from({ length: 201 }, (_, n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`) },
    { cancelReservationIds: [s1, s1] }, { cancelReservationIds: undefined }, { extra: 1 }, { buildingId: 'x' }]) {
    assert.throws(() => blockInput({ ...base, ...patch }, true), code('BLOCK_INPUT_INVALID'));
  }
  assert.throws(() => blockInput({ ...base, reason: ' ' }, true), code('BLOCK_REASON_INVALID'));
  assert.deepEqual(blockInput({ buildingId: b, spaceIds: [s1], startAt: base.startAt, endAt: base.endAt }, false).spaceIds, [s1]);
  assert.throws(() => blockInput({ ...base }, false), code('BLOCK_INPUT_INVALID'));
});

test('B4 start must not be in the past; conflict set comparison is exact', () => {
  const at = new Date('2026-12-27T01:00:00Z');
  assert.equal(blockStartAllowed(at, at), true);
  assert.equal(blockStartAllowed(new Date(at.getTime() - 1), at), false);
  assert.equal(sameIdSet([s1, s2], [s2, s1]), true);
  assert.equal(sameIdSet([s1], [s1, s2]), false);
  assert.equal(sameIdSet([s1, s2], [s1]), false);
  assert.equal(sameIdSet([], []), true);
});

test('B4 operator item: minimum fields, PRIVATE and consultation titles are null, editableByAdmin follows endAt', () => {
  const row = (visibility: string, type: string, status = 'CONFIRMED') => ({
    id: s1, version: 3, startAt: new Date('2026-12-27T00:00:00Z'), endAt: new Date('2026-12-27T02:00:00Z'), status, visibility, title: 'Secret',
    cancelledAt: null, cancelSource: null, organizer: { name: '홍', status: 'SUSPENDED' },
    space: { id: s2, name: 'R', type, floor: { id: b, name: '1F' } }
  });
  const nowAt = new Date('2026-12-27T01:00:00Z');
  const publicItem = adminReservationItem(row('PUBLIC', 'MEETING_ROOM'), nowAt);
  assert.equal(publicItem.title, 'Secret');
  assert.equal(publicItem.editableByAdmin, true);
  assert.deepEqual(publicItem.organizer, { name: '홍', suspended: true });
  for (const hidden of [row('PRIVATE', 'MEETING_ROOM'), row('PUBLIC', 'CONSULTATION_ROOM'), row('PRIVATE', 'CONSULTATION_ROOM')]) {
    const item = adminReservationItem(hidden, nowAt);
    assert.equal(Object.hasOwn(item, 'title'), true);
    assert.equal(item.title, null);
    for (const key of ['description', 'participants', 'guests', 'cancelReason']) assert.equal(Object.hasOwn(item, key), false);
  }
  assert.equal(adminReservationItem(row('PUBLIC', 'MEETING_ROOM'), new Date('2026-12-27T02:00:00Z')).editableByAdmin, false);
  assert.equal(adminCanCancel({ status: 'CANCELLED', endAt: new Date('2027-01-01') }, nowAt), false);
});

test('B4 cancel reason visibility by source', () => {
  assert.equal(cancelReasonVisible('ADMIN', false), true);
  assert.equal(cancelReasonVisible('BLOCK', false), true);
  assert.equal(cancelReasonVisible('SELF', false), false);
  assert.equal(cancelReasonVisible('SELF', true), true);
  assert.equal(cancelReasonVisible(null, false), false);
});
