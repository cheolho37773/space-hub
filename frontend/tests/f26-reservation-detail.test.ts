import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { createServer } from 'vite';
import { AuthError } from '../src/features/auth/session.ts';
import { detailDateTime, detailMessage, parseReservationDetail, ReservationDetailRequest, type ReservationDetail } from '../src/features/buildings/reservation-detail.ts';
import { ReservationRequest } from '../src/features/buildings/reservation.ts';
import { layoutBusy, parseTimetable } from '../src/features/buildings/timetable.ts';
const id = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const common = {
  id, version: 2, status: 'CONFIRMED', startAt: '2030-01-01T14:30:00Z', endAt: '2030-01-01T15:30:00Z', title: '합성 공개 제목',
  space: { id: other, name: '합성 회의실', type: 'MEETING_ROOM', buildingId: id, buildingName: '합성 건물', floorId: id, floorName: '합성 층' },
  organizer: { name: '합성 예약자' },
};
const summary = { ...common, access: 'SUMMARY' };
const full = { ...common, access: 'FULL', description: '합성 비공개 설명\n둘째 줄', participants: [{ name: '합성 참석자' }], editable: false, cancelledAt: null };
const busy = { kind: 'RESERVED', startAt: '2030-01-01T14:00:00Z', endAt: '2030-01-01T14:30:00Z' };
const space = { id: other, buildingId: id, floorId: id, name: '합성 회의실', type: 'MEETING_ROOM', capacity: 4, guide: null, amenities: [], buildingName: '합성 건물', floorName: '합성 층' };
const page = (intervals: unknown[]) => ({ date: '2030-01-01', timeZone: 'Asia/Seoul', asOf: '2030-01-01T00:00:00Z', nextCursor: null,
  items: [{ space, operatingIntervals: [], unoccupiedIntervals: [], busyIntervals: intervals }] });

test('F26 detail discriminant rejects leaked fields, wrong target, malformed names and private summary', () => {
  assert.equal(parseReservationDetail(full, id).access, 'FULL');
  assert.equal(parseReservationDetail(summary, id).access, 'SUMMARY');
  for (const value of [
    { ...summary, description: null }, { ...summary, participants: [] }, { ...full, email: 'synthetic@example.invalid' },
    { ...full, organizer: { name: '회원', email: 'synthetic@example.invalid' } }, { ...full, participants: [{ name: '' }] },
    { ...summary, space: { ...common.space, type: 'CONSULTATION_ROOM' } }, { ...full, startAt: '2030-01-01' },
    { ...full, id: other }, { ...full, access: 'NONE' }, { ...full, version: 0 },
  ]) assert.throws(() => parseReservationDetail(value, id));
});

test('F26 timetable modes validate references and preserve each original card across lane sorting', () => {
  assert.equal(parseTimetable(page([busy]), id).items[0]!.busyIntervals[0]!.reservationId, undefined);
  const linked = { ...busy, detailAccess: 'FULL', reservationId: id };
  const parsed = parseTimetable(page([linked, { ...busy, detailAccess: 'NONE' }, { ...busy, kind: 'BLOCKED' }]), id, true);
  assert.equal(layoutBusy(parsed.items[0]!.busyIntervals)[0]!.reservationId, id);
  for (const [interval, optIn] of [
    [linked, false], [busy, true], [{ ...busy, detailAccess: 'NONE', reservationId: id }, true],
    [{ ...busy, kind: 'BLOCKED', detailAccess: 'FULL', reservationId: id }, true],
    [{ ...linked, reservationId: 'bad' }, true], [{ ...linked, title: 'private' }, true],
  ] as const) assert.throws(() => parseTimetable(page([interval]), id, optIn));
});

test('F26 request uses safe read options and discards cancelled late success or failure', async () => {
  const client = new ReservationDetailRequest();
  let resolve!: (response: Response) => void;
  let reject!: (error: Error) => void;
  let firstSignal: AbortSignal | undefined;
  const first = client.load(id, async (path, init) => {
    assert.equal(path, `/api/reservations/${id}`);
    assert.equal(init.cache, 'no-store');
    assert.equal(init.credentials, 'same-origin');
    firstSignal = init.signal as AbortSignal;
    return new Promise<Response>(done => { resolve = done; });
  });
  const next = await client.load(id, async () => Response.json(summary));
  assert.equal(next!.access, 'SUMMARY');
  assert.equal(firstSignal!.aborted, true);
  resolve(Response.json(full));
  assert.equal(await first, null);
  const failing = client.load(id, async () => new Promise<Response>((_done, fail) => { reject = fail; }));
  client.cancel();
  reject(new Error('private'));
  assert.equal(await failing, null);
  await assert.rejects(client.load(id, async () => Response.json({ error: { code: 'RESERVATION_NOT_FOUND' } }, { status: 404 })), AuthError);
  assert.doesNotMatch(detailMessage(new Error('private')), /private/);
  assert.equal(detailMessage(new AuthError(404, 'SECRET')), detailMessage(new AuthError(404, 'RESERVATION_NOT_FOUND')));
});

test('F26 create public intention changes retry key while legacy private request remains omitted', async () => {
  const request = new ReservationRequest();
  const keys: string[] = [];
  const bodies: Record<string, unknown>[] = [];
  const input = { title: '합성', startAt: common.startAt, endAt: common.endAt };
  const send = (value: typeof input & { publicSummary?: boolean }) => request.send(other, value, 'synthetic', async (_path, init) => {
    keys.push(new Headers(init.headers).get('Idempotency-Key')!);
    bodies.push(JSON.parse(String(init.body)));
    return Response.json({ reservationId: id, spaceId: other, startAt: input.startAt, endAt: input.endAt, status: 'CONFIRMED', version: 1, warnings: [], replayed: false }, { status: 201 });
  });
  await send(input);
  await send({ ...input, publicSummary: true });
  await send({ ...input, publicSummary: true });
  assert.equal('publicSummary' in bodies[0]!, false);
  assert.equal(bodies[1]!.publicSummary, true);
  assert.notEqual(keys[0], keys[1]);
  assert.equal(keys[1], keys[2]);
});

test('F26 shared content/cards render permission-specific fields and protected direct route is static', async () => {
  const vite = await createServer({ configFile: false, appType: 'custom', cacheDir: '.cache/f26/ssr', server: { middlewareMode: true, ws: false, watch: null } });
  try {
    const detail = await vite.ssrLoadModule('/src/features/buildings/ReservationDetail.tsx') as typeof import('../src/features/buildings/ReservationDetail.tsx');
    const render = (value: unknown) => renderToStaticMarkup(createElement(detail.ReservationDetailContent, { detail: value as ReservationDetail }));
    assert.match(render(full), /합성 비공개 설명|합성 참석자/);
    assert.doesNotMatch(render(summary), /合成|합성 비공개 설명|합성 참석자|<h4>설명/);
    assert.match(render({ ...full, title: null, description: null, participants: [], status: 'CANCELLED' }), /제목 없음|등록된 설명이 없습니다|취소된 예약/);
    assert.match(detailDateTime(common.startAt), /2030.*01.*01.*23:30/);
    assert.match(detailDateTime(common.endAt), /2030.*01.*02.*00:30/);
    const { DayTimeline, PhoneTimeline } = await vite.ssrLoadModule('/src/features/booking/DayTimeline.tsx') as typeof import('../src/features/booking/DayTimeline.tsx');
    const timetable = parseTimetable(page([{ ...busy, detailAccess: 'FULL', reservationId: id }, { ...busy, detailAccess: 'NONE' }, { ...busy, kind: 'BLOCKED' }]), id, true);
    const props = { rows: timetable.items, date: timetable.date, version: 'synthetic', now: Date.parse(timetable.date + 'T00:00:00+09:00'), selection: null, onSelect: () => {}, onSpace: () => {}, onReservation: () => {} };
    for (const view of [DayTimeline, PhoneTimeline]) {
      const markup = renderToStaticMarkup(createElement(view, props));
      // Only the permitted entry is a button, and no view shows a title, a name or a description.
      assert.equal((markup.match(/<button[^>]*예약 상세 보기/g) ?? []).length, 1);
      assert.equal((markup.match(/예약 상세 보기/g) ?? []).length, 1);
      assert.doesNotMatch(markup, /합성 공개 제목|합성 예약자|합성 비공개 설명/);
    }
    assert.equal((renderToStaticMarkup(createElement(DayTimeline, props)).match(/role="note"/g) ?? []).length, 2);
    const { App } = await vite.ssrLoadModule('/src/app/App.tsx') as typeof import('../src/app/App.tsx');
    const direct = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [`/reservations/${id}`] }, createElement(App)));
    assert.match(direct, /로그인 상태 확인 중/);
    assert.doesNotMatch(direct, /합성 공개 제목|합성 예약자|합성 비공개 설명/);
  } finally {
    await vite.close();
  }
});
