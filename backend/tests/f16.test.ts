import assert from 'node:assert/strict';
import test from 'node:test';
import { accountProfileInput } from '../src/modules/auth/account-policy.js';
import { AuthError } from '../src/modules/auth/auth-security.js';

const invalid = (error: unknown) => error instanceof AuthError && error.code === 'VALIDATION_FAILED';

test('F16 profile normalizes only name/department and accepts null or blank department', () => {
  assert.deepEqual(accountProfileInput({ name: '  Synthetic 이름  ', department: '  Test  ', expectedVersion: 1 }), {
    name: 'Synthetic 이름', department: 'Test', expectedVersion: 1
  });
  for (const department of [null, '', '   ']) {
    assert.equal(accountProfileInput({ name: 'Synthetic', department, expectedVersion: 1 }).department, null);
  }
  assert.equal(accountProfileInput({ name: 'Synthetic', department: null, expectedVersion: Number.MAX_SAFE_INTEGER }).expectedVersion, Number.MAX_SAFE_INTEGER);
});

test('F16 profile rejects email/authority injection, controls, overlength, missing fields and invalid versions', () => {
  const good = { name: 'Synthetic', department: null, expectedVersion: 1 };
  for (const input of [
    { ...good, email: 'injected@space-hub.invalid' },
    { ...good, userId: 'injected' },
    { ...good, role: 'SUPER_ADMIN' },
    { ...good, status: 'ACTIVE' },
    { ...good, name: '  ' },
    { ...good, name: 'a'.repeat(101) },
    { ...good, name: 'Synthetic\nName' },
    { ...good, department: '\n' },
    { ...good, department: 'a'.repeat(101) },
    { ...good, expectedVersion: 0 },
    { ...good, expectedVersion: 1.5 },
    { ...good, expectedVersion: Number.MAX_SAFE_INTEGER + 1 },
    { name: good.name, expectedVersion: 1 }
  ]) assert.throws(() => accountProfileInput(input), invalid);
});
