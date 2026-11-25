import assert from 'node:assert/strict';
import test from 'node:test';
import { AuthError, AuthSecurity } from '../src/modules/auth/auth-security.js';
import { floorCursor, floorInput, floorPage } from '../src/modules/buildings/floor-policy.js';

const invalid = (error: unknown) => error instanceof AuthError && error.code === 'VALIDATION_FAILED';
const security = new AuthSecurity({ target: 'test', secret: 'A'.repeat(43), origin: 'http://127.0.0.1:5174', secure: false });

test('F19 free floor names normalize whitespace and ASCII keys without alias merging', () => {
  assert.deepEqual(floorInput({ name: '  B1\u3000 Annex  ', sortOrder: 0 }), { name: 'B1 Annex', nameKey: 'b1 annex', sortOrder: 0 });
  assert.deepEqual(floorInput({ name: '別관', sortOrder: 9999, expectedVersion: 1 }, true), { name: '別관', nameKey: '別관', sortOrder: 9999, expectedVersion: 1 });
  assert.notEqual(floorInput({ name: 'B1', sortOrder: 0 }).nameKey, floorInput({ name: '지하1층', sortOrder: 0 }).nameKey);
  assert.equal(floorInput({ name: '😀'.repeat(100), sortOrder: 0 }).name.length, 200);
});

test('F19 rejects missing fields controls invalid ranges and relation/authority injection', () => {
  for (const value of [
    {}, { name: 'B1' }, { name: '', sortOrder: 0 }, { name: 'a'.repeat(101), sortOrder: 0 },
    { name: 'B1\n', sortOrder: 0 },
    ...[-1, 10000, 0.5, NaN, '0', null].map(sortOrder => ({ name: 'B1', sortOrder })),
    ...['id', 'buildingId', 'version', 'status', 'role', 'nameKey'].map(key => ({ name: 'B1', sortOrder: 0, [key]: 'injected' }))
  ]) assert.throws(() => floorInput(value), invalid);
  for (const expectedVersion of [0, -1, 0.5, '1', Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => floorInput({ name: 'B1', sortOrder: 0, expectedVersion }, true), invalid);
  }
});

test('F19 ascending cursor binds all sort keys parent actor and member/admin scope', () => {
  const scope = JSON.stringify(['floors', 'actor', 'parent', false]);
  const page = floorPage({ limit: '1' }, scope, security);
  const row = {
    sortOrder: 12,
    createdAt: new Date('2026-11-25T00:00:00.000Z'),
    id: '00000000-0000-4000-8000-000000000001'
  };
  const cursor = floorCursor(row, page.scope, security);
  const decoded = floorPage({ cursor }, scope, security);
  assert.deepEqual(decoded.boundary, { sortOrder: row.sortOrder, at: row.createdAt, id: row.id });
  assert.equal(floorPage({}, scope, security).limit, 20);
  for (const changed of [scope.replace('actor', 'other'), scope.replace('parent', 'other'), scope.replace('false', 'true')]) {
    assert.throws(() => floorPage({ cursor }, changed, security), invalid);
  }
  for (const query of [{ limit: '51' }, { limit: '0' }, { status: 'ALL' }, { cursor: cursor + 'x' }]) {
    assert.throws(() => floorPage(query, scope, security), invalid);
  }
});
