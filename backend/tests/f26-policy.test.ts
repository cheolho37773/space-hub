import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { reservationAccess, reservationDisplayName } from '../src/modules/reservations/reservation-detail-policy.js';
import { reservationFingerprint, reservationInput, reservationVisibility } from '../src/modules/reservations/reservation-policy.js';
import { timetableIntervals, timetableQuery } from '../src/modules/reservations/timetable-policy.js';
import { fullWeek } from '../src/modules/buildings/operating-policy.js';

const actor = 'actor';
test('F26 ACL matrix never promotes administrator, PRIVATE or consultation visibility', () => {
  for (const visibility of ['PUBLIC', 'PRIVATE']) {
    for (const spaceType of ['MEETING_ROOM', 'CONSULTATION_ROOM']) {
      const base = { visibility, spaceType, organizerId: 'other', participants: [] };
      assert.equal(reservationAccess(actor, base), visibility === 'PUBLIC' && spaceType === 'MEETING_ROOM' ? 'SUMMARY' : 'NONE');
      assert.equal(reservationAccess(actor, { ...base, organizerId: actor }), 'FULL');
      assert.equal(reservationAccess(actor, { ...base, participants: [{ memberId: actor, kind: 'MEMBER' }] }), 'FULL');
      assert.equal(reservationAccess(actor, { ...base, participants: [{ memberId: actor, kind: 'EXTERNAL' }] }), reservationAccess(actor, base));
    }
  }
  assert.deepEqual(reservationDisplayName({ name: 'Hidden', status: 'SUSPENDED' }), { name: '표시할 수 없는 회원' });
  assert.deepEqual(reservationDisplayName({ name: 'Visible', status: 'ACTIVE' }), { name: 'Visible' });
});

test('F26 creation intent is strict, private-compatible and distinguishes true in idempotency', () => {
  const base = { title: 'Meeting', startAt: '2026-12-07T10:00:00+09:00', endAt: '2026-12-07T10:30:00+09:00' };
  const legacy = reservationInput(base), privateInput = reservationInput({ ...base, publicSummary: false });
  const publicInput = reservationInput({ ...base, publicSummary: true });
  const prior = createHash('sha256').update(JSON.stringify(['space', legacy.title, null, legacy.startAt.toISOString(), legacy.endAt.toISOString()])).digest('hex');
  assert.equal(reservationFingerprint('space', legacy), prior);
  assert.equal(reservationFingerprint('space', privateInput), prior);
  assert.notEqual(reservationFingerprint('space', publicInput), prior);
  for (const value of [null, 'true', 1, [], {}]) assert.throws(() => reservationInput({ ...base, publicSummary: value }));
  for (const field of ['visibility', 'organizerId', 'status']) assert.throws(() => reservationInput({ ...base, [field]: 'PUBLIC' }));
  assert.equal(reservationVisibility(true, 'MEETING_ROOM'), 'PUBLIC');
  assert.equal(reservationVisibility(false, 'MEETING_ROOM'), 'PRIVATE');
  assert.equal(reservationVisibility(undefined, 'MEETING_ROOM'), 'PRIVATE');
  assert.equal(reservationVisibility(true, 'CONSULTATION_ROOM'), 'PRIVATE');
});

test('F26 opt-in strict flag and reference clipping/sorting preserve per-reservation IDs', () => {
  assert.equal(timetableQuery({}).detailLinks, false);
  assert.equal(timetableQuery({ detailLinks: '1' }).detailLinks, true);
  for (const detailLinks of ['0', true, ['1'], 1]) assert.throws(() => timetableQuery({ detailLinks }));
  const snapshot = { active: true, building: { windows: fullWeek(), closures: [] }, space: null };
  const time = (value: string) => new Date(value + '+09:00');
  const result = timetableIntervals(snapshot, '2026-12-07', [
    { startAt: time('2026-12-07T10:00:00'), endAt: time('2026-12-07T11:00:00'), kind: 'RESERVED', detailAccess: 'NONE', reservationId: 'must-not-leak' },
    { startAt: time('2026-12-06T23:30:00'), endAt: time('2026-12-07T00:30:00'), kind: 'RESERVED', detailAccess: 'FULL', reservationId: 'original-first' },
    { startAt: time('2026-12-07T00:30:00'), endAt: time('2026-12-07T01:00:00'), kind: 'RESERVED', detailAccess: 'SUMMARY', reservationId: 'adjacent-second' },
    { startAt: time('2026-12-07T11:00:00'), endAt: time('2026-12-07T12:00:00'), kind: 'BLOCKED', detailAccess: 'FULL', reservationId: 'block-must-not-leak' }
  ]);
  assert.deepEqual(result.busyIntervals.map(row => row.reservationId), ['original-first', 'adjacent-second', undefined, undefined]);
  assert.equal(result.busyIntervals[0]!.startAt, time('2026-12-07T00:00:00').toISOString());
  assert.equal(Object.hasOwn(result.busyIntervals[2]!, 'reservationId'), false);
  assert.equal(Object.hasOwn(result.busyIntervals[3]!, 'detailAccess'), false);
});
