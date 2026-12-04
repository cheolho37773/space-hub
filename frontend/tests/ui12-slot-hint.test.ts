import test from 'node:test';
import assert from 'node:assert/strict';
import { timetableSlotHint, slotHintPosition } from '../src/features/buildings/timetable-slot-hint.ts';
import { dayStart, type TimetableRow } from '../src/features/buildings/timetable.ts';
const date = '2030-01-02';
const now = Date.parse('2030-01-01T09:00:00+09:00');
const at = (minute: number, day = date) => new Date(dayStart(day) + minute * 60000).toISOString();
const range = (start: number, end: number) => ({ startAt: at(start), endAt: at(end) });
const row = (changes: Partial<TimetableRow> = {}): TimetableRow => ({ space: {} as TimetableRow['space'], operatingIntervals: [range(0, 1440)], busyIntervals: [], unoccupiedIntervals: [range(0, 1440)], ...changes });

test('UI12 available cell exposes only date, full half-hour and query status', () => {
  assert.deepEqual(timetableSlotHint(row(), date, 600, now), { date, time: '10:00~10:30', available: true, status: '예약 가능 · 조회 기준' });
  assert.ok(!JSON.stringify(timetableSlotHint(row(), date, 600, now)).includes('한국 시간'));
});
test('UI12 past and inclusive thirty-day start boundary use Korean date', () => {
  assert.equal(timetableSlotHint(row(), '2030-01-01', 480, now).status, '예약 불가 · 지난 시간');
  const boundary = '2030-01-31';
  const r = { ...row(), operatingIntervals: [{ startAt: at(0, boundary), endAt: at(1440, boundary) }], unoccupiedIntervals: [{ startAt: at(0, boundary), endAt: at(1440, boundary) }] };
  assert.equal(timetableSlotHint(r, boundary, 1410, now).available, true);
  assert.equal(timetableSlotHint(row(), '2030-02-01', 0, now).status, '예약 불가 · 예약 가능 기간 초과');
});
test('UI12 closed and partly operating cells cannot be offered as bookable', () => {
  assert.equal(timetableSlotHint(row({ operatingIntervals: [], unoccupiedIntervals: [] }), date, 600, now).status, '예약 불가 · 운영 시간 외·휴무');
  assert.equal(timetableSlotHint(row({ operatingIntervals: [range(610, 630)] }), date, 600, now).available, false);
});
test('UI12 even partial reservation or block overlap makes the full cell unavailable', () => {
  for (const kind of ['RESERVED', 'BLOCKED'] as const) {
    const result = timetableSlotHint(row({ busyIntervals: [{ ...range(610, 620), kind }], unoccupiedIntervals: [range(0, 610), range(620, 1440)] }), date, 600, now);
    assert.equal(result.available, false);
    assert.match(result.status, kind === 'BLOCKED' ? /이용 제한/ : /예약과 겹침/);
    assert.equal(timetableSlotHint(row({ busyIntervals: [{ ...range(570, 600), kind }] }), date, 600, now).available, true);
  }
});
test('UI12 midnight label and incomplete occupancy data fail closed', () => {
  assert.equal(timetableSlotHint(row(), date, 1410, now).time, '23:30~24:00');
  assert.equal(timetableSlotHint(row({ unoccupiedIntervals: [] }), date, 600, now).available, false);
  assert.throws(() => timetableSlotHint(row(), date, 1440, now), RangeError);
});
test('UI12 popup position stays within viewport and flips above the bottom edge', () => {
  const p = slotHintPosition(380, 840, 225, 90, 390, 844);
  assert.ok(p.left >= 8 && p.left + 225 <= 382 && p.top >= 8 && p.top + 90 <= 836);
  assert.equal(slotHintPosition(-50, -50, 200, 90, 390, 844).left, 8);
});
