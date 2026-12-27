import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Request, Response } from 'express';
import type { ExecutionContext } from '@nestjs/common';
import { MfaCrypto } from '../src/modules/auth/mfa-crypto.js';
import { MfaService } from '../src/modules/auth/mfa.service.js';
import { AdminMfaGuard, ReadonlyAdminMfaGuard, FreshAdminMfaGuard, ActiveMemberGuard, requireFreshMfa, validMfa } from '../src/modules/auth/auth.guards.js';
import { AuthService, type Actor } from '../src/modules/auth/auth.service.js';
import { AuthError, tokenHash } from '../src/modules/auth/auth-security.js';
import type { PrismaService } from '../src/common/prisma/prisma.service.js';
import { syntheticMfaConfig, unitHttpApp, fetchClosed } from './fixtures.js';
const crypto = new MfaCrypto(syntheticMfaConfig()), config = {
  target: 'test' as const,
  secret: 'A'.repeat(43),
  origin: 'http://127.0.0.1:5174',
  secure: false
};
const isCode = (code: string) => (error: unknown) => error instanceof AuthError && error.code === code;
function actor(overrides: Partial<Actor> = {}): Actor {
  return {
    id: 'synthetic',
    email: 'synthetic@space-hub.invalid',
    name: 'Synthetic',
    status: 'ACTIVE',
    role: 'SUPER_ADMIN',
    authVersion: 1,
    issuedVersion: 1,
    absoluteExpiresAt: new Date(Date.now() + 28800000),
    idleExpiresAt: new Date(Date.now() + 1800000),
    tokenHash: tokenHash('A'.repeat(43)),
    familyId: '11111111-1111-4111-8111-111111111111',
    revokedAt: null,
    mfaVerifiedAt: new Date(),
    factorState: 'ACTIVE',
    factorVersion: 'factor',
    mfaFactorVersion: 'factor',
    ...overrides
  };
}
test('F17 RFC6238 SHA1 vectors, leading zero, step window/replay and malformed OTP', () => {
  const seed = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  for (const [epoch, expected] of [
    [59, '94287082'],
    [1111111109, '07081804'],
    [1111111111, '14050471'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
    [20000000000, '65353130']
  ] as const) assert.equal(crypto.code(seed, epoch, 8), expected);
  const now = 1800000000000, step = Math.floor(now / 30000);
  for (const offset of [-1, 0, 1]) assert.equal(crypto.step(seed, crypto.code(seed, (step + offset) * 30), step - 2, now), step + offset);
  assert.equal(crypto.step(seed, crypto.code(seed, (step + 2) * 30), -1, now), null);
  assert.equal(crypto.step(seed, crypto.code(seed, step * 30), step, now), null);
  for (const value of ['12345', '1234567', 'abcdef', '１２３４５６', ' 123456']) assert.equal(crypto.step(seed, value, -1, now), null);
});
test('F17 GCM binds target/user/purpose/keyId and detects ciphertext/nonce/tag tampering; recovery HMAC separate generations', () => {
  const seed = crypto.seed(), sealed = crypto.encrypt(seed, 'user', 'factor:version');
  assert.equal(crypto.decrypt(sealed, 'user', 'factor:version'), seed);
  assert.notDeepEqual(crypto.encrypt(seed, 'user', 'factor:version'), sealed);
  assert.equal(Buffer.from(sealed.nonce, 'base64url').length, 12);
  assert.equal(Buffer.from(sealed.tag, 'base64url').length, 16);
  assert.equal(JSON.stringify(sealed).includes(seed), false);
  for (const [value, user, purpose] of [
    [sealed, 'other', 'factor:version'],
    [sealed, 'user', 'enrollment:INITIAL:id'],
    [{ ...sealed, keyId: 'other' }, 'user', 'factor:version'],
    [{ ...sealed, nonce: 'A'.repeat(16) }, 'user', 'factor:version'],
    [{ ...sealed, tag: 'A'.repeat(22) }, 'user', 'factor:version'],
    [{ ...sealed, ciphertext: 'A'.repeat(sealed.ciphertext.length) }, 'user', 'factor:version']
  ] as const) assert.throws(() => crypto.decrypt(value, user, purpose));
  assert.throws(() => new MfaCrypto({ ...syntheticMfaConfig(), target: 'dev' }).decrypt(sealed, 'user', 'factor:version'));
  for (const field of ['nonce', 'tag', 'ciphertext'] as const) assert.throws(() => crypto.decrypt({ ...sealed, [field]: sealed[field] + '!' }, 'user', 'factor:version'));
  const codes = crypto.recoveryCodes();
  assert.equal(codes.length, 10);
  assert.equal(new Set(codes).size, 10);
  for (const code of codes) assert.match(code, /^(?:[A-F0-9]{5}-){7}[A-F0-9]{5}$/);
  const hash = crypto.hash('user', 'generation', codes[0]!);
  assert.match(hash, /^[a-f0-9]{64}$/);
  assert.notEqual(hash, crypto.hash('user', 'other', codes[0]!));
  assert.notEqual(hash, crypto.hash('user', 'generation', codes[0]!, 'offline-grant'));
});
test('F17 Guard/AuthState: current factor proof only, five-minute exact boundary/future rejected, recovery restricted', async () => {
  const now = Date.now();
  // Pin verification to `now`: actor() reads the clock later and could land 1ms in the future.
  assert.equal(validMfa(actor({ mfaVerifiedAt: new Date(now) }), now), true);
  requireFreshMfa(actor({ mfaVerifiedAt: new Date(now - 299999) }), now);
  assert.throws(() => requireFreshMfa(actor({ mfaVerifiedAt: new Date(now - 300000) }), now), isCode('MFA_FRESH_REQUIRED'));
  for (const value of [
    actor({ mfaVerifiedAt: new Date(now + 1) }),
    actor({ mfaFactorVersion: 'old' }),
    actor({ factorState: 'RECOVERY_REQUIRED' }),
    actor({ mfaVerifiedAt: null }),
    actor({ role: 'MEMBER' }),
    actor({ status: 'PENDING' })
  ]) assert.equal(validMfa(value, now), false);
  let current = actor(), touch: unknown;
  const auth = {
    requireFreshMfa,
authenticate: async (_req: unknown, value: unknown) => {
      touch = value;
      return current;
    }
} as unknown as AuthService, req = {} as Request, context = { switchToHttp: () => ({ getRequest: () => req }) } as ExecutionContext;
  assert.equal(await new AdminMfaGuard(auth).canActivate(context), true);
  assert.equal(touch, true);
  assert.equal(await new ReadonlyAdminMfaGuard(auth).canActivate(context), true);
  assert.equal(touch, false);
  current = actor({ mfaVerifiedAt: new Date(Date.now() - 300001) });
  await assert.rejects(() => new FreshAdminMfaGuard(auth).canActivate(context), isCode('MFA_FRESH_REQUIRED'));
  current = actor({
    mfaRecoveryUntil: new Date(Date.now() + 600000),
    mfaVerifiedAt: null,
    mfaFactorVersion: null
  });
  await assert.rejects(() => new ActiveMemberGuard(auth).canActivate(context), isCode('MFA_RECOVERY_RESTRICTED'));
  const real = new AuthService({} as PrismaService, config), proof = real.stateFor(actor());
  assert.equal(proof.assurance, 'PASSWORD_TOTP');
  assert.equal(proof.mfa.verified, true);
  assert.equal(Object.hasOwn(proof, 'factorVersion'), false);
  const recovery = real.stateFor(current);
  assert.equal(recovery.assurance, 'RECOVERY_ONLY');
  assert.equal(recovery.mfa.verified, false);
  assert.equal(recovery.mfa.freshUntil, null);
  const member = real.stateFor(actor({ role: 'MEMBER' }));
  assert.equal(member.assurance, 'PASSWORD_ONLY');
  assert.equal(member.mfa.required, false);
});
test('F17 HTTP boundary: no-store, fixed format errors, actual guard denies password-only, missing DB fails safe', async () => {
  const logs: unknown[] = [], app = await unitHttpApp(record => logs.push(record));
  try {
    const base = await app.getUrl();
    const invalid = await fetchClosed(`${base}/api/auth/mfa/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'PRIVATE_OTP_SENTINEL', role: 'SUPER_ADMIN' })
    });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.headers.get('cache-control'), 'no-store');
    assert.equal((await invalid.json() as { error: { code: string } }).error.code, 'VALIDATION_FAILED');
    for (const path of ['status', 'security']) {
      const response = await fetchClosed(`${base}/api/auth/mfa/${path}`);
      assert.equal(response.status, 401);
      assert.equal((await response.json() as { error: { code: string } }).error.code, 'SESSION_REQUIRED');
      assert.equal(response.headers.get('cache-control'), 'no-store');
    }
    assert.equal(JSON.stringify(logs).includes('PRIVATE_'), false);
  } finally {
    await app.close();
  }
});
test('F17 verify cannot refresh existing MFA proof; failed reservation/audit survives and no cookie issued', async () => {
  let current = actor(), reserved = 0, failedEvents = 0, cookies = 0;
  const auth = {
    authenticate: async () => current,
    actorInTransaction: async () => current,
    reserveMfa: async () => {
      reserved++;
      return 'key';
    },
    security: { origin: () => { }, csrf: () => { } }
  } as unknown as AuthService;
  const db = {
$transaction: async (work: (tx: unknown) => unknown) => work({}), mfaSecurityEvent: {
create: async (input: { data: { kind: string } }) => {
        assert.equal(input.data.kind, 'MFA_FAILED');
        failedEvents++;
      }
}
} as unknown as PrismaService;
  const service = new MfaService(db, auth, syntheticMfaConfig()), res = {
locals: {}, cookie: () => {
      cookies++;
    }
} as unknown as Response, req = { ip: '127.0.0.1' } as Request;
  for (const verifiedAt of [new Date(), new Date(Date.now() - 360000)]) {
    current = actor({ mfaVerifiedAt: verifiedAt });
    await assert.rejects(() => service.verify(req, res, { code: '123456' }), isCode('MFA_STATE_CONFLICT'));
  }
  assert.equal(reserved, 2);
  assert.equal(failedEvents, 2);
  assert.equal(cookies, 0);
});
