import assert from 'node:assert/strict';
import test from 'node:test';
import { AuthError } from '../src/modules/auth/auth-security.js';
import { resourceRateLimitDisabled } from '../src/common/config/runtime.js';
import { databaseUrl, runtimeConfig, validateTargetEnv } from '../scripts/settings.mjs';
import { createDev03Fixture, dev03Actor, dev03Runtime, dev03Values } from './dev03-fixture.js';

const isCode = (code: string) => (error: unknown) => error instanceof AuthError && error.code === code;

test('DEV03 configuration defaults strict false and accepts only explicit validated dev opt-in', () => {
  const dev = dev03Values(), testValues = dev03Values('test');
  assert.equal(runtimeConfig(dev).disableResourceRateLimit, false);
  assert.equal(runtimeConfig({ ...dev, DEV_DISABLE_RESOURCE_RATE_LIMIT: 'false' }).disableResourceRateLimit, false);
  assert.equal(runtimeConfig({ ...dev, DEV_DISABLE_RESOURCE_RATE_LIMIT: 'true' }).disableResourceRateLimit, true);
  assert.equal(runtimeConfig(testValues).disableResourceRateLimit, false);
  assert.equal(runtimeConfig({ ...testValues, DEV_DISABLE_RESOURCE_RATE_LIMIT: 'false' }).disableResourceRateLimit, false);
  assert.equal(validateTargetEnv('app', 'dev', dev, { DEV_DISABLE_RESOURCE_RATE_LIMIT: 'false' }).API_PORT, '43121');
  const enabled = { ...dev, DEV_DISABLE_RESOURCE_RATE_LIMIT: 'true' };
  assert.equal(validateTargetEnv('app', 'dev', enabled, { DEV_DISABLE_RESOURCE_RATE_LIMIT: 'true' }).DEV_DISABLE_RESOURCE_RATE_LIMIT, 'true');
  for (const value of [
    { ...testValues, DEV_DISABLE_RESOURCE_RATE_LIMIT: 'true' },
    ...['TRUE', '1', '', ' true', 'false '].map(flag => ({ ...dev, DEV_DISABLE_RESOURCE_RATE_LIMIT: flag })),
    { ...enabled, API_HOST: '0.0.0.0' }, { ...enabled, API_PORT: '3000' },
    { ...enabled, API_PORT: '3001' }, { ...enabled, NODE_ENV: 'production' },
    { ...enabled, DATABASE_URL: databaseUrl('test', 'space_hub_app', 'Synthetic DEV03 configuration credential') }
  ]) assert.throws(() => runtimeConfig(value));
  for (const [values, inherited] of [
    [dev, { DEV_DISABLE_RESOURCE_RATE_LIMIT: 'true' }],
    [enabled, { DEV_DISABLE_RESOURCE_RATE_LIMIT: 'false' }],
    [dev, { DEV_DISABLE_RESOURCE_RATE_LIMIT: '' }]
  ]) assert.throws(() => validateTargetEnv('app', 'dev', values, inherited), /Conflicting/);
  assert.throws(() => validateTargetEnv('app', 'dev', { ...dev, DEV_DISABLE_RESOURCE_RATE_LIMITS: 'true' }), /Unexpected/);
});

test('DEV03 manual config and DI cannot enable exemption outside matching dev context', async () => {
  const dev = dev03Runtime(true);
  assert.equal(resourceRateLimitDisabled(), false);
  assert.equal(resourceRateLimitDisabled({ ...dev, disableResourceRateLimit: undefined }), false);
  assert.equal(resourceRateLimitDisabled(dev), true);
  for (const value of [
    { ...dev, target: 'test' as const }, { ...dev, host: '0.0.0.0' },
    { ...dev, port: 3000 }, { ...dev, port: 3001 }, { ...dev, marker: 'F02-test' },
    { ...dev, databaseUrl: databaseUrl('test', 'space_hub_app', 'Synthetic DEV03 configuration credential') }
  ]) {
    assert.throws(() => resourceRateLimitDisabled(value));
    await assert.rejects(createDev03Fixture({ runtime: value }));
  }
  await assert.rejects(createDev03Fixture({ runtime: dev, authTarget: 'test' }));
});

test('DEV03 omitted/false keeps actual browser limiter 600/6000 reads and 60/600 writes with user/IP scope', async () => {
  for (const runtime of [undefined, dev03Runtime(false)]) {
    for (const write of [false, true]) {
      const fixture = await createDev03Fixture({ runtime });
      try {
        const limit = write ? 60 : 600, ipLimit = write ? 600 : 6000;
        for (let i = 0; i < limit; i++) await fixture.buildings.initial(fixture.request, true, write);
        await assert.rejects(() => fixture.buildings.initial(fixture.request, true, write), error => {
          return isCode('AUTH_RATE_LIMITED')(error) && error instanceof AuthError
            && error.getStatus() === 429 && Boolean(error.retryAfter && error.retryAfter > 0 && error.retryAfter <= 900);
        });
        const stats = fixture.stats();
        const purpose = write ? 'building-write' : 'building-read';
        assert.deepEqual(stats.rateCalls[0], { purpose: purpose + '-user', identity: fixture.actor().id, limit });
        assert.deepEqual(stats.rateCalls[1], { purpose: purpose + '-ip', identity: '127.0.0.1', limit: ipLimit });
        assert.equal(stats.counterWrites, limit * 2 + 1);
        assert.equal(stats.sessionWrites, 0);
      } finally {
        await fixture.close();
      }
    }
  }
});

test('DEV03 dev opt-in exceeds old limits with zero resource counters but other rate callers remain active', async () => {
  const fixture = await createDev03Fixture({ runtime: dev03Runtime(true) });
  try {
    const before = fixture.actor();
    for (let i = 0; i < 601; i++) await fixture.buildings.initial(fixture.request, true, false);
    for (let i = 0; i < 61; i++) await fixture.buildings.initial(fixture.request, true, true);
    assert.deepEqual(fixture.stats(), { rateCalls: [], counterWrites: 0, sessionWrites: 0 });
    assert.deepEqual(fixture.actor(), before);
    await fixture.auth.browser.rate('unrelated-auth-boundary', before.id, 1);
    await assert.rejects(() => fixture.auth.browser.rate('unrelated-auth-boundary', before.id, 1), isCode('AUTH_RATE_LIMITED'));
    assert.equal(fixture.stats().counterWrites, 2);
  } finally {
    await fixture.close();
  }
});

test('DEV03 exemption still applies real authenticate/MFA/fresh/Origin/CSRF before skipping counters', async () => {
  const fixture = await createDev03Fixture({ runtime: dev03Runtime(true) });
  try {
    fixture.request.headers.cookie = undefined;
    await assert.rejects(() => fixture.buildings.initial(fixture.request, true, false), isCode('SESSION_REQUIRED'));
    fixture.request.headers.cookie = 'sh_session_dev=' + 'A'.repeat(43);
    const now = Date.now();
    for (const [overrides, code] of [
      [{ status: 'PENDING' }, 'FORBIDDEN'],
      [{ role: 'MEMBER' }, 'FORBIDDEN'],
      [{ mfaVerifiedAt: null }, 'MFA_REQUIRED'],
      [{ mfaVerifiedAt: new Date(now - 300000) }, 'MFA_FRESH_REQUIRED'],
      [{ mfaRecoveryUntil: new Date(now + 600000) }, 'MFA_RECOVERY_RESTRICTED'],
      [{ revokedAt: new Date(now) }, 'SESSION_INVALID'],
      [{ idleExpiresAt: new Date(now) }, 'SESSION_INVALID'],
      [{ issuedVersion: 0 }, 'SESSION_INVALID'],
      [{ mustChangePassword: true, resetRequestId: '33333333-3333-4333-8333-333333333333', temporaryExpiresAt: new Date(now + 600000), mfaVerifiedAt: null, mfaFactorVersion: null }, 'PASSWORD_CHANGE_REQUIRED']
    ] satisfies [Parameters<typeof dev03Actor>[0], string][]) {
      fixture.setActor(overrides);
      await assert.rejects(() => fixture.buildings.initial(fixture.request, true, true), isCode(code));
    }
    fixture.setActor({});
    fixture.request.headers.origin = 'http://invalid.example';
    await assert.rejects(() => fixture.buildings.initial(fixture.request, true, true), isCode('ORIGIN_FORBIDDEN'));
    fixture.request.headers.origin = fixture.auth.security.config.origin;
    fixture.request.headers['x-csrf-token'] = 'invalid';
    await assert.rejects(() => fixture.buildings.initial(fixture.request, true, true), isCode('CSRF_INVALID'));
    assert.deepEqual(fixture.stats(), { rateCalls: [], counterWrites: 0, sessionWrites: 0 });
    fixture.setActor({ role: 'MEMBER', mfaVerifiedAt: null, mfaFactorVersion: null, factorState: null });
    await fixture.buildings.initial(fixture.request, false, false);
  } finally {
    await fixture.close();
  }
});
