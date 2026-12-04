import test from 'node:test';
import assert from 'node:assert/strict';
import { AuthError, type AuthTransport } from '../src/features/auth/session.ts';
import { addDays, atMinute, freeSlots, minuteLabel, operatingCovers, ReservationRequest, reservationMessage } from '../src/features/buildings/reservation.ts';
import type { TimetableRow } from '../src/features/buildings/timetable.ts';

const spaceId = '11111111-1111-4111-8111-111111111111';
const input = { title: ' 합성 예약 ', startAt: '2030-01-01T00:00:00Z', endAt: '2030-01-01T00:30:00Z' };
function response(replayed = false) {
  return new Response(JSON.stringify({ reservationId: '22222222-2222-4222-8222-222222222222', spaceId, startAt: input.startAt, endAt: input.endAt, status: 'CONFIRMED', version: 1, warnings: ['ORGANIZER_TIME_OVERLAP'], replayed }), { status: replayed ? 200 : 201 });
}

test('F25 lost response reuses key and normalized body, changed input receives new key', async () => {
  const calls: RequestInit[] = [];
  const transport: AuthTransport = async (path, init) => {
    assert.equal(path, `/api/spaces/${spaceId}/reservations`);
    calls.push(init);
    if (calls.length === 1) throw new TypeError('response lost');
    return response(calls.length === 2);
  };
  const request = new ReservationRequest();
  await assert.rejects(request.send(spaceId, input, 'csrf', transport));
  assert.equal(request.matches(spaceId, input), true);
  assert.equal(request.matches(spaceId, { ...input, endAt: '2030-01-01T01:00:00Z' }), false);
  assert.equal((await request.send(spaceId, input, 'csrf', transport)).replayed, true);
  await request.send(spaceId, { ...input, title: '다른 제목' }, 'csrf', transport);
  const header = (index: number) => new Headers(calls[index]!.headers);
  assert.equal(header(0).get('Idempotency-Key'), header(1).get('Idempotency-Key'));
  assert.notEqual(header(1).get('Idempotency-Key'), header(2).get('Idempotency-Key'));
  assert.equal(header(0).get('X-CSRF-Token'), 'csrf');
  assert.equal(JSON.parse(String(calls[0]!.body)).title, '합성 예약');
  assert.equal(calls[0]!.body, calls[1]!.body);
  assert.equal(calls[0]!.credentials, 'same-origin');
  assert.equal(calls[0]!.cache, 'no-store');
});

test('F25 response validates strict public shape and replay status', async () => {
  const request = new ReservationRequest();
  await assert.rejects(request.send(spaceId, input, 'csrf', async () => {
    const row = await response().json();
    return new Response(JSON.stringify({ ...row, organizerName: 'private' }), { status: 201 });
  }));
  await assert.rejects(request.send(spaceId, input, 'csrf', async () => new Response(await response(true).text(), { status: 201 })));
});

test('F25 half-hour free slots exclude past, occupied and partial operating intervals', () => {
  const date = '2030-01-01';
  const row = { unoccupiedIntervals: [{ startAt: atMinute(date, 545), endAt: atMinute(date, 630) }] } as TimetableRow;
  assert.deepEqual(freeSlots(row, date, Date.parse(atMinute(date, 571))), [600]);
  assert.deepEqual(freeSlots(row, date, Date.parse(atMinute(date, 540))), [570, 600]);
});

test('F25 Seoul midnight and adjacent daily operating coverage retain actual next date', () => {
  const date = '2030-12-31';
  const row = (start: number, end: number) => ({ operatingIntervals: [{ startAt: atMinute(date, start), endAt: atMinute(date, end) }] }) as TimetableRow;
  assert.equal(addDays(date, 1), '2031-01-01');
  assert.equal(minuteLabel(1470), '00:30');
  assert.equal(atMinute(date, 1440), '2030-12-31T15:00:00.000Z');
  assert.equal(operatingCovers([row(1380, 1440), row(1440, 1500)], Date.parse(atMinute(date, 1410)), Date.parse(atMinute(date, 1470))), true);
  assert.equal(operatingCovers([row(1380, 1440), null], Date.parse(atMinute(date, 1410)), Date.parse(atMinute(date, 1470))), false);
});

test('F25 error mapping attaches safe field errors and does not expose server details', () => {
  assert.equal(reservationMessage(new AuthError(400, 'RESERVATION_TITLE_INVALID')).field, 'title');
  assert.equal(reservationMessage(new AuthError(409, 'SPACE_TIME_CONFLICT')).field, 'time');
  assert.match(reservationMessage(new TypeError('private')).message, /같은 요청 키/);
  assert.doesNotMatch(reservationMessage(new AuthError(500, 'private')).message, /private/);
});


test('F25 entry excludes +31 days while permitting the inclusive +30 day boundary', () => {
  const date = '2030-01-01';
  const row = (day: string) => ({ unoccupiedIntervals: [{ startAt: atMinute(day, 540), endAt: atMinute(day, 570) }] }) as TimetableRow;
  const now = Date.parse(atMinute(date, 0));
  assert.deepEqual(freeSlots(row(addDays(date, 30)), addDays(date, 30), now), [540]);
  assert.deepEqual(freeSlots(row(addDays(date, 31)), addDays(date, 31), now), []);
});
