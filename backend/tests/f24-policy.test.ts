import assert from 'node:assert/strict';
import test from 'node:test';
import { dayBounds, timetableIntervals, timetableQuery } from '../src/modules/reservations/timetable-policy.js';
import { fullWeek, type OperatingSnapshot } from '../src/modules/buildings/operating-policy.js';
import { deletionImpact } from '../src/modules/buildings/deletion-policy.js';
const snapshot = (): OperatingSnapshot => ({ active: true, building: { windows: fullWeek(), closures: [] }, space: null });
const date = '2026-12-04';
const time = (clock: string) => new Date(date + 'T' + clock + ':00+09:00');
test('F24 KST day bounds, leap date and query rejects range/write-like fields', () => {
  const day = dayBounds(date);
  assert.equal(new Date(day.start).toISOString(), '2026-12-03T15:00:00.000Z');
  assert.equal(day.end - day.start, 86400000);
  assert.equal(dayBounds('2028-02-29').date, '2028-02-29');
  for (const value of ['2026-02-29', '2026-13-01', 'bad']) assert.throws(() => dayBounds(value));
  for (const input of [{ start: '09:00', end: '10:00' }, { status: 'ALL' }, { date: ['2026-12-04'] }]) assert.throws(() => timetableQuery(input));
});
test('F24 adjacent/overlapping booking and block merge, exact minute subtraction and clipping', () => {
  const result = timetableIntervals(snapshot(), date, [
    { startAt: time('09:05'), endAt: time('10:00'), kind: 'RESERVED' },
    { startAt: time('10:00'), endAt: time('11:00'), kind: 'RESERVED' },
    { startAt: time('10:30'), endAt: time('12:00'), kind: 'BLOCKED' },
    { startAt: new Date('2026-12-03T23:30:00+09:00'), endAt: time('00:30'), kind: 'RESERVED' },
    { startAt: time('23:30'), endAt: new Date('2026-12-05T01:00:00+09:00'), kind: 'BLOCKED' }
  ]);
  assert.equal(result.busyIntervals.length, 5);
  assert.deepEqual(result.unoccupiedIntervals.map(row => [row.startAt, row.endAt]), [
    [time('00:30').toISOString(), time('09:05').toISOString()], [time('12:00').toISOString(), time('23:30').toISOString()]
  ]);
  assert.equal(result.busyIntervals[0]!.startAt, new Date(dayBounds(date).start).toISOString());
  assert.equal(result.busyIntervals.at(-1)!.endAt, new Date(dayBounds(date).end).toISOString());
});
test('F24 upper closure hides free time but never hides existing occupied intervals', () => {
  const s = snapshot(); s.building.closures.push(date);
  const result = timetableIntervals(s, date, [{ startAt: time('09:00'), endAt: time('10:00'), kind: 'RESERVED' }]);
  assert.equal(result.operatingIntervals.length, 0); assert.equal(result.unoccupiedIntervals.length, 0); assert.equal(result.busyIntervals.length, 1);
});
test('F24 deletion impact includes all new record kinds in related data', () => {
  const impact = deletionImpact({ buildings: 0, floors: 0, spaces: 1, spaceAmenityLinks: 0, spacePhotos: 0,
    buildingEvents: 0, floorEvents: 0, spaceEvents: 0, reservations: 2, spaceBlocks: 1 });
  assert.equal(impact.reservations, 2); assert.equal(impact.spaceBlocks, 1); assert.equal(impact.hasRelatedData, true);
});
