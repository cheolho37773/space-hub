import assert from 'node:assert/strict';
import test from 'node:test';
import { reservationInput, reservationKey, reservationDates, validateReservation } from '../src/modules/reservations/reservation-policy.js';
import { fullWeek, type OperatingSnapshot } from '../src/modules/buildings/operating-policy.js';
import { reservationDatabaseError } from '../src/modules/reservations/reservation.service.js';
import { AuthError } from '../src/modules/auth/auth-security.js';
const now = Date.parse('2026-12-04T09:00:00+09:00');
const snapshot = (): OperatingSnapshot => ({ active: true, building: { windows: fullWeek(), closures: [] }, space: null });
const input = (startAt = '2026-12-04T10:00:00+09:00', endAt = '2026-12-04T10:30:00+09:00') => reservationInput({ title: '  meeting  ', startAt, endAt });
function code(expected: string, work: () => unknown) {
  assert.throws(work, (error: unknown) => error instanceof AuthError && error.getResponse() !== undefined
    && (error.getResponse() as { code: string }).code === expected);
}
test('F25 strict fields, text limits, offset/calendar and request key validation', () => {
  assert.equal(input().title, 'meeting');
  assert.equal(input().description, null);
  for (const value of [[], { title: 'x', organizerId: 'id' }]) code('RESERVATION_INPUT_INVALID', () => reservationInput(value));
  for (const title of ['', ' ', 'x'.repeat(101), null]) code('RESERVATION_TITLE_INVALID', () => reservationInput({ title }));
  code('RESERVATION_DESCRIPTION_INVALID', () => reservationInput({ title: 'x', description: 'x'.repeat(1001) }));
  for (const start of ['2026-12-04T10:00:00', '2026-02-30T10:00:00+09:00', '2026-12-04T24:00:00+09:00']) code('RESERVATION_TIME_INVALID', () => input(start));
  code('IDEMPOTENCY_KEY_INVALID', () => reservationKey('invalid'));
  assert.equal(reservationKey('9A000000-0000-4000-8000-000000000001'), '9a000000-0000-4000-8000-000000000001');
});
test('F25 half-hour duration, past and inclusive +30 start-date boundaries', () => {
  for (const minute of [30, 60, 90, 120]) {
    const row = input();
    row.endAt = new Date(row.startAt.getTime() + minute * 60000);
    validateReservation(row, snapshot(), 1, now);
  }
  for (const [start, end, expected] of [
    ['10:15:00', '10:45:00', 'RESERVATION_TIME_ALIGNMENT'],
    ['10:00:01', '10:30:01', 'RESERVATION_TIME_ALIGNMENT'],
    ['10:00:00', '12:30:00', 'RESERVATION_DURATION_INVALID'],
    ['10:00:00', '10:00:00', 'RESERVATION_DURATION_INVALID'],
    ['08:30:00', '09:00:00', 'RESERVATION_START_PAST']
  ]) code(expected!, () => validateReservation(input('2026-12-04T' + start + '+09:00', '2026-12-04T' + end + '+09:00'), snapshot(), 1, now));
  validateReservation(input('2027-01-03T23:30:00+09:00', '2027-01-04T00:30:00+09:00'), snapshot(), 1, now);
  code('RESERVATION_DATE_OUT_OF_RANGE', () => validateReservation(input('2027-01-04T00:00:00+09:00', '2027-01-04T00:30:00+09:00'), snapshot(), 1, now));
  code('RESERVATION_CAPACITY_EXCEEDED', () => validateReservation(input(), snapshot(), 0, now));
});
test('F25 cross-midnight checks both dates and exclusive midnight only checks occupied day', () => {
  const row = input('2026-12-04T23:30:00+09:00', '2026-12-05T00:30:00+09:00');
  assert.deepEqual(reservationDates(row), ['2026-12-04', '2026-12-05']);
  const closed = snapshot();
  closed.building.closures.push('2026-12-05');
  code('RESERVATION_OUTSIDE_OPERATING_HOURS', () => validateReservation(row, closed, 1, now));
  row.endAt = new Date('2026-12-05T00:00:00+09:00');
  assert.deepEqual(reservationDates(row), ['2026-12-04']);
  validateReservation(row, closed, 1, now);
  const restricted = snapshot();
  restricted.floor = { mode: 'WEEKLY', windows: [], closures: [] };
  code('RESERVATION_OUTSIDE_OPERATING_HOURS', () => validateReservation(input(), restricted, 1, now));
});
test('F25 database error mapping conceals raw details while retaining conflict and auth codes', () => {
  code('SPACE_TIME_CONFLICT', () => reservationDatabaseError({ code: 'P2004', meta: { driverAdapterError: { cause: { originalCode: '23P01' } } } }));
  code('RESERVATION_TEMPORARILY_UNAVAILABLE', () => reservationDatabaseError({ code: 'P2010', meta: { code: '55P03' } }));
  code('SESSION_INVALID', () => reservationDatabaseError(new AuthError('SESSION_INVALID', 401)));
});
