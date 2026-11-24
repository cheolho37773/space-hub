import assert from 'node:assert/strict';
import test from 'node:test';
import { Test } from '@nestjs/testing';
import { methodGoogle, methodNewPassword, methodPassword } from '../src/modules/auth/login-method-policy.js';
import { AuthService, type Actor } from '../src/modules/auth/auth.service.js';
import { AuthError, AUTH_CONFIG } from '../src/modules/auth/auth-security.js';
import { PrismaService } from '../src/common/prisma/prisma.service.js';

const code = (expected: string) => (error: unknown) => error instanceof AuthError && error.code === expected;

test('F15 purpose is operation-bound and authority/password-field injection is rejected', () => {
  assert.deepEqual(methodGoogle({ purpose: 'LINK', operation: 'GOOGLE_LINK' }), { purpose: 'LINK', operation: 'GOOGLE_LINK' });
  for (const operation of ['PASSWORD_ADD', 'PASSWORD_REMOVE']) {
    assert.equal(methodGoogle({ purpose: 'REAUTH', operation }).purpose, 'REAUTH');
  }
  for (const input of [
    { purpose: 'REAUTH', operation: 'GOOGLE_LINK' },
    { purpose: 'LINK', operation: 'PASSWORD_ADD' },
    { purpose: 'LINK', operation: 'GOOGLE_UNLINK' },
    { purpose: 'LINK', operation: 'GOOGLE_LINK', userId: 'injected' }
  ]) assert.throws(() => methodGoogle(input), code('VALIDATION_FAILED'));
  assert.throws(() => methodPassword({ operation: 'PASSWORD_ADD', currentPassword: 'Synthetic current' }), code('VALIDATION_FAILED'));
  assert.throws(() => methodPassword({ operation: 'GOOGLE_LINK', currentPassword: 'Synthetic current', subject: 'injected' }), code('VALIDATION_FAILED'));
});

test('F15 password addition preserves Unicode/whitespace and requires exact confirmation with existing policy', () => {
  const password = '  Synthetic Unicode 비밀번호 123  ';
  assert.equal(methodNewPassword({ newPassword: password, newPasswordConfirmation: password }) === password, true);
  assert.throws(() => methodNewPassword({ newPassword: password, newPasswordConfirmation: password.trim() }), code('PASSWORD_CONFIRMATION_MISMATCH'));
  assert.throws(() => methodNewPassword({ newPassword: 'short', newPasswordConfirmation: 'short' }), code('PASSWORD_POLICY_FAILED'));
});

test('F15 Google primary assurance reflects actual MFA and preserves recovery/F11 restrictions', async () => {
  const module = await Test.createTestingModule({
    providers: [
      AuthService,
      { provide: PrismaService, useValue: {} },
      {
        provide: AUTH_CONFIG,
        useValue: { target: 'test', secret: 'E'.repeat(43), origin: 'http://127.0.0.1:5174', secure: false }
      }
    ]
  }).compile();
  const auth = module.get(AuthService);
  const factor = '11111111-1111-4111-8111-111111111111';
  const actor: Actor = {
    id: factor,
    email: 'synthetic@space-hub.invalid',
    name: 'Synthetic',
    status: 'ACTIVE',
    role: 'SUPER_ADMIN',
    authVersion: 1,
    issuedVersion: 1,
    tokenHash: 'A'.repeat(64),
    revokedAt: null,
    authenticationMethod: 'GOOGLE',
    passwordLoginAvailable: true,
    googleLoginAvailable: true,
    mfaVerifiedAt: null,
    factorState: 'ACTIVE',
    factorVersion: factor,
    mfaFactorVersion: null,
    absoluteExpiresAt: new Date(Date.now() + 28800000),
    idleExpiresAt: new Date(Date.now() + 1800000)
  };
  try {
    assert.equal(auth.stateFor(actor).assurance, 'GOOGLE_ONLY');
    actor.mfaVerifiedAt = new Date();
    actor.mfaFactorVersion = factor;
    assert.equal(auth.stateFor(actor).assurance, 'GOOGLE_TOTP');
    actor.mfaRecoveryUntil = new Date(Date.now() + 300000);
    assert.equal(auth.stateFor(actor).assurance, 'RECOVERY_ONLY');
    actor.mustChangePassword = true;
    actor.resetRequestId = factor;
    actor.temporaryExpiresAt = new Date(Date.now() + 300000);
    const state = auth.stateFor(actor);
    assert.equal(state.access, 'PASSWORD_CHANGE_ONLY');
    assert.equal(state.mfa.verified, false);
  } finally {
    await module.close();
  }
});
