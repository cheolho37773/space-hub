import assert from 'node:assert/strict';
import test from 'node:test';
import { discoveryError, discoveryParams, filtersFrom, parseDiscovery, discoveryRequest } from '../src/features/buildings/discovery.ts';
const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
test('F23 URL filter roundtrip retains repeated amenities and validates date/interval/capacity', () => {
  const fields = filtersFrom(new URLSearchParams('date=2026-12-03&start=09%3A00&end=24%3A00&capacity=4&amenityIds='+id));
  assert.deepEqual(filtersFrom(discoveryParams(fields)), fields);
  assert.equal(discoveryError(fields), null);
  for (const extra of [{ date: '2026-02-29' }, { capacity: '1001' }, { start: '' }, { end: '08:00' }, { start: '24:00' }]) assert.ok(discoveryError({ ...fields, ...extra }));
});
test('F23 parser refuses incorrect availability scope, unrelated parents and leaked fields', () => {
  const row = { id, buildingId: id, floorId: id, name: '합성 회의실', type: 'MEETING_ROOM', capacity: 4, guide: null, amenities: [], buildingName: '합성 건물', floorName: '1층' };
  const page = { items: [row], nextCursor: null, date: '2026-12-03', availabilityScope: 'OPERATING_POLICY_ONLY' };
  assert.equal(parseDiscovery(page, id).items[0].name, row.name);
  for (const extra of [{ availabilityScope: 'BOOKABLE' }, { items: [{ ...row, status: 'ACTIVE' }] }, { items: [{ ...row, buildingId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' }] }, { items: [row, row] }, { nextCursor: false }]) assert.throws(() => parseDiscovery({ ...page, ...extra }, id));
});

test('F23 shared auth response wrapper preserves resource URL and native transport receiver', async () => {
  const abort = new AbortController();
  const result = await discoveryRequest('/api/buildings/owned/spaces/search?limit=20', abort.signal, async function(this: void, path, init) {
    assert.equal(this, undefined);
    assert.equal(path, '/api/buildings/owned/spaces/search?limit=20');
    assert.equal(init?.credentials, 'same-origin');
    return new Response(JSON.stringify({ checked: true }), { status: 200 });
  });
  assert.deepEqual(result, { checked: true });
});
