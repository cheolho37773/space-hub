import assert from 'node:assert/strict';
import test from 'node:test';
import { AuthError } from '../src/modules/auth/auth-security.js';
import {
  decodeCursor, encodeCursor, myReservationsOrder, myReservationsPage, myReservationsQuery, myReservationsWhere
} from '../src/modules/reservations/my-reservations-policy.js';

const me = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const other = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const now = new Date('2026-12-27T01:00:00Z');
const bad = (error: unknown) => error instanceof AuthError && error.code === 'MY_RESERVATIONS_INPUT_INVALID';
const row = (n: number, organizerId = me, status = 'CONFIRMED', startAt = new Date(now.getTime() + n * 3600_000)) => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, title: n % 2 ? null : 'T', startAt, endAt: new Date(startAt.getTime() + 1800_000),
  status, organizerId,
  space: { id: 's', name: 'S', type: 'MEETING_ROOM', floor: { id: 'f', name: 'F', building: { id: 'b', name: 'B' } } }
});

test('B3 input defaults and validation', () => {
  assert.deepEqual(myReservationsQuery({}), { scope: 'upcoming', role: 'all', cursor: null });
  assert.equal(myReservationsQuery({ scope: 'past', role: 'participant' }).scope, 'past');
  for (const q of [{ x: '1' }, { scope: 'all' }, { role: 'ORGANIZER' }, { scope: ['past'] }, { cursor: 'zz' }, { cursor: '' }, { scope: '' }])
    assert.throws(() => myReservationsQuery(q), bad);
});

test('B3 cursor round trip and rejects forged values', () => {
  const r = row(3);
  const c = encodeCursor(r);
  assert.deepEqual(decodeCursor(c), { startAt: r.startAt, id: r.id });
  assert.equal(myReservationsQuery({ cursor: c }).cursor?.id, r.id);
  for (const v of ['!!', Buffer.from('1.notuuid').toString('base64url'), Buffer.from(`abc.${r.id}`).toString('base64url')])
    assert.throws(() => decodeCursor(v), bad);
});

test('B3 scope conditions, ordering and keyset direction', () => {
  const up = myReservationsWhere(myReservationsQuery({}), me, now);
  assert.deepEqual(up.AND[1], { status: 'CONFIRMED', endAt: { gt: now } });
  assert.deepEqual(myReservationsWhere(myReservationsQuery({ scope: 'past' }), me, now).AND[1], { status: 'CONFIRMED', endAt: { lte: now } });
  assert.deepEqual(myReservationsWhere(myReservationsQuery({ scope: 'cancelled' }), me, now).AND[1], { status: 'CANCELLED' });
  assert.deepEqual(myReservationsOrder('upcoming'), [{ startAt: 'asc' }, { id: 'asc' }]);
  assert.deepEqual(myReservationsOrder('past'), [{ startAt: 'desc' }, { id: 'desc' }]);
  const cursor = encodeCursor(row(1));
  assert.ok(JSON.stringify(myReservationsWhere(myReservationsQuery({ cursor }), me, now)).includes('"gt"'));
  assert.ok(JSON.stringify(myReservationsWhere(myReservationsQuery({ scope: 'past', cursor }), me, now).AND[2]).includes('"lt"'));
});

test('B3 target: MEMBER participants and organizer only, role filters', () => {
  const all = myReservationsWhere(myReservationsQuery({}), me, now).AND[0] as { OR: unknown[] };
  assert.deepEqual(all.OR, [{ organizerId: me }, { participants: { some: { kind: 'MEMBER', memberId: me } } }]);
  assert.deepEqual(myReservationsWhere(myReservationsQuery({ role: 'organizer' }), me, now).AND[0], { organizerId: me });
  assert.deepEqual(myReservationsWhere(myReservationsQuery({ role: 'participant' }), me, now).AND[0],
    { organizerId: { not: me }, participants: { some: { kind: 'MEMBER', memberId: me } } });
});

test('B3 item fields, role, editable, no forbidden fields', () => {
  const future = row(2), mine = row(4, me, 'CANCELLED'), theirs = row(5, other), started = row(6, me, 'CONFIRMED', new Date(now.getTime() - 1800_000));
  const { items, nextCursor } = myReservationsPage([future, mine, theirs, started], me, now);
  assert.equal(nextCursor, null);
  assert.deepEqual(items.map(i => [i.role, i.editable]), [['ORGANIZER', true], ['ORGANIZER', false], ['PARTICIPANT', false], ['ORGANIZER', false]]);
  assert.deepEqual(Object.keys(items[0]).sort(), ['building', 'editable', 'endAt', 'floor', 'id', 'role', 'space', 'startAt', 'status', 'title'].sort());
  assert.equal(items[2].title, null);
  assert.equal(items[0].startAt, future.startAt.toISOString());
});

test('B3 pagination: 21st row yields cursor of 20th', () => {
  const rows = Array.from({ length: 21 }, (_, i) => row(i + 1));
  const page = myReservationsPage(rows, me, now);
  assert.equal(page.items.length, 20);
  assert.deepEqual(decodeCursor(page.nextCursor!), { startAt: rows[19].startAt, id: rows[19].id });
  assert.equal(myReservationsPage(rows.slice(0, 20), me, now).nextCursor, null);
});
