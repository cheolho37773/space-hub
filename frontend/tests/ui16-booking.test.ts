import assert from 'node:assert/strict';
import { test } from 'node:test';
import { axisPercent, busyLabel, dayAxis, findSpaces, freeUntil, isFree, nearestStart, phoneItems, readable, searchStarts, sortRows, validDate } from '../src/features/booking/booking.ts';
import { addDays } from '../src/features/buildings/reservation.ts';
import { dayStart, type BusyRange, type TimetableRow, type TimeRange } from '../src/features/buildings/timetable.ts';

const date = '2030-01-02';
const before = dayStart(date) - 3_600_000;
const at = (minute: number, day = date) => new Date(dayStart(day) + minute * 60_000).toISOString();
const range = (from: number, to: number, day = date): TimeRange => ({ startAt: at(from, day), endAt: at(to, day) });

// Open hours minus entries, the way the server answers.
function row(name: string, open: [number, number][], busy: [number, number, BusyRange['kind']?][] = [], space: object = {}, day = date): TimetableRow {
  const free = open.flatMap(([from, to]) => {
    const parts: TimeRange[] = [];
    let cursor = from;
    for (const [start, end] of busy.filter(item => item[0] < to && item[1] > from)) {
      if (start > cursor) parts.push(range(cursor, start, day));
      cursor = Math.max(cursor, end);
    }
    return cursor < to ? [...parts, range(cursor, to, day)] : parts;
  });
  return {
    space: { id: name, name, buildingId: 'b', buildingName: '본관', floorId: 'f', floorName: '1층', type: 'MEETING_ROOM', capacity: 6, guide: null, amenities: [], ...space },
    operatingIntervals: open.map(([from, to]) => range(from, to, day)),
    busyIntervals: busy.map(([from, to, kind = 'RESERVED']) => ({ ...range(from, to, day), kind })),
    unoccupiedIntervals: free
  } as unknown as TimetableRow;
}
const query = { start: 780, duration: 60, capacity: 1, type: '', amenities: [] as string[] };

test('a stay is free only when all of it is open and empty', () => {
  const room = row('a', [[480, 1320]], [[780, 840], [1020, 1080, 'BLOCKED']]);

  assert.equal(isFree(room, date, 720, 60, before), true);
  assert.equal(isFree(room, date, 720, 90, before), false);
  assert.equal(isFree(room, date, 840, 120, before), true);
  assert.equal(isFree(room, date, 990, 60, before), false);
  assert.equal(isFree(room, date, 1290, 30, before), true);
  assert.equal(isFree(room, date, 1290, 60, before), false);
  assert.equal(isFree(room, date, 720, 30, dayStart(date) + 721 * 60_000), false);
});

test('a stay over midnight needs the next day, and booking ends 30 days ahead', () => {
  const night = row('a', [[0, 1440]]);
  const next = row('a', [[0, 1440]], [[30, 60]], {}, addDays(date, 1));

  assert.equal(isFree(night, date, 1410, 60, before), false);
  assert.equal(isFree(night, date, 1410, 60, before, next), true);
  assert.equal(isFree(night, date, 1410, 90, before, next), false);

  const far = addDays(date, 30), tooFar = addDays(date, 31), now = dayStart(date);
  assert.equal(isFree(row('a', [[480, 1320]], [], {}, far), far, 600, 30, now), true);
  assert.equal(isFree(row('a', [[480, 1320]], [], {}, tooFar), tooFar, 600, 30, now), false);
});

test('search lists only empty spaces and offers the closest other time for the rest', () => {
  const taken = row('taken', [[480, 1320]], [[750, 840]]);
  const blocked = row('blocked', [[480, 1320]], [[780, 900, 'BLOCKED']]);
  const free = row('free', [[480, 1320]], [[840, 900]]);
  const closed = row('closed', []);
  const result = findSpaces([taken, blocked, free, closed], date, query, before);

  assert.deepEqual(result.open.map(item => item.space.id), ['free']);
  assert.deepEqual(result.near.map(item => [item.row.space.id, item.start]), [['taken', 840], ['blocked', 720]]);
  assert.equal(nearestStart(closed, date, 780, 60, before), null);
  // The same distance on both sides prefers the later time.
  assert.equal(nearestStart(row('x', [[480, 1320]], [[780, 810]]), date, 780, 30, before), 810);
});

test('search keeps size, type and every chosen amenity', () => {
  const rows = [
    row('big', [[480, 1320]], [], { capacity: 12, amenities: [{ code: 'MONITOR' }, { code: 'WHITEBOARD' }] }),
    row('small', [[480, 1320]], [], { capacity: 2, amenities: [{ code: 'MONITOR' }] }),
    row('talk', [[480, 1320]], [], { type: 'CONSULTATION_ROOM' })
  ];
  const ids = (changes: object) => findSpaces(rows, date, { ...query, ...changes }, before).open.map(item => item.space.id);

  assert.deepEqual(ids({ capacity: 6 }), ['big', 'talk']);
  assert.deepEqual(ids({ type: 'CONSULTATION_ROOM' }), ['talk']);
  assert.deepEqual(ids({ amenities: ['MONITOR'] }), ['big', 'small']);
  assert.deepEqual(ids({ amenities: ['MONITOR', 'WHITEBOARD'] }), ['big']);
});

test('search starts stay ahead of now and end by midnight', () => {
  const starts = searchStarts(date, 120, dayStart(date) + 1201 * 60_000);
  assert.deepEqual(starts, [1230, 1260, 1290, 1320]);
  assert.equal(searchStarts(date, 30, before).length, 48);
});

test('empty time ends at the next entry or at closing', () => {
  const room = row('a', [[480, 1320]], [[780, 840]]);
  assert.deepEqual(freeUntil(room, date, 600), { minute: 780, booked: true });
  assert.deepEqual(freeUntil(room, date, 900), { minute: 1320, booked: false });
  assert.equal(freeUntil(room, date, 800), null);
});

test('the axis holds all opening hours and entries on whole hours', () => {
  assert.deepEqual(dayAxis([row('a', [[510, 1290]]), row('b', [[540, 1080]])], date), { start: 480, end: 1320 });
  assert.deepEqual(dayAxis([row('a', [[540, 1080]], [[1080, 1170]])], date), { start: 540, end: 1200 });
  assert.deepEqual(dayAxis([row('a', [])], date), { start: 480, end: 1320 });
  assert.equal(axisPercent(900, { start: 480, end: 1320 }), '50%');
  assert.equal(axisPercent(60, { start: 480, end: 1320 }), '0%');
});

test('spaces are ordered by building, floor and name', () => {
  const rows = [['c', '2층', '나'], ['b', '지하 1층', '가'], ['a', '10층', '가'], ['d', '2층', '가 10'], ['e', '2층', '가 2']]
    .map(([id, floorName, name]) => row(id!, [], [], { id, floorName, name }));
  assert.deepEqual(sortRows(rows).map(item => item.space.id), ['b', 'e', 'd', 'c', 'a']);
});

test('the phone list mixes free times and entries in order, without the past', () => {
  const room = row('a', [[540, 780]], [[540, 600], [660, 720]]);
  const items = phoneItems(room, date, dayStart(date) + 615 * 60_000);
  assert.deepEqual(items.map(item => [item.kind, item.minute]), [['slot', 630], ['busy', 660], ['slot', 720], ['slot', 750]]);
});

test('only my entries are called mine and only permitted ones open', () => {
  const entry = (extra: object) => ({ ...range(540, 600), kind: 'RESERVED', ...extra }) as BusyRange;
  assert.equal(busyLabel(entry({ detailAccess: 'FULL', reservationId: 'x' })), '내 예약');
  assert.equal(busyLabel(entry({ detailAccess: 'SUMMARY', reservationId: 'x' })), '예약됨');
  assert.equal(busyLabel(entry({ kind: 'BLOCKED' })), '점검·공사');
  assert.deepEqual([readable(entry({ detailAccess: 'SUMMARY', reservationId: 'x' })), readable(entry({ detailAccess: 'NONE' })), readable(entry({ kind: 'BLOCKED' }))], [true, false, false]);
});

test('only real calendar dates are accepted from the address', () => {
  assert.deepEqual(['2030-02-28', '2030-02-29', '2030-2-1', '', null].map(validDate), ['2030-02-28', null, null, null, null]);
});
