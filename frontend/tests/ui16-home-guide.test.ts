import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { createServer } from 'vite';
import { bookingLink, statusNow } from '../src/features/booking/booking.ts';
import { clockRange, dayHeading, groupByDay, untilStart, type MyItem } from '../src/features/buildings/my-reservations.ts';
import { dayStart, type BusyRange, type TimetableRow } from '../src/features/buildings/timetable.ts';

const date = '2030-01-02';
const at = (minute: number) => new Date(dayStart(date) + minute * 60_000).toISOString();
const range = (from: number, to: number) => ({ startAt: at(from), endAt: at(to) });
function row(open: [number, number][], free: [number, number][], busy: [number, number, BusyRange['kind']?][] = []): TimetableRow {
  return {
    space: { id: 's', buildingId: 'b', floorId: 'f', name: '합성 회의실', type: 'MEETING_ROOM', capacity: 4, guide: null, amenities: [], buildingName: '본관', floorName: '1층' },
    operatingIntervals: open.map(([from, to]) => range(from, to)),
    unoccupiedIntervals: free.map(([from, to]) => range(from, to)),
    busyIntervals: busy.map(([from, to, kind = 'RESERVED']) => ({ ...range(from, to), kind }))
  } as unknown as TimetableRow;
}
const now = (minute: number) => dayStart(date) + minute * 60_000;

test('a space tells whether it is empty now and until when', () => {
  const room = row([[480, 1320]], [[480, 600], [720, 1320]], [[600, 660], [660, 720, 'BLOCKED']]);

  assert.deepEqual(statusNow(room, now(540)), { free: true, text: '지금 비어 있음 · 10:00까지' });
  assert.deepEqual(statusNow(room, now(600)), { free: false, text: '사용 중 · 12:00에 끝남' });
  assert.deepEqual(statusNow(room, now(700)), { free: false, text: '점검 중 · 12:00에 끝남' });
  assert.deepEqual(statusNow(room, now(800)), { free: true, text: '지금 비어 있음' });
  assert.deepEqual(statusNow(room, now(400)), { free: false, text: '운영 시간 아님 · 08:00 시작' });
  assert.deepEqual(statusNow(room, now(1330)), { free: false, text: '오늘 운영 끝남' });
  assert.deepEqual(statusNow(row([], []), now(600)), { free: false, text: '오늘 운영하지 않음' });
  assert.deepEqual(statusNow(row([[0, 1440]], [], [[1380, 1440]]), now(1400)), { free: false, text: '사용 중 · 24:00에 끝남' });
});

test('the booking link names the building and the space', () => {
  assert.equal(bookingLink({ id: 's', buildingId: 'b' }), '/timetable?buildingId=b&space=s');
});

const item = (id: string, from: number, to: number) => ({ id, ...range(from, to) }) as MyItem;

test('my reservations are grouped by Seoul day, with today and tomorrow named', () => {
  const groups = groupByDay([item('a', 600, 660), item('b', 900, 960), item('c', 1440 + 30, 1440 + 60), item('d', 4 * 1440, 4 * 1440 + 30)], now(500));

  assert.deepEqual(groups.map(group => [group.day, group.items.map(entry => entry.id)]), [
    ['오늘 · 1월 2일 수요일', ['a', 'b']], ['내일 · 1월 3일 목요일', ['c']], ['1월 6일 일요일', ['d']]
  ]);
  assert.equal(dayHeading(at(0), dayStart('2031-05-01')), '2030년 1월 2일 수요일');
});

test('times name the next day when a stay passes midnight', () => {
  assert.equal(clockRange(item('a', 600, 690)), '10:00~11:30');
  assert.equal(clockRange(item('a', 1410, 1470)), '23:30~다음날 00:30');
});

test('the wait is told in minutes, hours, then as a day', () => {
  assert.equal(untilStart(at(600), now(599.5)), '1분 뒤');
  assert.equal(untilStart(at(600), now(555)), '45분 뒤');
  assert.equal(untilStart(at(600), now(440)), '2시간 40분 뒤');
  assert.equal(untilStart(at(600), now(480)), '2시간 뒤');
  assert.equal(untilStart(at(600 + 1440), now(480)), '내일 · 1월 3일 목요일');
});

test('home, guide and reservations show nothing before the session is known', async () => {
  const vite = await createServer({ configFile: false, appType: 'custom', server: { middlewareMode: true, ws: false, watch: null } });
  try {
    const { App } = await vite.ssrLoadModule('/src/app/App.tsx') as typeof import('../src/app/App.tsx');
    for (const path of ['/buildings', '/my-reservations', '/timetable']) {
      const markup = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [path] }, createElement(App)));
      assert.match(markup, /로그인 상태 확인 중/, path);
      assert.doesNotMatch(markup, /층별|새 예약|빈 곳 찾기/, path);
    }
  } finally {
    await vite.close();
  }
});
