import test from 'node:test';
import assert from 'node:assert/strict';
import { guestLabel, guestsForRequest, hasSameName, normalizeGuest } from '../src/features/buildings/guest-participants.ts';
import { ReservationRequest } from '../src/features/buildings/reservation.ts';
import { parseReservationDetail } from '../src/features/buildings/reservation-detail.ts';

const base = { title: '합성', startAt: '2030-01-01T01:00:00.000Z', endAt: '2030-01-01T01:30:00.000Z' };
const ok = { reservationId: 'aaaaaaaa-1111-4111-8111-111111111111', spaceId: 's', startAt: base.startAt, endAt: base.endAt, status: 'CONFIRMED', version: 1, warnings: [], replayed: false };

async function body(input: Parameters<ReservationRequest['send']>[1]) {
  let sent = '';
  await new ReservationRequest().send('s', input, 'csrf', async (_path, init) => {
    sent = String(init.body);
    return new Response(JSON.stringify(ok), { status: 201 });
  });
  return sent;
}

test('B1 guest input normalizes and rejects invalid values', () => {
  assert.deepEqual(normalizeGuest(' 홍길동 ', ' '), { guest: { name: '홍길동', affiliation: null } });
  assert.ok('guest' in normalizeGuest('a'.repeat(50), 'b'.repeat(50)));
  for (const [n, a] of [['', ''], ['  ', ''], ['a'.repeat(51), ''], ['a', 'b'.repeat(51)], ['a\nb', ''], ['a', 'x\u0007']]) {
    assert.ok('error' in normalizeGuest(n, a), `${n}|${a}`);
  }
  assert.equal(guestLabel({ name: '가', affiliation: '나' }), '가 (나)');
  assert.equal(hasSameName(' 가 ', ['나', '가']), true);
  assert.equal(hasSameName('다', ['나', '가']), false);
});

test('B1 payload omits empty guest key and sorts guests while keeping duplicates', async () => {
  assert.equal(await body({ ...base, guestParticipants: [] }), await body(base));
  assert.ok(!(await body(base)).includes('guestParticipants'));
  const a = { name: '나', affiliation: null };
  const b = { name: '가', affiliation: '팀' };
  const first = JSON.parse(await body({ ...base, guestParticipants: [a, b, b] }));
  assert.deepEqual(first.guestParticipants, [b, b, a]);
  assert.deepEqual(guestsForRequest([a, b]), [b, a]);
  assert.ok(!JSON.stringify(first).includes('email'));
});

const common = {
  id: 'aaaaaaaa-1111-4111-8111-111111111111', version: 1, status: 'CONFIRMED', startAt: base.startAt, endAt: base.endAt, title: 't',
  space: { id: 'bbbbbbbb-1111-4111-8111-111111111111', name: 's', type: 'MEETING_ROOM', buildingId: 'cccccccc-1111-4111-8111-111111111111', buildingName: 'b', floorId: 'dddddddd-1111-4111-8111-111111111111', floorName: 'f' },
  organizer: { name: 'o' }, access: 'FULL', description: null, editable: false, cancelledAt: null,
};

test('B1 detail parses kinds and legacy name-only participants strictly', () => {
  const id = common.id;
  for (const participants of [
    [{ name: '옛' }],
    [{ kind: 'MEMBER', name: '회원' }, { kind: 'GUEST', name: '손님', affiliation: null }, { kind: 'GUEST', name: '손님', affiliation: '팀' }],
  ]) assert.doesNotThrow(() => parseReservationDetail({ ...common, participants }, id));
  for (const participants of [
    [{ kind: 'GUEST', name: '손님' }],
    [{ kind: 'GUEST', name: '손님', affiliation: null, email: 'x' }],
    [{ kind: 'OTHER', name: 'x' }],
    [{ kind: 'MEMBER', name: 'x', affiliation: null }],
  ]) assert.throws(() => parseReservationDetail({ ...common, participants }, id));
});
