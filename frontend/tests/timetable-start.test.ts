import assert from 'node:assert/strict';
import { test } from 'node:test';
import { firstVisibleMinute, type TimetableRow } from '../src/features/buildings/timetable.ts';

const date = '2027-01-15';
const at = (minute: number) => new Date(Date.parse(`${date}T00:00:00+09:00`) + minute * 60_000).toISOString();
const row = (...ranges: [number, number][]) => ({ operatingIntervals: ranges.map(([from, to]) => ({ startAt: at(from), endAt: at(to) })) }) as TimetableRow;
const start = (items: TimetableRow[], now = Date.parse(at(-1440))) => firstVisibleMinute({ date, items }, now);
const today = (minute: number) => Date.parse(at(minute));

const allDay = row([0, 1440]), office = row([540, 1080]), overnight = row([0, 360], [1320, 1440]);

test('another day starts 30 minutes before the earliest opening', () => {
  assert.equal(start([office]), 510);
  assert.equal(start([]), 0);
});

test('a round-the-clock space starts at 07:30 instead of midnight', () => {
  assert.equal(start([allDay]), 450);
  assert.equal(start([allDay, office]), 450);
  assert.equal(start([allDay, row([420, 1080])]), 390);
});

test('a space that is open only at night still shows its early hours', () => {
  assert.equal(start([overnight]), 0);
});

test('today follows the current time and keeps it in view', () => {
  assert.equal(start([office], today(840)), 720);
  assert.equal(start([office], today(545)), 510);
  assert.equal(start([office], today(300)), 510);
  assert.equal(start([allDay], today(60)), 0);
  assert.equal(start([allDay], today(300)), 180);
  assert.equal(start([allDay], today(465)), 450);
});
