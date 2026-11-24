import assert from 'node:assert/strict';
import test from 'node:test';
import { AuthError, AuthSecurity } from '../src/modules/auth/auth-security.js';
import { buildingInput, buildingLiteralPattern, buildingName, buildingQuery, buildingTransition, buildingVersion } from '../src/modules/buildings/building-policy.js';
import { resetCursor, resetPage } from '../src/modules/auth/password-reset-policy.js';

const invalid = (error: unknown) => error instanceof AuthError && error.code === 'VALIDATION_FAILED';

test('F18 input canonical whitespace and ASCII-only case key, bounded plain text and optional fields', () => {
  assert.deepEqual(buildingInput({
    name: '  A\u3000\u00a0B  ',
    address: '  Synthetic address  ',
    locationGuide: '\n Synthetic\tguide\n'
  }), {
    name: 'A B',
    nameKey: 'a b',
    address: 'Synthetic address',
    locationGuide: 'Synthetic\tguide'
  });
  assert.deepEqual(buildingInput({ name: 'Ａ É 에이' }), { name: 'Ａ É 에이', nameKey: 'Ａ É 에이', address: null, locationGuide: null });
  assert.equal(buildingInput({ name: 'x', address: ' ', locationGuide: null }).address, null);
  assert.equal(buildingName('😀'.repeat(100)).name.length, 200);
  assert.equal(buildingName('a' + ' '.repeat(101) + 'b').name, 'a b');
  assert.equal(buildingVersion(Number.MAX_SAFE_INTEGER), Number.MAX_SAFE_INTEGER);
  assert.equal(buildingTransition({ expectedVersion: 1, reason: '  Synthetic\n\treason  ' }).reason, 'Synthetic\n\treason');
  assert.equal(buildingTransition({ expectedVersion: 1, reason: 'a'.repeat(500) }).reason.length, 500);
});

test('F18 rejects authority/timeZone/status/version injection, controls and invalid shapes', () => {
  for (const value of [
    {}, { name: '' }, { name: 'a'.repeat(101) }, { name: 'x\ny' }, { name: 'x', address: '\t' },
    { name: 'x', locationGuide: '\0' }, { name: 'x', address: 'a'.repeat(301) },
    { name: 'x', locationGuide: 'a'.repeat(1001) },
    ...['id', 'userId', 'role', 'companyId', 'timeZone', 'status', 'version', 'nameKey'].map(key => ({ name: 'x', [key]: 'injected' }))
  ]) assert.throws(() => buildingInput(value), invalid);
  assert.throws(() => buildingInput({ name: 'x', expectedVersion: 1 }, true), invalid);
  for (const reason of ['', ' ', '\0', 'x\vy', 'a'.repeat(501)]) {
    assert.throws(() => buildingTransition({ expectedVersion: 1, reason }), invalid);
  }
  for (const version of [0, -1, 1.5, NaN, Number.MAX_SAFE_INTEGER + 1, '1']) {
    assert.throws(() => buildingVersion(version), invalid);
  }
});

test('F18 literal search and signed page scopes bind actor, read kind and filters', () => {
  assert.equal(buildingLiteralPattern('%_\\'), '%\\%\\_\\\\%');
  assert.equal(buildingQuery({}, false).status, 'ACTIVE');
  assert.equal(buildingQuery({}, true).status, 'ALL');
  assert.throws(() => buildingQuery({ status: 'ALL' }, false), invalid);
  assert.throws(() => buildingQuery({ status: 'INVALID' }, true), invalid);
  const security = new AuthSecurity({ target: 'test', secret: 'A'.repeat(43), origin: 'http://127.0.0.1:5174', secure: false });
  const scope = JSON.stringify(['buildings', 'actor-a', false, 'ACTIVE', 'text']);
  const page = resetPage({ limit: '1' }, scope, security);
  const cursor = resetCursor({ id: '00000000-0000-4000-8000-000000000001', createdAt: new Date('2026-11-24T00:00:00.000Z') }, page.scope, security);
  assert.ok(resetPage({ cursor }, scope, security).boundary);
  for (const changed of [scope.replace('actor-a', 'actor-b'), scope.replace('false', 'true'), scope.replace('ACTIVE', 'ALL'), scope.replace('text', 'other')]) {
    assert.throws(() => resetPage({ cursor }, changed, security), invalid);
  }
});
