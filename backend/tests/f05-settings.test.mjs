import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { validateBootstrapSettings } from '../scripts/bootstrap-settings.mjs';

test('F05 bootstrap input: exact target, 60-minute bounded window and no inherited overrides', () => {
  const now = Date.now();
  const good = {
    BOOTSTRAP_TARGET: 'test',
    BOOTSTRAP_EMAIL: 'initial-admin.test@space-hub.invalid',
    BOOTSTRAP_NAME: 'Space Hub test initial operator',
    BOOTSTRAP_PASSWORD: randomBytes(32).toString('base64url'),
    BOOTSTRAP_CREATED_AT: new Date(now).toISOString(),
    BOOTSTRAP_EXPIRES_AT: new Date(now + 3600000).toISOString()
  };
  assert.equal(validateBootstrapSettings(good, 'test', {}, now).email === good.BOOTSTRAP_EMAIL, true);
  for (const mutation of [
    { BOOTSTRAP_TARGET: 'dev' },
    { BOOTSTRAP_PASSWORD: 'REPLACE_SECRET' },
    { BOOTSTRAP_EMAIL: 'someone@company.example' },
    { BOOTSTRAP_CREATED_AT: new Date(now + 1).toISOString() },
    { BOOTSTRAP_EXPIRES_AT: new Date(now).toISOString() },
    { BOOTSTRAP_EXPIRES_AT: new Date(now + 3600001).toISOString() },
    { BOOTSTRAP_CREATED_AT: 'not-a-date' },
    { EXTRA_PATH: '/tmp/anything' }
  ]) assert.throws(() => validateBootstrapSettings({ ...good, ...mutation }, 'test', {}, now));
  for (const key of Object.keys(good)) assert.throws(() => validateBootstrapSettings(good, 'test', { [key]: good[key] }, now));
  assert.throws(() => validateBootstrapSettings(good, 'dev', {}, now));
});
