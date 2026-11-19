import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateMfaSettings } from '../scripts/mfa-settings.mjs';
test('F17 private settings require distinct canonical keys, target and inherited collision checks', () => {
  const values = {
    MFA_TARGET: 'test',
    MFA_KEY_ID: 'local-test-v1',
    MFA_ENCRYPTION_KEY: 'A'.repeat(43),
    MFA_RECOVERY_SECRET: 'E'.repeat(43)
  };
  assert.equal(validateMfaSettings(values, 'test').keyId, 'local-test-v1');
  for (const [input, target, inherited] of [
    [values, 'dev', {}],
    [{ ...values, MFA_RECOVERY_SECRET: values.MFA_ENCRYPTION_KEY }, 'test', {}],
    [{ ...values, MFA_ENCRYPTION_KEY: 'REPLACE_ME' }, 'test', {}],
    [{ ...values, MFA_RECOVERY_SECRET: 'C'.repeat(43) }, 'test', {}],
    [values, 'test', { MFA_TARGET: 'dev' }],
    [{ ...values, EXTRA: 'value' }, 'test', {}]
  ]) assert.throws(() => validateMfaSettings(input, target, inherited));
});
