import assert from 'node:assert/strict';
import test from 'node:test';
import { Test } from '@nestjs/testing';
import type { ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { AuthService, type Actor } from '../src/modules/auth/auth.service.js';
import { AUTH_CONFIG, AuthError, tokenHash, type AuthConfig } from '../src/modules/auth/auth-security.js';
import { APP_CONFIG, readRuntimeConfig } from '../src/common/config/runtime.js';
import { PrismaService } from '../src/common/prisma/prisma.service.js';
import { FreshAdminMfaGuard } from '../src/modules/auth/auth.guards.js';
import { mfaFreshUntil, requireFreshMfa, validMfa } from '../src/modules/auth/mfa-freshness.js';
import { databaseUrl, runtimeConfig, validateTargetEnv } from '../scripts/settings.mjs';

const token = 'A'.repeat(43);
const authConfig: AuthConfig = {
  target: 'dev',
  secret: 'E'.repeat(43),
  origin: 'http://127.0.0.1:43122',
  secure: false
};
const isCode = (expected: string) => (error: unknown) => error instanceof AuthError && error.code === expected;

function appValues(target: 'dev' | 'test') {
  return {
    DATABASE_URL: databaseUrl(target, 'space_hub_app', 'Synthetic development policy password'),
    API_HOST: '127.0.0.1',
    API_PORT: target === 'dev' ? '43121' : '3001',
    NODE_ENV: target === 'dev' ? 'development' : 'test'
  };
}

function actor(now: number, overrides: Partial<Actor> = {}): Actor {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'dev01@space-hub.invalid',
    name: 'Synthetic operator',
    status: 'ACTIVE',
    role: 'SUPER_ADMIN',
    authVersion: 1,
    issuedVersion: 1,
    tokenHash: tokenHash(token),
    revokedAt: null,
    absoluteExpiresAt: new Date(now + 28800000),
    idleExpiresAt: new Date(now + 1800000),
    mfaVerifiedAt: new Date(now - 360000),
    factorState: 'ACTIVE',
    factorVersion: 'factor-version',
    mfaFactorVersion: 'factor-version',
    ...overrides
  };
}

test('DEV01 configuration accepts only explicit loopback dev opt-in and rejects test/inherited conflicts', () => {
  const dev = appValues('dev');
  const testValues = appValues('test');
  assert.equal(runtimeConfig(dev).mfaFreshnessPolicy, 'RECENT');
  assert.equal(runtimeConfig({ ...dev, DEV_MFA_SESSION_FRESHNESS: 'false' }).mfaFreshnessPolicy, 'RECENT');
  assert.equal(runtimeConfig({ ...dev, DEV_MFA_SESSION_FRESHNESS: 'true' }).mfaFreshnessPolicy, 'DEV_SESSION');
  assert.equal(runtimeConfig({ ...testValues, DEV_MFA_SESSION_FRESHNESS: 'false' }).mfaFreshnessPolicy, 'RECENT');
  assert.equal(validateTargetEnv('app', 'dev', { ...dev, DEV_MFA_SESSION_FRESHNESS: 'true' }).DEV_MFA_SESSION_FRESHNESS, 'true');
  assert.equal(validateTargetEnv('app', 'dev', dev, { DEV_MFA_SESSION_FRESHNESS: 'false' }).API_PORT, '43121');
  for (const input of [
    { ...testValues, DEV_MFA_SESSION_FRESHNESS: 'true' },
    { ...dev, DEV_MFA_SESSION_FRESHNESS: 'TRUE' },
    { ...dev, DEV_MFA_SESSION_FRESHNESS: '' },
    { ...dev, DEV_MFA_SESSION_FRESHNESS: '1' },
    { ...dev, DEV_MFA_SESSION_FRESHNESS: 'true', API_HOST: '0.0.0.0' },
    { ...dev, DEV_MFA_SESSION_FRESHNESS: 'true', API_PORT: '3001' },
    { ...dev, DEV_MFA_SESSION_FRESHNESS: 'true', API_PORT: '3000' },
    { ...dev, DEV_MFA_SESSION_FRESHNESS: 'true', NODE_ENV: 'production' },
    { ...dev, DEV_MFA_SESSION_FRESHNESS: 'true', NODE_ENV: 'test' }
  ]) assert.throws(() => runtimeConfig(input));
  assert.throws(() => validateTargetEnv('app', 'dev', dev, { DEV_MFA_SESSION_FRESHNESS: 'true' }));
  assert.throws(() => validateTargetEnv('app', 'dev', { ...dev, DEV_MFA_SESSION_FRESHNESS: 'true' }, { DEV_MFA_SESSION_FRESHNESS: 'false' }));
  assert.throws(() => validateTargetEnv('app', 'test', { ...dev, DEV_MFA_SESSION_FRESHNESS: 'true' }));
});

test('DEV01 pure freshness keeps exact RECENT boundary, DEV_SESSION expiry and all session/MFA invalidations', () => {
  const now = Date.now();
  const stale = actor(now);
  const recent = actor(now, { mfaVerifiedAt: new Date(now - 299999) });
  requireFreshMfa(recent, now);
  assert.throws(() => requireFreshMfa(actor(now, { mfaVerifiedAt: new Date(now - 300000) }), now), isCode('MFA_FRESH_REQUIRED'));
  requireFreshMfa(stale, now, 'DEV_SESSION');
  assert.equal(mfaFreshUntil(stale, 'DEV_SESSION', now)!.getTime(), stale.absoluteExpiresAt.getTime());
  assert.equal(mfaFreshUntil(recent, 'RECENT', now)!.getTime(), recent.mfaVerifiedAt!.getTime() + 300000);
  const nearAbsolute = actor(now, { mfaVerifiedAt: new Date(now), absoluteExpiresAt: new Date(now + 1000) });
  assert.equal(mfaFreshUntil(nearAbsolute, 'RECENT', now)!.getTime(), now + 1000);
  assert.throws(() => requireFreshMfa(stale, now, 'RECENT'), isCode('MFA_FRESH_REQUIRED'));
  for (const invalid of [
    actor(now, { revokedAt: new Date(now - 1) }),
    actor(now, { issuedVersion: 0 }),
    actor(now, { absoluteExpiresAt: new Date(now) }),
    actor(now, { idleExpiresAt: new Date(now) })
  ]) {
    assert.equal(validMfa(invalid, now), false);
    assert.equal(mfaFreshUntil(invalid, 'DEV_SESSION', now), null);
    assert.throws(() => requireFreshMfa(invalid, now, 'DEV_SESSION'), isCode('SESSION_INVALID'));
  }
  for (const invalid of [
    actor(now, { mfaVerifiedAt: null }),
    actor(now, { mfaVerifiedAt: new Date(now + 1) }),
    actor(now, { mfaFactorVersion: 'old-factor' }),
    actor(now, { factorState: 'RECOVERY_REQUIRED' }),
    actor(now, { role: 'MEMBER' }),
    actor(now, { status: 'PENDING' })
  ]) {
    assert.equal(mfaFreshUntil(invalid, 'DEV_SESSION', now), null);
    assert.throws(() => requireFreshMfa(invalid, now, 'DEV_SESSION'), isCode('MFA_REQUIRED'));
  }
  assert.throws(() => requireFreshMfa(actor(now, { mfaRecoveryUntil: new Date(now + 600000) }), now, 'DEV_SESSION'), isCode('MFA_RECOVERY_RESTRICTED'));
});

test('DEV01 AuthService DI/Guard/state/transaction checks retain session expiry and revert existing proof to RECENT', async () => {
  let current = actor(Date.now());
  const tx = {
    $queryRaw: async (sql: TemplateStringsArray) => {
      const query = sql.join('');
      if (query.includes('SELECT "userId" AS id FROM app.sessions')) return [{ id: current.id }];
      if (query.includes('SELECT u.id,u.email')) return [structuredClone(current)];
      return [];
    },
    $executeRaw: async () => 1
  };
  const db = { $transaction: async <T>(work: (value: typeof tx) => Promise<T>) => work(tx) };
  async function moduleFor(enabled?: boolean) {
    return Test.createTestingModule({ providers: [
      AuthService,
      { provide: PrismaService, useValue: db },
      { provide: AUTH_CONFIG, useValue: authConfig },
      ...(enabled === undefined ? [] : [{
        provide: APP_CONFIG,
        useValue: readRuntimeConfig({ ...appValues('dev'), DEV_MFA_SESSION_FRESHNESS: String(enabled) })
      }])
    ] }).compile();
  }
  const devModule = await moduleFor(true);
  const recentModule = await moduleFor(false);
  const legacyModule = await moduleFor();
  try {
    const dev = devModule.get(AuthService);
    const injectedDb = devModule.get(PrismaService);
    const recent = recentModule.get(AuthService);
    const legacy = legacyModule.get(AuthService);
    assert.equal(legacy.freshnessPolicy, 'RECENT');
    const request = { headers: { cookie: 'sh_session_dev=' + token } } as Request;
    const context = { switchToHttp: () => ({ getRequest: () => request }) } as ExecutionContext;
    assert.equal(await new FreshAdminMfaGuard(dev).canActivate(context), true);
    assert.equal(dev.stateFor(current).mfa.freshnessPolicy, 'DEV_SESSION');
    assert.equal(dev.stateFor(current).mfa.freshUntil, current.absoluteExpiresAt.toISOString());
    assert.equal(recent.stateFor(current).mfa.freshnessPolicy, 'RECENT');
    assert.equal(recent.stateFor(current).mfa.freshUntil, new Date(current.mfaVerifiedAt!.getTime() + 300000).toISOString());
    await assert.rejects(() => new FreshAdminMfaGuard(recent).canActivate(context), isCode('MFA_FRESH_REQUIRED'));
    const now = Date.now();
    for (const invalid of [
      actor(now, { revokedAt: new Date(now - 1) }),
      actor(now, { issuedVersion: 0 }),
      actor(now, { absoluteExpiresAt: new Date(now - 1) }),
      actor(now, { idleExpiresAt: new Date(now - 1) }),
      actor(now, { status: 'SUSPENDED' })
    ]) {
      current = invalid;
      await assert.rejects(() => dev.authenticate(request, false), isCode('SESSION_INVALID'));
      await assert.rejects(() => injectedDb.$transaction(transaction => dev.actorInTransaction(transaction, current.tokenHash)), isCode('SESSION_INVALID'));
    }
    current = actor(Date.now(), { mfaFactorVersion: 'old-factor' });
    await assert.rejects(() => new FreshAdminMfaGuard(dev).canActivate(context), isCode('MFA_REQUIRED'));
    current = actor(Date.now(), { mfaVerifiedAt: null });
    assert.equal(dev.stateFor(current).mfa.verified, false);
    assert.equal(dev.stateFor(current).mfa.freshUntil, null);
  } finally {
    await Promise.all([devModule.close(), recentModule.close(), legacyModule.close()]);
  }
});
