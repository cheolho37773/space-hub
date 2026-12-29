import assert from 'node:assert/strict';
import test from 'node:test';
import { discoveryQuery, matchesOperating } from '../src/modules/buildings/discovery-policy.js';
import { fullWeek, type OperatingSnapshot } from '../src/modules/buildings/operating-policy.js';
import { resetCursor, resetPage } from '../src/modules/auth/password-reset-policy.js';
import { createHmac } from 'node:crypto';
const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const invalid = (error: unknown) => error instanceof Error && 'code' in error && error.code === 'VALIDATION_FAILED';
test('F23 normalizes filters, stable equipment AND input and current catalogue bounds', () => {
  const query = discoveryQuery({ floorId: id, type: 'MEETING_ROOM', capacity: '1000', amenityIds: [id, id], date: '2028-02-29', start: '23:00', end: '24:00' });
  assert.deepEqual(query.amenityIds, [id]);
  assert.equal(query.capacity, 1000);
  assert.equal(query.end, '24:00');
  assert.match(discoveryQuery({}).date, /^\d{4}-\d{2}-\d{2}$/);
});
test('F23 rejects malformed, ambiguous or oversized filters', () => {
  for (const query of [{ floorId: 'bad' }, { type: 'ANY' }, { capacity: '0' }, { capacity: '1001' }, { capacity: ['2', '3'] }, { capacity: '1e2' }, { date: '2026-02-29' }, { date: ['2026-12-03'] }, { start: '09:00' }, { end: '10:00' }, { start: '24:00', end: '24:00' }, { start: '11:00', end: '10:00' }, { start: '9:00', end: '10:00' }, { amenityIds: [id, id, id, id, id] }, { amenityIds: ['bad'] }, { status: 'ALL' }]) assert.throws(() => discoveryQuery(query), invalid);
});
test('F23 uses the F22 hierarchy, date-only opening, full interval and exclusive end', () => {
  const snapshot: OperatingSnapshot = { active: true, building: { windows: fullWeek(), closures: [] }, floor: { mode: 'WEEKLY', windows: [{ weekday: 4, startMinute: 540, endMinute: 1080 }], closures: [] }, space: { mode: 'INHERIT', windows: [], closures: [] } };
  const query = discoveryQuery({ date: '2026-12-03', start: '09:00', end: '18:00' });
  assert.equal(matchesOperating(snapshot, query), true);
  assert.equal(matchesOperating(snapshot, { ...query, end: '18:01' }), false);
  assert.equal(matchesOperating(snapshot, discoveryQuery({ date: '2026-12-03' })), true);
  snapshot.floor!.closures.push(query.date);
  assert.equal(matchesOperating(snapshot, query), false);
  snapshot.floor!.closures = []; snapshot.building.closures.push(query.date);
  assert.equal(matchesOperating(snapshot, query), false);
  snapshot.building.closures = []; snapshot.active = false;
  assert.equal(matchesOperating(snapshot, query), false);
});
test('F23 signed page is scoped to query and limits reject repeated/unbounded requests', () => {
  const security = { hmac: (purpose: string, value: string) => createHmac('sha256', 'synthetic').update(purpose + value).digest('base64url') };
  const page = resetPage({ limit: '1' }, 'member+building+all filters+limit1', security);
  const cursor = resetCursor({ id, createdAt: new Date('2026-12-03T00:00Z') }, page.scope, security);
  assert.equal(resetPage({ limit: '1', cursor }, 'member+building+all filters+limit1', security).boundary?.id, id);
  assert.throws(() => resetPage({ cursor }, 'changed member or filter', security), invalid);
  for (const limit of ['0', '51', '200', ['20', '20']]) assert.throws(() => resetPage({ limit }, 'scope', security), invalid);
});
