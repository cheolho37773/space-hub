import test from 'node:test';
import assert from 'node:assert/strict';
import { dayStart, intervalLabel, layoutBusy, outsideRanges, parseTimetable, timetableParams } from '../src/features/buildings/timetable.ts';
import { filtersFrom } from '../src/features/buildings/discovery.ts';
const date = '2026-12-04';
const range = (start: string, end: string) => ({ startAt: date+'T'+start+':00+09:00', endAt: date+'T'+end+':00+09:00' });
test('F24 adjacent cards do not share a lane; overlapping cards share consistent lane count', () => {
  const rows = layoutBusy([{ ...range('09:00','10:00'), kind: 'RESERVED' }, { ...range('09:30','10:30'), kind: 'BLOCKED' }, { ...range('10:30','11:00'), kind: 'RESERVED' }]);
  assert.deepEqual(rows.map(row => [row.lane, row.lanes]), [[0,2],[1,2],[0,1]]);
  assert.equal(intervalLabel({ startAt: new Date(dayStart(date)).toISOString(), endAt: new Date(dayStart(date)+86400000).toISOString() }, date), '00:00~24:00');
});
test('F24 mobile outside intervals and full-day URL parameters retain metadata filters', () => {
  const outside = outsideRanges([range('09:05','18:00')], date);
  assert.equal(outside.length, 2); assert.equal(intervalLabel(outside[0]!, date), '00:00~09:05');
  const params = timetableParams(filtersFrom(new URLSearchParams('date='+date+'&capacity=4&start=09%3A00&end=10%3A00')));
  assert.equal(params.get('capacity'),'4'); assert.equal(params.has('start'),false); assert.equal(params.has('end'),false);
});
test('F24 response rejects invalid date, private top-level data and malformed intervals', () => {
  const page = { date, timeZone: 'Asia/Seoul', asOf: new Date().toISOString(), items: [], nextCursor: null };
  assert.equal(parseTimetable(page, 'unused').items.length,0);
  for (const input of [{ ...page, date: '2026-02-29' }, { ...page, organizerId: 'private' }, { ...page, nextCursor: false }]) assert.throws(() => parseTimetable(input,'unused'));
});
