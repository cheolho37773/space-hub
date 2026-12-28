import assert from 'node:assert/strict';
import test from 'node:test';
import { AuthError, AuthSecurity } from '../src/modules/auth/auth-security.js';
import { requireAuthCapability } from '../src/modules/auth/auth-capability.js';
import { validMfa, requireFreshMfa } from '../src/modules/auth/mfa-freshness.js';
import type { Actor } from '../src/modules/auth/auth.service.js';
import { passwordChangeInput, resetAction, resetCursor, resetEmail, resetPage } from '../src/modules/auth/password-reset-policy.js';
import { PasswordResetThrottleService } from '../src/modules/auth/password-reset-throttle.service.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { PrismaService } from '../src/common/prisma/prisma.service.js';
import { Test } from '@nestjs/testing';

const id = '11111111-1111-4111-8111-111111111111';
const isCode = (expected: string) => (error: unknown) => error instanceof AuthError && error.code === expected;

test('F11 strict current/new/confirmation and reset input preserve password bytes and reject injected authority', () => {
  const password = '  Synthetic new password 2026  ';
  const input = { currentPassword: 'Synthetic previous password', newPassword: password, newPasswordConfirmation: password };
  assert.equal(passwordChangeInput(input).newPassword, password);
  assert.throws(() => passwordChangeInput({ ...input, newPasswordConfirmation: 'different' }), isCode('PASSWORD_CONFIRMATION_MISMATCH'));
  assert.throws(() => passwordChangeInput({ ...input, currentPassword: password }), isCode('PASSWORD_POLICY_FAILED'));
  for (const extra of [{ userId: id }, { role: 'SUPER_ADMIN' }, { mustChangePassword: false }]) {
    assert.throws(() => passwordChangeInput({ ...input, ...extra }), isCode('VALIDATION_FAILED'));
  }
  for (const next of ['short', 'x'.repeat(129), '🙂'.repeat(129), '\uD800' + 'x'.repeat(16), 'x'.repeat(16) + '\0']) {
    assert.throws(() => passwordChangeInput({ ...input, newPassword: next, newPasswordConfirmation: next }), isCode('PASSWORD_POLICY_FAILED'));
  }
  assert.equal(resetEmail({ email: ' Synthetic@space-hub.invalid ' }), 'synthetic@space-hub.invalid');
  const action = { expectedVersion: 1, operationId: id, reason: ' Synthetic\r\nreason ', identityConfirmed: true };
  assert.equal(resetAction(action, 'APPROVE').reason, 'Synthetic\nreason');
  assert.throws(() => resetAction({ ...action, identityConfirmed: false }, 'APPROVE'), isCode('VALIDATION_FAILED'));
  assert.throws(() => resetAction({ ...action, temporaryPassword: 'PRIVATE' }, 'APPROVE'), isCode('VALIDATION_FAILED'));
});

test('F11 reset page cursor is signed and bound to actor/status or request history', () => {
  const security = new AuthSecurity({ target: 'test', secret: 'A'.repeat(43), origin: 'http://127.0.0.1:5174', secure: false });
  const page = resetPage({ status: 'PENDING', limit: 1 }, 'actor-a', security, true);
  const cursor = resetCursor({ id, createdAt: new Date('2026-11-23T00:00:00.000Z') }, page.scope, security);
  assert.equal(resetPage({ status: 'PENDING', cursor }, 'actor-a', security, true).boundary!.id, id);
  for (const [value, scope] of [
    [{ status: 'ISSUED', cursor }, 'actor-a'],
    [{ status: 'PENDING', cursor }, 'actor-b'],
    [{ status: 'PENDING', cursor: cursor.slice(0, -1) + (cursor.endsWith('A') ? 'B' : 'A') }, 'actor-a'],
    [{ status: 'PENDING', cursor: cursor.split('.')[0] + '.' + '🙂'.repeat(43) }, 'actor-a'],
    [{ status: 'PENDING', limit: 51 }, 'actor-a'],
    [{ status: 'PENDING', limit: '1' }, 'actor-a']
  ] as const) assert.throws(() => resetPage(value, scope, security, true), isCode('VALIDATION_FAILED'));
  assert.throws(() => resetPage({ cursor }, 'history:' + id, security), isCode('VALIDATION_FAILED'));
});

test('F11 restricted actor denies application/MFA under both freshness policies and preserves recovery-only restriction', () => {
  const now = Date.now();
  const actor: Actor = {
    id, email: 'synthetic@space-hub.invalid', name: 'Synthetic', status: 'ACTIVE', role: 'SUPER_ADMIN',
    authVersion: 1, issuedVersion: 1, tokenHash: 'hash', revokedAt: null,
    absoluteExpiresAt: new Date(now + 1800000), idleExpiresAt: new Date(now + 1800000),
    mfaVerifiedAt: null, factorState: 'ACTIVE', factorVersion: id, mfaFactorVersion: null,
    mustChangePassword: true, resetRequestId: id, temporaryExpiresAt: new Date(now + 1800000)
  };
  assert.throws(() => requireAuthCapability(actor), isCode('PASSWORD_CHANGE_REQUIRED'));
  for (const capability of ['SESSION_READ', 'PASSWORD_CHANGE', 'LOGOUT'] as const) requireAuthCapability(actor, capability);
  assert.equal(validMfa({ ...actor, mfaVerifiedAt: new Date(now), mfaFactorVersion: id }, now), false);
  for (const policy of ['RECENT', 'DEV_SESSION'] as const) {
    assert.throws(() => requireFreshMfa(actor, now, policy), isCode('MFA_REQUIRED'));
  }
  assert.throws(() => requireAuthCapability({ ...actor, temporaryExpiresAt: new Date(now) }, 'PASSWORD_CHANGE', now), isCode('SESSION_INVALID'));
  assert.throws(() => requireAuthCapability({ ...actor, resetRequestId: null }, 'PASSWORD_CHANGE', now), isCode('SESSION_INVALID'));
  assert.throws(() => requireAuthCapability({ ...actor, mustChangePassword: false, mfaRecoveryUntil: new Date(now + 600000) }, 'PASSWORD_CHANGE', now), isCode('MFA_RECOVERY_RESTRICTED'));
});

test('F11 quotas reserve missing/known identities alike, soft-limit public identity and fail closed for IP/DB', async () => {
  let identityCount = 1;
  let ipCount = 1;
  let failed = false;
  const limits: number[] = [];
  const db = {
    $transaction: async <T>(work: (tx: { $queryRaw: (sql: TemplateStringsArray, ...values: unknown[]) => Promise<{ count: number }[]>; $executeRaw: () => Promise<number> }) => Promise<T>) => {
      if (failed) throw new Error('Synthetic database failure');
      return work({
        $queryRaw: async (_sql, ...values) => {
          const limit = Number(values[2]) - 1;
          limits.push(limit);
          return [{ count: limit === 100 ? ipCount : identityCount }];
        },
        $executeRaw: async () => 0
      });
    }
  };
  const auth = { security: { hmac: (domain: string, value: string) => domain + value } };
  const module = await Test.createTestingModule({ providers: [
    PasswordResetThrottleService,
    { provide: PrismaService, useValue: db },
    { provide: AuthService, useValue: auth }
  ] }).compile();
  try {
    const throttle = module.get(PasswordResetThrottleService);
    assert.equal(await throttle.reserve('missing@space-hub.invalid', '127.0.0.1', 'request'), true);
    identityCount = 4;
    assert.equal(await throttle.reserve('known@space-hub.invalid', '127.0.0.1', 'request'), false);
    ipCount = 101;
    await assert.rejects(() => throttle.reserve('known@space-hub.invalid', '127.0.0.1', 'request'), isCode('AUTH_RATE_LIMITED'));
    ipCount = 1;
    identityCount = 11;
    await assert.rejects(() => throttle.reserve(id, '127.0.0.1', 'change'), isCode('AUTH_RATE_LIMITED'));
    failed = true;
    await assert.rejects(() => throttle.reserve(id, '127.0.0.1', 'action'), isCode('SERVICE_NOT_READY'));
    assert.ok(limits.includes(3) && limits.includes(10) && limits.includes(100));
  } finally {
    await module.close();
  }
});
