import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dayStart, type BusyRange, type TimetableRow } from '../src/features/buildings/timetable.ts';
import { hoursLabel, operatorToday, waitingLabel } from '../src/features/home/operator-home.ts';
import { loadWaiting } from '../src/features/membership/review.ts';

const date = '2030-01-02';
const at = (minute: number) => new Date(dayStart(date) + minute * 60_000).toISOString();
const row = (id: string, busy: [number, number, BusyRange['kind']?][]) => ({
  space: { id, name: id, buildingId: 'b', buildingName: '본관', floorName: '1층' },
  operatingIntervals: [{ startAt: at(480), endAt: at(1320) }], unoccupiedIntervals: [],
  busyIntervals: busy.map(([from, to, kind = 'RESERVED']) => ({ startAt: at(from), endAt: at(to), kind }))
}) as unknown as TimetableRow;

test('today lists open blocks, coming reservations and the busiest spaces', () => {
  const rows = [row('a', [[540, 600], [780, 840]]), row('b', [[600, 780], [1020, 1140, 'BLOCKED']]), row('c', [[480, 540, 'BLOCKED']]), row('d', [])];
  const today = operatorToday(rows, dayStart(date) + 620 * 60_000);

  assert.deepEqual(today.blocks.map(item => item.space.id), ['b']);
  assert.deepEqual(today.coming.map(item => [item.space.id, item.range.startAt]), [['a', at(780)]]);
  assert.deepEqual(today.usage.map(item => [item.space.id, item.booked, item.open]), [['b', 180, 840], ['a', 120, 840]]);
});

test('labels read naturally', () => {
  assert.deepEqual([30, 60, 150, 0].map(hoursLabel), ['30분', '1시간', '2시간 30분', '0분']);
  assert.equal(waitingLabel(2, false), '가입 신청 2건이 기다립니다');
  assert.equal(waitingLabel(20, true), '가입 신청 20건 이상이 기다립니다');
});

test('waiting applications ask for one page and reject a malformed answer', async () => {
  const signal = new AbortController().signal;
  let path = '';
  const page = await loadWaiting(signal, async value => { path = value; return Response.json({ items: [], nextCursor: null }); });

  assert.equal(path, '/api/admin/membership-applications?status=PENDING&limit=20');
  assert.deepEqual(page, { items: [], nextCursor: null });
  await assert.rejects(loadWaiting(signal, async () => Response.json({ items: [{ id: 'x' }], nextCursor: null })));
});
