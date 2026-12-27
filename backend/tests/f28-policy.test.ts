import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { guestParticipants } from '../src/modules/reservations/participant-policy.js';
import { fullParticipants, reservationAccess } from '../src/modules/reservations/reservation-detail-policy.js';
import { reservationFingerprint, reservationInput, validateReservation } from '../src/modules/reservations/reservation-policy.js';
import { AuthError } from '../src/modules/auth/auth-security.js';

const a = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const source = { title: 'Team', startAt: '2026-12-25T01:00:00Z', endAt: '2026-12-25T01:30:00Z' };
const invalid = (error: unknown) => error instanceof AuthError && error.code === 'RESERVATION_PARTICIPANTS_INVALID';
const fp = (guests?: unknown) => reservationFingerprint(a, reservationInput({ ...source, guestParticipants: guests }));

test('F28 name/affiliation length, control characters, keys and count bounds', () => {
  assert.deepEqual(guestParticipants([{ name: ' 김 ', affiliation: '  ' }]), [{ name: '김', affiliation: null }]);
  assert.deepEqual(guestParticipants([{ name: 'x'.repeat(50), affiliation: 'y'.repeat(50) }]).length, 1);
  assert.deepEqual(guestParticipants([{ name: '😀'.repeat(50) }])[0].affiliation, null);
  assert.deepEqual(guestParticipants(undefined), []);
  assert.equal(guestParticipants(Array.from({ length: 50 }, () => ({ name: 'n' }))).length, 50);
  const bad: unknown[] = [
    [{ name: '' }], [{ name: '   ' }], [{ name: 'x'.repeat(51) }], [{ name: 'a'.repeat(1), affiliation: 'y'.repeat(51) }],
    [{ name: 'a\nb' }], [{ name: 'a\u0085' }], [{ name: 'a\u007f' }], [{ name: 'ok', affiliation: 'a\u0000' }],
    [{ name: 'a', email: 'a@b.c' }], [{ name: 1 }], [{}], ['x'], [null], 'x', {},
    Array.from({ length: 51 }, () => ({ name: 'n' }))
  ];
  for (const value of bad) assert.throws(() => guestParticipants(value), invalid);
});

test('F28 capacity counts organizer, members and guests', () => {
  const input = reservationInput({ ...source, memberParticipantIds: [a.replace('aaaaaaaa', 'bbbbbbbb')], guestParticipants: [{ name: 'g' }] });
  const snapshot = { } as never;
  assert.throws(() => validateReservation(input, snapshot, 2, Date.parse('2026-12-24T00:00:00Z')),
    (error: unknown) => error instanceof AuthError && error.code === 'RESERVATION_CAPACITY_EXCEEDED');
});

test('F28 fingerprint: unchanged when absent, order-insensitive, duplicates kept', () => {
  const input = reservationInput(source);
  const old = createHash('sha256').update(JSON.stringify([a, 'Team', null, input.startAt.toISOString(), input.endAt.toISOString()])).digest('hex');
  assert.equal(fp(), old);
  assert.equal(fp([]), old);
  const x = { name: 'A', affiliation: 'S' }, y = { name: 'B' };
  assert.equal(fp([x, y]), fp([y, x]));
  assert.notEqual(fp([x]), old);
  assert.notEqual(fp([x]), fp([x, x]));
  assert.notEqual(fp([x]), fp([{ name: 'A' }]));
});

test('F28 FULL participants order MEMBER then GUEST; access ignores GUEST', () => {
  const rows = [
    { id: '3', kind: 'GUEST', displayName: 'G1', affiliation: null, member: null },
    { id: '1', kind: 'GUEST', displayName: 'G1', affiliation: 'B', member: null },
    { id: '0', kind: 'GUEST', displayName: 'G1', affiliation: 'A', member: null },
    { id: '2', kind: 'GUEST', displayName: 'G1', affiliation: null, member: null },
    { kind: 'MEMBER', displayName: null, affiliation: null, member: { name: 'M1', status: 'ACTIVE' } },
    { id: '4', kind: 'GUEST', displayName: 'G0', affiliation: 'S', member: null },
    { kind: 'MEMBER', displayName: null, affiliation: null, member: { name: 'M2', status: 'DELETED' } }
  ];
  assert.deepEqual(fullParticipants(rows), [
    { kind: 'MEMBER', name: 'M1' }, { kind: 'MEMBER', name: '표시할 수 없는 회원' },
    { kind: 'GUEST', name: 'G0', affiliation: 'S' }, { kind: 'GUEST', name: 'G1', affiliation: null },
    { kind: 'GUEST', name: 'G1', affiliation: null }, { kind: 'GUEST', name: 'G1', affiliation: 'A' }, { kind: 'GUEST', name: 'G1', affiliation: 'B' }
  ]);
  const base = { organizerId: 'o', visibility: 'PRIVATE', spaceType: 'MEETING_ROOM' };
  assert.equal(reservationAccess('u', { ...base, participants: [{ memberId: null, kind: 'GUEST' }] }), 'NONE');
  assert.equal(reservationAccess('u', { ...base, visibility: 'PUBLIC', participants: [] }), 'SUMMARY');
  assert.equal(reservationAccess('u', { ...base, participants: [{ memberId: 'u', kind: 'MEMBER' }] }), 'FULL');
});
