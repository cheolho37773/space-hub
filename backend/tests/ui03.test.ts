import assert from 'node:assert/strict';
import test from 'node:test';
import { AuthError, AuthSecurity } from '../src/modules/auth/auth-security.js';
import { activationInput } from '../src/modules/buildings/activation-policy.js';
import { issueConfirmation, verifyConfirmation } from '../src/modules/buildings/deletion-policy.js';

const security = new AuthSecurity({ target: 'test', secret: 'A'.repeat(43), origin: 'http://127.0.0.1:5174', secure: false });
const code = (expected: string) => (error: unknown) => error instanceof AuthError && error.code === expected;

test('UI03 activation requires one normalized reason and no subset or authority input', () => {
  assert.deepEqual(activationInput({ reason: '  운영 재개  ' }, false), { reason: '운영 재개', token: null });
  assert.equal(activationInput({ reason: '😀'.repeat(500) }, false).reason.length, 1000);
  for (const value of [
    { reason: '' }, { reason: 'a'.repeat(501) }, { reason: '\0' },
    { reason: 'test', floorIds: [] }, { reason: 'test', status: 'ACTIVE' },
    { reason: 'test', confirmationToken: 'injected' }
  ]) assert.throws(() => activationInput(value, false), code('VALIDATION_FAILED'));
  assert.throws(() => activationInput({ reason: 'test' }, true), code('VALIDATION_FAILED'));
});

test('UI03 activation token separates action actor reason exact snapshot and five minute deadline', () => {
  const now = 1800000000000;
  const digest = security.hmac('activation-snapshot', JSON.stringify({ id: 'a', status: 'INACTIVE', reason: 'first' }));
  const token = issueConfirmation('actor-session-building', digest, security, now, 'activation').confirmationToken;
  verifyConfirmation(token, 'actor-session-building', digest, security, now + 299999, 'activation');
  assert.throws(() => verifyConfirmation(token, 'actor-session-building', digest, security, now + 300000, 'activation'), code('ACTIVATION_PREVIEW_STALE'));
  for (const snapshot of [{ id: 'b', status: 'INACTIVE', reason: 'first' }, { id: 'a', status: 'INACTIVE', reason: 'second' }]) {
    const changed = security.hmac('activation-snapshot', JSON.stringify(snapshot));
    assert.throws(() => verifyConfirmation(token, 'actor-session-building', changed, security, now, 'activation'), code('ACTIVATION_PREVIEW_STALE'));
  }
  assert.throws(() => verifyConfirmation(token, 'other-session', digest, security, now, 'activation'), code('VALIDATION_FAILED'));
  assert.throws(() => verifyConfirmation(token, 'actor-session-building', digest, security, now), code('VALIDATION_FAILED'));
});
