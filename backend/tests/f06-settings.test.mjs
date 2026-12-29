import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { BACKEND } from '../scripts/settings.mjs';
import { validateAuthSettings } from '../scripts/auth-settings.mjs';
test('F06 auth settings require exact target, canonical random secret and reject inherited conflict', () => {
  const values = { AUTH_TARGET: 'test', AUTH_SECRET: 'A'.repeat(43) };
  assert.equal(validateAuthSettings(values, 'test').origin, 'http://127.0.0.1:5174');
  assert.equal(validateAuthSettings({ ...values, AUTH_TARGET: 'dev' }, 'dev').origin, 'http://127.0.0.1:43122');
  for (const [input, target, inherited] of [
    [values, 'dev', {}],
    [{ ...values, AUTH_SECRET: 'REPLACE_ME' }, 'test', {}],
    [{ ...values, EXTRA: 'x' }, 'test', {}],
    [values, 'test', { AUTH_SECRET: 'B'.repeat(43) }],
    [{ ...values, AUTH_SECRET: 'B'.repeat(43) }, 'test', {}]
  ]) assert.throws(() => validateAuthSettings(input, target, inherited));
});

test('F06 launcher rejects inherited authentication target before spawning an API', () => {
  const result = spawnSync(
    process.execPath,
    ['scripts/backend.mjs', 'start', 'test'],
    {
      cwd: BACKEND,
      env: { ...process.env, AUTH_TARGET: 'dev' },
      encoding: 'utf8',
      timeout: 5000
    }
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Invalid or conflicting authentication settings/);
  assert.equal(result.stdout.includes('API_STARTED'), false);
});
