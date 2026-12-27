import test from 'node:test';
import assert from 'node:assert/strict';
import { AuthError } from '../src/features/auth/session.ts';
import {
  cancelOutcome, filtersError, filtersFromParams, itemTitle, normalizeCancelReason, paramsFromFilters, parseAdminReservation,
  parseAdminReservationPage, requestPath, reservationsLink, defaultFilters, cancelAdminReservation, futureReservationNote, reopenCandidate, reopenResult, savedReasonFor, loadAllBuildings, loadAllSpaces, buildingLabel, parseUpcomingCount, upcomingCountPath,
} from '../src/features/admin-reservations/reservations.ts';
import {
  blockOutcome, canCreate, defaultListFilters, listRangeError, createBody, groupBlocks, groupByFloor, inputError, parsePreview, previewKey, releaseGroup, toggleGroup, toIso, loadGroupMembers, groupMembersPath,
  type BlockInput, type BlockItem, type BlockPreview,
} from '../src/features/admin-reservations/blocks.ts';

const id = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const row = (over: Record<string, unknown> = {}) => ({
  id, version: 1, startAt: '2030-01-01T14:30:00Z', endAt: '2030-01-01T15:30:00Z', status: 'CONFIRMED', visibility: 'PUBLIC', title: '합성 제목',
  cancelledAt: null, cancelSource: null, space: { id: other, name: '합성 회의실', type: 'MEETING_ROOM' }, floor: { id: other, name: '합성 층' },
  organizer: { name: '합성 회원', suspended: false }, editableByAdmin: true, ...over,
});
const fail = (status: number, code: string) => new AuthError(status, code);

test('B4 filters query and URL round trip', () => {
  const filters = { ...defaultFilters('2030-01-01'), buildingId: id, organizer: ' 홍 ', suspendedOnly: true, status: 'all' as const };
  assert.equal(requestPath(filters, null), `/api/admin/reservations?buildingId=${id}&from=2030-01-01&to=2030-01-31&status=all&organizer=%ED%99%8D&organizerSuspended=true`);
  assert.match(requestPath(filters, 'c 1'), /cursor=c\+1$/);
  const back = filtersFromParams(paramsFromFilters(filters), '2030-01-01');
  assert.equal(back.suspendedOnly, true);
  assert.equal(back.buildingId, id);
  assert.equal(filtersFromParams(new URLSearchParams('status=bad'), '2030-01-01').status, 'confirmed');
  assert.match(reservationsLink({ buildingId: id, spaceId: other }), new RegExp(`^/admin/reservations\\?buildingId=${id}&spaceId=${other}`));
});

test('B4 filter validation: building required, 92 day cap', () => {
  const ok = { ...defaultFilters('2030-01-01'), buildingId: id };
  assert.equal(filtersError(ok), null);
  assert.match(filtersError({ ...ok, buildingId: '' })!, /건물/);
  assert.match(filtersError({ ...ok, to: '2030-06-01' })!, /92일/);
  assert.match(filtersError({ ...ok, to: '2029-12-01' })!, /빠를 수/);
  assert.match(filtersError({ ...ok, organizer: 'x'.repeat(51) })!, /50자/);
});

test('B4 minimal field parsing: PRIVATE has no title, extra keys rejected', () => {
  const privateRow = row({ visibility: 'PRIVATE', title: null });
  assert.equal(itemTitle(parseAdminReservation(privateRow)), '비공개 예약');
  assert.equal(parseAdminReservationPage({ items: [row()], nextCursor: null }).items.length, 1);
  for (const bad of [row({ visibility: 'PRIVATE', title: '새어 나옴' }), row({ description: 'x' }), row({ participants: [] }), row({ organizer: { name: 'a' } }),
    row({ cancelSource: 'OTHER' }), row({ editableByAdmin: 'yes' })]) assert.throws(() => parseAdminReservation(bad));
  assert.throws(() => parseAdminReservationPage({ items: Array.from({ length: 31 }, () => row()), nextCursor: null }));
});

test('B4 cancel reason validation and error mapping', () => {
  assert.deepEqual(normalizeCancelReason('  점검  '), { reason: '점검' });
  for (const bad of ['', '   ', 'x'.repeat(201), 'a\nb']) assert.ok('error' in normalizeCancelReason(bad));
  assert.equal(cancelOutcome(fail(409, 'RESERVATION_VERSION_CONFLICT')).kind, 'stale');
  assert.equal(cancelOutcome(fail(409, 'RESERVATION_NOT_EDITABLE')).kind, 'stale');
  assert.equal(cancelOutcome(fail(404, 'RESERVATION_NOT_FOUND')).kind, 'gone');
  assert.equal(cancelOutcome(fail(403, 'MFA_FRESH_REQUIRED')).kind, 'mfa');
  assert.equal(cancelOutcome(fail(403, 'FORBIDDEN')).kind, 'auth');
  assert.equal(cancelOutcome(new Error('x')).kind, 'unknown');
});

test('B4 cancel request body', async () => {
  const calls: { path: string; init: RequestInit }[] = [];
  await cancelAdminReservation(id, 3, '점검', 'csrf', async (path, init) => {
    calls.push({ path, init });
    return new Response(JSON.stringify({ status: 'CANCELLED' }), { status: 200 });
  });
  assert.equal(calls[0].path, `/api/admin/reservations/${id}/cancel`);
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), { version: 3, reason: '점검' });
  assert.equal((calls[0].init.headers as Record<string, string>)['X-CSRF-Token'], 'csrf');
});

test('B4 future reservation count note', () => {
  assert.equal(futureReservationNote(undefined, {}), null);
  assert.equal(futureReservationNote(-1, {}), null);
  assert.equal(futureReservationNote(3, { buildingId: id })!.count, 3);
});

const now = Date.parse('2030-01-01T00:00:00+09:00');
const input = (over: Partial<BlockInput> = {}): BlockInput => ({
  startDate: '2030-01-02', startTime: '09:00', endDate: '2030-01-02', endTime: '18:00', reason: '점검', spaceIds: [id], ...over,
});
const emptyPreview: BlockPreview = { conflicts: [], blockedAlready: [] };

test('B4 block input rules', () => {
  assert.equal(inputError(input(), now), null);
  assert.match(inputError(input({ spaceIds: [] }), now)!, /공간/);
  assert.match(inputError(input({ startTime: '09:15' }), now)!, /30분/);
  assert.match(inputError(input({ startDate: '2029-12-31' }), now)!, /현재 시각/);
  assert.match(inputError(input({ endTime: '09:00' }), now)!, /늦어야/);
  assert.match(inputError(input({ endDate: '2030-02-05' }), now)!, /30일/);
  assert.equal(toIso('2030-01-02', '24:00'), '2030-01-03T00:00:00+09:00');
  assert.equal(inputError(input({ endTime: '24:00' }), now), null);
});

test('B4 create gate: exact preview, existing block, confirm checkbox', () => {
  const key = previewKey(id, input());
  const base = { input: input(), now, currentKey: key, previewFor: key, confirmed: false, busy: false };
  assert.equal(canCreate({ ...base, preview: null }), false);
  assert.equal(canCreate({ ...base, preview: emptyPreview }), true);
  const conflicting: BlockPreview = { conflicts: [parseAdminReservation(row())], blockedAlready: [] };
  assert.equal(canCreate({ ...base, preview: conflicting }), false);
  assert.equal(canCreate({ ...base, preview: conflicting, confirmed: true }), true);
  assert.equal(canCreate({ ...base, preview: conflicting, confirmed: true, busy: true }), false);
  assert.equal(canCreate({ ...base, preview: conflicting, confirmed: true, previewFor: 'old' }), false);
  const blocked: BlockPreview = { conflicts: [], blockedAlready: [{ spaceId: id, startAt: '2030-01-02T00:00:00Z', endAt: '2030-01-02T01:00:00Z' }] };
  assert.equal(canCreate({ ...base, preview: blocked, confirmed: true }), false);
  assert.equal(canCreate({ ...base, preview: emptyPreview, input: input({ reason: ' ' }) }), false);
  assert.notEqual(previewKey(id, input({ spaceIds: [id, other] })), key);
});

test('B4 create body round-trips preview reservation ids and parses preview', () => {
  const second = parseAdminReservation(row({ id: other }));
  const preview = parsePreview({ conflicts: [row(), row({ id: other })], blockedAlready: [] });
  assert.deepEqual(createBody(id, input({ reason: ' 공사 ' }), preview), {
    buildingId: id, spaceIds: [id], startAt: '2030-01-02T09:00:00+09:00', endAt: '2030-01-02T18:00:00+09:00', reason: '공사',
    cancelReservationIds: [id, second.id].sort(),
  });
  assert.throws(() => parsePreview({ conflicts: [], blockedAlready: [], extra: 1 }));
  assert.throws(() => parsePreview({ conflicts: [row({ title: 'x', visibility: 'PRIVATE' })], blockedAlready: [] }));
});

test('B4 block 409 and MFA mapping', () => {
  assert.equal(blockOutcome(fail(409, 'BLOCK_CONFLICTS_CHANGED')).kind, 'reload');
  assert.equal(blockOutcome(fail(409, 'BLOCK_OVERLAP')).kind, 'overlap');
  assert.equal(blockOutcome(fail(409, 'SPACE_TIME_CONFLICT')).kind, 'time');
  assert.equal(blockOutcome(fail(400, 'BLOCK_TOO_MANY_CONFLICTS')).kind, 'tooMany');
  assert.equal(blockOutcome(fail(403, 'MFA_FRESH_REQUIRED')).kind, 'mfa');
  assert.equal(blockOutcome(new Error('x')).kind, 'unknown');
});

test('B4 floor grouping and select toggles', () => {
  const spaces = [{ id, name: 'A', floorId: 'f1', floorName: '1F' }, { id: other, name: 'B', floorId: 'f2', floorName: '2F' }];
  assert.deepEqual(groupByFloor([{ id: 'f1', name: '1F' }, { id: 'f2', name: '2F' }, { id: 'f3', name: '3F' }], spaces).map(floor => floor.id), ['f1', 'f2']);
  assert.deepEqual(toggleGroup([], [id, other]), [id, other]);
  assert.deepEqual(toggleGroup([id, other], [id, other]), []);
  assert.deepEqual(toggleGroup([id], [id, other]), [id, other]);
});

const block = (blockId: string, over: Partial<BlockItem> = {}): BlockItem => ({
  id: blockId, groupId: other, version: 1, space: { id: blockId, name: `공간 ${blockId.slice(0, 2)}` }, floor: { id: other, name: '층' },
  startAt: '2030-01-02T00:00:00Z', endAt: '2030-01-02T01:00:00Z', status: 'ACTIVE', reason: '점검', createdAt: '2030-01-01T00:00:00Z',
  createdBy: { name: '운영자' }, releasedAt: null, releasedBy: null, ...over,
});
test('B4 group release is sequential and reports partial failure', async () => {
  const ids = ['aa', 'bb', 'cc', 'dd'].map(value => `${value}${'0'.repeat(6)}-0000-4000-8000-000000000000`);
  const blocks = ids.map(value => block(value));
  const order: string[] = [];
  let active = 0;
  let maxActive = 0;
  const done = await releaseGroup(blocks, async item => {
    active += 1; maxActive = Math.max(maxActive, active);
    order.push(item.id);
    await new Promise(resolve => setTimeout(resolve, 2));
    active -= 1;
    if (item.id === ids[1]) throw fail(409, 'BLOCK_NOT_RELEASABLE');
  });
  assert.deepEqual(order, ids);
  assert.equal(maxActive, 1);
  assert.equal(done.results.filter(result => result.ok).length, 3);
  assert.equal(done.results.find(result => !result.ok)!.id, ids[1]);
  assert.equal(done.stopped, false);
  const stopped = await releaseGroup(blocks, async item => { if (item.id === ids[1]) throw fail(403, 'MFA_FRESH_REQUIRED'); });
  assert.equal(stopped.stopped, true);
  assert.equal(stopped.skipped, 2);
  const skipReleased = await releaseGroup([block(ids[0], { status: 'RELEASED' }), block(ids[1])], async () => undefined);
  assert.equal(skipReleased.results.length, 1);
  assert.equal(groupBlocks(blocks).length, 1);
});

test('B4 upcoming-count path and strict response', () => {
  assert.equal(upcomingCountPath({ buildingId: 'b', spaceId: 's' }), '/api/admin/reservations/upcoming-count?buildingId=b&spaceId=s');
  assert.equal(parseUpcomingCount({ upcomingConfirmed: 2 }), 2);
  assert.throws(() => parseUpcomingCount({ upcomingConfirmed: 2, extra: 1 }));
  assert.throws(() => parseUpcomingCount({ upcomingConfirmed: -1 }));
});

test('B4 range is inclusive: 92 days ok, 93 days rejected (reservations and blocks)', async () => {
  const { addDays } = await import('../src/features/admin-reservations/common.ts');
  const ok = { ...defaultFilters('2030-01-01'), buildingId: id };
  assert.equal(filtersError({ ...ok, to: addDays('2030-01-01', 91) }), null);
  assert.match(filtersError({ ...ok, to: addDays('2030-01-01', 92) })!, /92일/);
  assert.equal(listRangeError({ from: '2030-01-01', to: addDays('2030-01-01', 91) }), null);
  assert.match(listRangeError({ from: '2030-01-01', to: addDays('2030-01-01', 92) })!, /92일/);
});

test('B4 default block list range is accepted by the 92 day rule', () => {
  const filters = defaultListFilters(id, Date.parse('2030-01-01T03:00:00Z'));
  assert.equal(listRangeError(filters), null);
  assert.equal(filters.to, '2030-04-02');
});

test('B4 version conflict keeps reason and reopens only a still cancellable reservation', () => {
  const conflict = cancelOutcome(fail(409, 'RESERVATION_VERSION_CONFLICT'));
  assert.equal(conflict.keepReason, true);
  assert.equal(cancelOutcome(fail(409, 'RESERVATION_NOT_EDITABLE')).keepReason, undefined);
  const fresh = parseAdminReservation(row({ version: 2 }));
  assert.equal(reopenCandidate([fresh], id)?.version, 2);
  assert.equal(reopenCandidate([parseAdminReservation(row({ editableByAdmin: false }))], id), null);
  assert.equal(reopenCandidate([parseAdminReservation(row({ status: 'CANCELLED', cancelledAt: '2030-01-01T00:00:00Z', cancelSource: 'ADMIN' }))], id), null);
  assert.equal(reopenCandidate([fresh], other), null);
});

test('B4 R04 reopen result and saved reason keyed by id', () => {
  const fresh = parseAdminReservation(row({ version: 2 }));
  assert.equal(reopenResult([fresh], id).kind, 'reopen');
  assert.equal(reopenResult([], id).kind, 'missing');
  assert.equal(reopenResult([parseAdminReservation(row({ editableByAdmin: false }))], id).kind, 'gone');
  assert.equal(savedReasonFor({ id, reason: '점검' }, id), '점검');
  assert.equal(savedReasonFor({ id, reason: '점검' }, other), '');
  assert.equal(savedReasonFor(null, id), '');
});

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const jsonResponse = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const buildingRow = (n: number, status: string) => ({ id: uuid(n), name: `건물${n}`, address: null, locationGuide: null, timeZone: 'Asia/Seoul', status, version: 1,
  createdAt: '2030-01-01T00:00:00Z', updatedAt: '2030-01-01T00:00:00Z' });

test('B4 R02 buildings use the admin API with status ALL and mark inactive', async () => {
  const paths: string[] = [];
  const rows = await loadAllBuildings(new AbortController().signal, async path => {
    paths.push(path);
    return jsonResponse(paths.length === 1 ? { items: [buildingRow(1, 'ACTIVE')], nextCursor: 'c1' } : { items: [buildingRow(2, 'INACTIVE')], nextCursor: null });
  });
  assert.match(paths[0], /^\/api\/admin\/buildings\?limit=50&status=ALL$/);
  assert.match(paths[1], /cursor=c1/);
  assert.equal(rows.length, 2);
  assert.equal(buildingLabel(rows[1]), '건물2 (비활성)');
  assert.equal(buildingLabel(rows[0]), '건물1');
});

test('B4 R01 block spaces: active floors and active spaces from admin API, all pages', async () => {
  const b = uuid(1);
  const floor = (n: number, status: string) => ({ id: uuid(n), buildingId: b, name: `층${n}`, sortOrder: n, status, version: 1, createdAt: '2030-01-01T00:00:00Z', updatedAt: '2030-01-01T00:00:00Z' });
  const space = (n: number, f: number, status: string) => ({ id: uuid(n), buildingId: b, floorId: uuid(f), name: `공간${n}`, type: 'MEETING_ROOM', capacity: 4, guide: null,
    amenities: [], status, version: 1, createdAt: '2030-01-01T00:00:00Z', updatedAt: '2030-01-01T00:00:00Z' });
  const paths: string[] = [];
  const result = await loadAllSpaces(b, new AbortController().signal, true, async path => {
    paths.push(path);
    if (path.includes('/spaces')) {
      if (path.includes(`/floors/${uuid(10)}/`)) return jsonResponse(path.includes('cursor=n') ? { items: [space(22, 10, 'ACTIVE')], nextCursor: null } : { items: [space(21, 10, 'ACTIVE'), space(23, 10, 'INACTIVE')], nextCursor: 'n' });
      return jsonResponse({ items: [], nextCursor: null });
    }
    return jsonResponse({ items: [floor(10, 'ACTIVE'), floor(11, 'INACTIVE')], nextCursor: null });
  });
  assert.deepEqual(result.floors.map(item => item.id), [uuid(10)]);
  assert.deepEqual(result.spaces.map(item => item.id), [uuid(21), uuid(22)]);
  assert.ok(paths.every(path => path.startsWith('/api/admin/buildings/')));
  assert.ok(paths.some(path => path.includes('status=ACTIVE')));
  assert.ok(!paths.some(path => path.includes(uuid(11))));
});

test('B4 R03 group members query has no period filter and follows pages', async () => {
  const g = uuid(50);
  const b = uuid(1);
  assert.equal(groupMembersPath(b, g, null), `/api/admin/space-blocks?buildingId=${b}&groupId=${g}`);
  const item = (n: number, status: string) => ({ id: uuid(n), groupId: g, version: 1, space: { id: uuid(n + 100), name: '공간' }, floor: { id: uuid(9), name: '층' },
    startAt: '2030-01-01T00:00:00Z', endAt: '2030-01-02T00:00:00Z', status, reason: '점검', createdAt: '2030-01-01T00:00:00Z', createdBy: { name: '운영자' },
    releasedAt: null, releasedBy: null });
  let call = 0;
  const members = await loadGroupMembers(b, g, new AbortController().signal, async path => {
    call += 1;
    assert.ok(!path.includes('from=') && !path.includes('to='));
    return jsonResponse(call === 1 ? { items: [item(1, 'ACTIVE')], nextCursor: 'x' } : { items: [item(2, 'RELEASED'), item(3, 'ACTIVE')], nextCursor: null });
  });
  assert.equal(members.length, 3);
  const released: string[] = [];
  const outcome = await releaseGroup(members as never, async block => { released.push(block.id); });
  assert.deepEqual(released, [uuid(1), uuid(3)]);
  assert.equal(outcome.results.every(rowItem => rowItem.ok), true);
});
