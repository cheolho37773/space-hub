import test from 'node:test';
import assert from 'node:assert/strict';
import { AuthError } from '../src/features/auth/session.ts';
import { parseReservationDetail } from '../src/features/buildings/reservation-detail.ts';
import { originalOf, buildPatch, cancelReservation, editOutcome, normalizeReason, patchReservation, statusNote } from '../src/features/buildings/reservation-edit.ts';

const id = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const base = {
  id, version: 3, status: 'CONFIRMED', startAt: '2030-01-01T14:30:00Z', endAt: '2030-01-01T15:30:00Z', title: '합성 제목',
  space: { id: other, name: '합성 회의실', type: 'MEETING_ROOM', buildingId: id, buildingName: '건물', floorId: id, floorName: '층' },
  organizer: { name: '합성 예약자' }, access: 'FULL', description: null, participants: [], editable: true, cancelledAt: null,
};
const original = { spaceId: other, startAt: base.startAt, endAt: base.endAt, title: '합성 제목', description: '', publicSummary: true, memberIds: [id], guests: [{ name: '손님', affiliation: null }] };
const current = { spaceId: other, startAt: base.startAt, endAt: base.endAt, title: '합성 제목', description: '', publicSummary: true, memberParticipantIds: [id.toUpperCase()], guestParticipants: [{ name: ' 손님 ', affiliation: ' ' }] };
const error = (status: number, code: string) => new AuthError(status, code);
const respond = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('detail parser requires editable and cancelledAt and allows optional cancelReason key', () => {
  assert.equal(parseReservationDetail(base, id).access, 'FULL');
  assert.doesNotThrow(() => parseReservationDetail({ ...base, cancelReason: null, status: 'CANCELLED', editable: false, cancelledAt: '2030-01-01T00:00:00Z' }, id));
  const { editable, ...missing } = base;
  assert.equal(editable, true);
  assert.throws(() => parseReservationDetail(missing, id));
  assert.throws(() => parseReservationDetail({ ...base, cancelReason: 3 }, id));
  assert.throws(() => parseReservationDetail({ ...base, cancelledAt: 'x' }, id));
});

test('patch carries version and only changed fields; no change yields null', () => {
  assert.equal(buildPatch(original, current, 3), null);
  assert.doesNotThrow(() => parseReservationDetail({ ...base, publicSummary: true, participants: [{ kind: 'MEMBER', name: '회원', memberId: other }] }, id));
  assert.throws(() => parseReservationDetail({ ...base, participants: [{ kind: 'MEMBER', name: '회원', memberId: 'x' }] }, id));
  assert.deepEqual(buildPatch(original, { ...current, title: ' 새 제목 ' }, 3), { version: 3, title: '새 제목' });
  assert.deepEqual(buildPatch(original, { ...current, startAt: '2030-01-01T15:00:00Z', endAt: '2030-01-01T16:00:00Z' }, 3), { version: 3, startAt: '2030-01-01T15:00:00Z', endAt: '2030-01-01T16:00:00Z' });
  assert.deepEqual(buildPatch(original, { ...current, description: '메모' }, 3), { version: 3, description: '메모' });
  assert.equal(buildPatch(original, { ...current, startAt: '2030-01-01T23:30:00+09:00' }, 3), null);
});

test('patch sends publicSummary on change or space move and both rosters when either changes', () => {
  assert.deepEqual(buildPatch(original, { ...current, publicSummary: false }, 3), { version: 3, publicSummary: false });
  assert.deepEqual(buildPatch(original, { ...current, spaceId: id, publicSummary: false }, 4), { version: 4, spaceId: id, publicSummary: false });
  const body = buildPatch(original, { ...current, memberParticipantIds: [id, other, other], guestParticipants: [{ name: '나', affiliation: null }, { name: '가', affiliation: '팀' }] }, 3);
  assert.deepEqual(body, { version: 3, memberParticipantIds: [id, other].sort(), guestParticipants: [{ name: '가', affiliation: '팀' }, { name: '나', affiliation: null }] });
  assert.deepEqual(buildPatch(original, { ...current, memberParticipantIds: [] }, 3), { version: 3, memberParticipantIds: [], guestParticipants: [{ name: '손님', affiliation: null }] });
});

test('cancel reason is optional, trimmed, null when blank and stricter than the server limit', () => {
  assert.deepEqual(normalizeReason('   '), { reason: null });
  assert.deepEqual(normalizeReason(' 일정 변경 '), { reason: '일정 변경' });
  assert.deepEqual(normalizeReason('가'.repeat(200)), { reason: '가'.repeat(200) });
  assert.ok('error' in normalizeReason('가'.repeat(201)));
  assert.ok('error' in normalizeReason('줄\n바꿈'));
});

test('409 and 404 responses map to distinct screen outcomes', () => {
  assert.equal(editOutcome(error(409, 'SPACE_TIME_CONFLICT')).kind, 'time');
  assert.match(editOutcome(error(409, 'SPACE_TIME_CONFLICT')).message, /입력은 유지/);
  assert.match(editOutcome(error(409, 'RESERVATION_VERSION_CONFLICT')).message, /다른 곳에서 변경되었습니다/);
  assert.equal(editOutcome(error(409, 'RESERVATION_VERSION_CONFLICT')).kind, 'version');
  assert.equal(editOutcome(error(409, 'RESERVATION_NOT_EDITABLE')).kind, 'notEditable');
  assert.equal(editOutcome(error(404, 'RESERVATION_NOT_FOUND')).kind, 'gone');
  assert.equal(editOutcome(error(400, 'RESERVATION_CANCEL_REASON_INVALID'), true).field, 'reason');
  assert.equal(editOutcome(error(401, '')).kind, 'auth');
  assert.equal(editOutcome(new Error('network')).kind, 'unknown');
});

test('editable display notes distinguish started, ended and cancelled reservations', () => {
  const now = Date.parse('2030-01-01T14:45:00Z');
  const parse = (value: object) => parseReservationDetail({ ...base, ...value }, id);
  assert.equal(statusNote(parse({}), now), null);
  assert.match(statusNote(parse({ editable: false }), now)!, /이미 시작/);
  assert.match(statusNote(parse({ editable: false }), Date.parse('2030-01-01T16:00:00Z'))!, /종료/);
  assert.match(statusNote(parse({ editable: false, status: 'CANCELLED', cancelledAt: '2030-01-01T00:00:00Z' }), now)!, /취소된/);
});

test('patch and cancel validate the contract response exactly and send csrf plus JSON body', async () => {
  let seen: { url: string; init: RequestInit } | null = null;
  const ok = { reservationId: id, spaceId: other, startAt: base.startAt, endAt: base.endAt, status: 'CONFIRMED', version: 4, warnings: [] };
  const transport = (url: string | URL | Request, init?: RequestInit) => { seen = { url: String(url), init: init! }; return respond(200, ok)(); };
  assert.equal((await patchReservation(id, { version: 3, title: 'x' }, 'csrf', transport)).version, 4);
  assert.equal(seen!.url, `/api/reservations/${id}`);
  assert.equal(seen!.init.method, 'PATCH');
  assert.equal(JSON.parse(String(seen!.init.body)).version, 3);
  assert.equal((seen!.init.headers as Record<string, string>)['X-CSRF-Token'], 'csrf');
  await assert.rejects(patchReservation(id, { version: 3 }, 'csrf', respond(200, { ...ok, extra: 1 })));
  const cancelled = { reservationId: id, status: 'CANCELLED', version: 4, cancelledAt: '2030-01-01T00:00:00Z' };
  assert.equal((await cancelReservation(id, 3, null, 'csrf', respond(200, cancelled))).status, 'CANCELLED');
  await assert.rejects(cancelReservation(id, 3, null, 'csrf', respond(200, { ...cancelled, status: 'CONFIRMED' })));
  await assert.rejects(cancelReservation(id, 3, '사유', 'csrf', respond(409, { code: 'RESERVATION_VERSION_CONFLICT' })), (e: unknown) => e instanceof AuthError && e.status === 409);
});

test('organizer member row is excluded from the original roster so it is neither shown nor sent', () => {
  const detail = parseReservationDetail({ ...base, publicSummary: true, participants: [
    { kind: 'MEMBER', name: '예약자', memberId: id }, { kind: 'MEMBER', name: '참석자', memberId: other }, { kind: 'GUEST', name: '손님', affiliation: null }] }, id);
  assert.equal(detail.access, 'FULL');
  const own = originalOf(detail as never, id.toUpperCase());
  assert.deepEqual(own.memberIds, [other]);
  assert.equal(buildPatch(own, { ...own, memberParticipantIds: [other], guestParticipants: own.guests }, 3), null);
  assert.deepEqual(buildPatch(own, { ...own, memberParticipantIds: [], guestParticipants: own.guests }, 3), { version: 3, memberParticipantIds: [], guestParticipants: own.guests });
  assert.match(editOutcome(error(404, 'SPACE_NOT_FOUND')).message, /선택한 공간/);
});

test('edit and cancel dialogs keep Tab inside themselves and search spaces by the selected date', async () => {
  const { readFile } = await import('node:fs/promises');
  for (const file of ['ReservationEditDialog.tsx', 'ReservationCancelDialog.tsx']) {
    const source = await readFile(new URL(`../src/features/buildings/${file}`, import.meta.url), 'utf8');
    assert.match(source, /event\.key !== 'Tab'\) return;\s+event\.stopPropagation\(\)/);
  }
  const edit = await readFile(new URL('../src/features/buildings/ReservationEditDialog.tsx', import.meta.url), 'utf8');
  assert.match(edit, /new URLSearchParams\(\{ date \}\)/);
  assert.match(edit, /setSpacesError\(''\)/);
});
