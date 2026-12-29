import test from 'node:test';
import assert from 'node:assert/strict';
import { parseParticipants, searchParticipants, participantMessage } from '../src/features/buildings/member-participants.ts';
import { ReservationRequest, reservationMessage } from '../src/features/buildings/reservation.ts';
import { AuthError } from '../src/features/auth/session.ts';

const a = 'aaaaaaaa-1111-4111-8111-111111111111';
const b = 'bbbbbbbb-1111-4111-8111-111111111111';
const member = { id: a, name: '합성 회원', department: null };

test('F27 strict minimal DTO, null department, paging boundary and malformed data', () => {
  assert.deepEqual(parseParticipants({ items: [member], nextOffset: null }, 0).items, [member]);
  for (const value of [
    { items: [member], nextOffset: 20 },
    { items: [{ ...member, email: 'private' }], nextOffset: null },
    { items: [member, member], nextOffset: null },
    { items: [{ ...member, department: 1 }], nextOffset: null },
    { items: [{ ...member, id: 'bad' }], nextOffset: null },
    { items: [], nextOffset: 1020 },
    { items: [], nextOffset: null, count: 0 },
  ]) assert.throws(() => parseParticipants(value, 1000));
  const items = Array.from({ length: 20 }, (_, i) => ({ ...member, id: `aaaaaaaa-1111-4111-8111-${String(i).padStart(12, '0')}` }));
  assert.equal(parseParticipants({ items, nextOffset: 1000 }, 980).nextOffset, 1000);
  assert.throws(() => parseParticipants({ items, nextOffset: 1020 }, 1000));
});

test('F27 POST search trims body, supplies CSRF and abort, never sends query in URL', async () => {
  const controller = new AbortController();
  const signal = controller.signal;
  await searchParticipants(' 합성 ', 20, 'csrf', signal, async (path, init) => {
    assert.equal(path, '/api/reservation-participants/search');
    assert.deepEqual(JSON.parse(String(init.body)), { query: '합성', offset: 20 });
    assert.equal(new Headers(init.headers).get('X-CSRF-Token'), 'csrf');
    assert.equal(init.method, 'POST');
    assert.equal(init.signal?.aborted, false);
    controller.abort();
    assert.equal(init.signal?.aborted, true);
    assert.equal(init.cache, 'no-store');
    assert.equal(init.credentials, 'same-origin');
    return new Response(JSON.stringify({ items: [], nextOffset: null }));
  });
  for (const [query, offset] of [['', 0], ['x'.repeat(101), 0], ['x', -1], ['x', 1001], ['x', .5]] as const) {
    await assert.rejects(searchParticipants(query, offset, 'csrf', signal, async () => { throw new Error('must not fetch'); }));
  }
});

test('F27 normalized ID set preserves omitted/empty keys and lost response replay', async () => {
  const request = new ReservationRequest();
  const input = { title: '합성', startAt: '2030-01-01T00:00:00Z', endAt: '2030-01-01T00:30:00Z' };
  const calls: RequestInit[] = [];
  const transport = async (_path: string, init: RequestInit) => {
    calls.push(init);
    throw new TypeError('response lost');
  };
  await assert.rejects(request.send(a, input, 'csrf', transport));
  assert.equal(request.matches(a, { ...input, memberParticipantIds: [] }), true);
  await assert.rejects(request.send(a, { ...input, memberParticipantIds: [] }, 'csrf', transport));
  assert.equal(new Headers(calls[0]!.headers).get('Idempotency-Key'), new Headers(calls[1]!.headers).get('Idempotency-Key'));
  await assert.rejects(request.send(a, { ...input, memberParticipantIds: [b, a.toUpperCase()] }, 'csrf', transport));
  assert.equal(request.matches(a, { ...input, memberParticipantIds: [a, b] }), true);
  await assert.rejects(request.send(a, { ...input, memberParticipantIds: [a, b] }, 'csrf', transport));
  assert.equal(calls[2]!.body, calls[3]!.body);
  assert.equal(new Headers(calls[2]!.headers).get('Idempotency-Key'), new Headers(calls[3]!.headers).get('Idempotency-Key'));
  assert.equal(request.matches(a, { ...input, memberParticipantIds: [a] }), false);
});

test('F27 participant failures use safe actionable messages', () => {
  for (const code of ['RESERVATION_PARTICIPANTS_INVALID', 'RESERVATION_PARTICIPANTS_UNAVAILABLE', 'RESERVATION_CAPACITY_EXCEEDED']) {
    assert.equal(reservationMessage(new AuthError(400, code)).field, 'participants');
  }
  assert.match(participantMessage(new AuthError(429, 'RATE_LIMITED')), /잠시 후/);
  assert.doesNotMatch(participantMessage(new Error('private')), /private/);
});
