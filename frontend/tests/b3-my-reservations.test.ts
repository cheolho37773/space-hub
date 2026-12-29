import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { createServer } from 'vite';
import {
  appendItems, emptyMessages, filtersFromParams, itemStatus, loadMyPage, myTimeRange, parseMyPage, requestPath, roleLabel, tabParams,
} from '../src/features/buildings/my-reservations.ts';

const id = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const item = (over: Record<string, unknown> = {}) => ({
  id, title: '합성 제목', startAt: '2030-01-01T14:30:00Z', endAt: '2030-01-01T15:30:00Z', status: 'CONFIRMED', role: 'ORGANIZER', editable: true,
  space: { id: other, name: '합성 회의실', type: 'MEETING_ROOM' }, floor: { id: other, name: '합성 층' }, building: { id: other, name: '합성 건물' }, ...over,
});

test('B3 query params and URL filters', () => {
  assert.equal(requestPath('upcoming', 'all', null), '/api/me/reservations?scope=upcoming&role=all');
  assert.equal(requestPath('past', 'participant', 'c 1'), '/api/me/reservations?scope=past&role=participant&cursor=c+1');
  assert.deepEqual(filtersFromParams(new URLSearchParams('scope=bad&role=organizer')), { scope: 'upcoming', role: 'organizer' });
  assert.equal(tabParams('cancelled', 'all').toString(), 'scope=cancelled');
  assert.equal(tabParams('upcoming', 'all').toString(), '');
});

test('B3 strict parsing', () => {
  assert.equal(parseMyPage({ items: [item()], nextCursor: null }).items.length, 1);
  for (const bad of [
    { items: [item({ role: 'ADMIN' })], nextCursor: null }, { items: [item({ status: 'PENDING' })], nextCursor: null },
    { items: [item({ description: 'x' })], nextCursor: null }, { items: [item()] }, { items: [item()], nextCursor: '' },
    { items: [item({ editable: 'yes' })], nextCursor: null }, { items: [item({ endAt: '2030-01-01T14:00:00Z' })], nextCursor: null },
  ]) assert.throws(() => parseMyPage(bad));
});

test('B3 labels, status, KST time and empty copy', () => {
  assert.equal(roleLabel('ORGANIZER'), '내가 만든');
  assert.equal(roleLabel('PARTICIPANT'), '참석');
  assert.match(myTimeRange(item({ startAt: '2030-01-01T01:00:00Z', endAt: '2030-01-01T02:00:00Z' }) as never), /10:00~11:00/);
  assert.match(myTimeRange(item() as never), /23:30 ~ .*00:30/);
  const now = Date.parse('2030-01-01T15:00:00Z');
  assert.equal(itemStatus(item() as never, now), '진행 중');
  assert.equal(itemStatus(item() as never, now - 3600_000), null);
  assert.equal(itemStatus(item({ status: 'CANCELLED' }) as never, now), '취소됨');
  assert.equal(emptyMessages.upcoming, '예정된 예약이 없습니다.');
});

test('B3 cursor append dedupes and loader sends parsed request', async () => {
  const a = parseMyPage({ items: [item()], nextCursor: 'n' }).items;
  const b = parseMyPage({ items: [item(), item({ id: other })], nextCursor: null }).items;
  assert.deepEqual(appendItems(a, b).map(row => row.id), [id, other]);
  let path = '';
  const page = await loadMyPage('past', 'all', 'n', new AbortController().signal, async (p) => {
    path = p;
    return new Response(JSON.stringify({ items: [], nextCursor: null }), { status: 200 });
  });
  assert.equal(path, '/api/me/reservations?scope=past&role=all&cursor=n');
  assert.equal(page.items.length, 0);
});

test('B3 item renders untitled fallback, badges and detail link', async () => {
  const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const { MyReservationItem } = await server.ssrLoadModule('/src/features/buildings/MyReservationsPage.tsx');
    const html = renderToStaticMarkup(createElement(MemoryRouter, null,
      createElement(MyReservationItem, { item: item({ title: null, role: 'PARTICIPANT', status: 'CANCELLED' }), now: 0 })));
    assert.match(html, /제목 없음/);
    assert.match(html, /참석/);
    assert.match(html, /취소됨/);
    assert.match(html, new RegExp(`href="/reservations/${id}"`));
  } finally { await server.close(); }
});
