import assert from 'node:assert/strict';
import test from 'node:test';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { Test } from '@nestjs/testing';
import type { Request, Response } from 'express';
import { AppModule } from '../src/app.module.js';
import { readRuntimeConfig } from '../src/common/config/runtime.js';
import { PrismaService } from '../src/common/prisma/prisma.service.js';
import { AuthService, type Actor } from '../src/modules/auth/auth.service.js';
import { AuthError, tokenHash, type AuthConfig } from '../src/modules/auth/auth-security.js';
import { MfaService } from '../src/modules/auth/mfa.service.js';
import { MfaCrypto } from '../src/modules/auth/mfa-crypto.js';
import { hashPassword } from '../src/modules/auth/password.service.js';
import { MembershipReviewService } from '../src/modules/membership-review/review.service.js';
import { ReviewThrottleService } from '../src/modules/membership-review/review-throttle.service.js';
import { MemberAdministrationService } from '../src/modules/member-administration/member-admin.service.js';
import { MemberAdminThrottleService } from '../src/modules/member-administration/member-admin-throttle.service.js';
import { MemberRoleService } from '../src/modules/member-administration/member-role.service.js';
import { databaseUrl } from '../scripts/settings.mjs';
import { syntheticMfaConfig } from './fixtures.js';

const userId = '11111111-1111-4111-8111-111111111111';
const subjectId = '22222222-2222-4222-8222-222222222222';
const enrollmentId = '33333333-3333-4333-8333-333333333333';
const token = 'A'.repeat(43);
const password = 'Synthetic DEV01 password for fake provider';
const authConfig: AuthConfig = {
  target: 'dev', secret: 'E'.repeat(43), origin: 'http://127.0.0.1:43122', secure: false
};
const mfaConfig = { ...syntheticMfaConfig(), target: 'dev' as const, keyId: 'local-dev-v1' };
const isCode = (expected: string) => (error: unknown) => error instanceof AuthError && error.code === expected;
class AfterPolicyBoundary extends Error {}

async function fixture(enabled: boolean) {
  const now = Date.now();
  const actor: Actor = {
    id: userId, email: 'dev01@space-hub.invalid', name: 'Synthetic operator',
    status: 'ACTIVE', role: 'SUPER_ADMIN', authVersion: 1, issuedVersion: 1,
    tokenHash: tokenHash(token), revokedAt: null,
    absoluteExpiresAt: new Date(now + 28800000), idleExpiresAt: new Date(now + 1800000),
    mfaVerifiedAt: new Date(now - 360000), factorState: 'ACTIVE',
    factorVersion: '44444444-4444-4444-8444-444444444444',
    mfaFactorVersion: '44444444-4444-4444-8444-444444444444'
  };
  const crypto = new MfaCrypto(mfaConfig);
  const seed = crypto.seed();
  const step = Math.floor(Date.now() / 30000);
  const validCodes = new Set([-2, -1, 0, 1, 2].map(offset => crypto.code(seed, (step + offset) * 30)));
  const invalidCode = ['000000', '000001', '000002', '000003', '000004', '000005'].find(value => !validCodes.has(value))!;
  const hash = await hashPassword(password);
  let inTransaction = false;
  let policyCalls = 0;
  let passedPolicy = 0;
  let writes = 0;
  const factor = {
    state: 'ACTIVE', factorVersion: actor.factorVersion, recoveryGeneration: subjectId,
    lastAcceptedStep: 0,
    ...crypto.encrypt(seed, userId, 'factor:' + actor.factorVersion)
  };
  const tx = {
    $queryRaw: async () => [],
    user: { findUnique: async () => { throw new AfterPolicyBoundary(); } },
    membershipReview: { findUnique: async () => { throw new AfterPolicyBoundary(); } },
    passwordCredential: { findUnique: async () => ({ passwordHash: hash }) },
    mfaFactor: {
      findUnique: async () => factor,
      update: async () => {
        writes++;
        return factor;
      }
    },
    mfaEnrollment: {
      upsert: async () => { writes++; },
      findUnique: async () => ({
        id: enrollmentId, purpose: 'REPLACE', sessionHash: actor.tokenHash,
        authVersion: actor.authVersion, expiresAt: new Date(Date.now() + 120000),
        consumedAt: null, cancelledAt: null,
        ...crypto.encrypt(seed, userId, 'enrollment:REPLACE:' + enrollmentId)
      })
    },
    mfaRecoveryCode: {
      count: async () => 10,
      updateMany: async () => {
        writes++;
        return { count: 10 };
      },
      createMany: async (query: { data: { codeHash: string }[] }) => {
        assert.equal(query.data.length, 10);
        assert.ok(query.data.every(row => /^[a-f0-9]{64}$/.test(row.codeHash)));
        writes++;
      }
    },
    mfaSecurityEvent: { create: async () => ({ id: subjectId }) },
    authThrottle: { updateMany: async () => ({ count: 1 }) }
  };
  const db = {
    ...tx,
    membershipReview: { findUnique: async () => ({ userId: subjectId }) },
    $transaction: async <T>(work: (value: typeof tx) => Promise<T>) => {
      inTransaction = true;
      try {
        return await work(tx);
      } finally {
        inTransaction = false;
      }
    }
  };
  const runtime = readRuntimeConfig({
    DATABASE_URL: databaseUrl('dev', 'space_hub_app', 'Synthetic fake provider password'),
    API_HOST: '127.0.0.1', API_PORT: '43121', NODE_ENV: 'development',
    DEV_MFA_SESSION_FRESHNESS: String(enabled)
  });
  const module = await Test.createTestingModule({ imports: [AppModule.register(runtime, authConfig, mfaConfig)] })
    .overrideProvider(PrismaService).useValue(db)
    .overrideProvider(ReviewThrottleService).useValue({ reserve: async () => {} })
    .overrideProvider(MemberAdminThrottleService).useValue({ reserve: async () => {}, reserveRole: async () => {} })
    .compile();
  const auth = module.get(AuthService);
  auth.authenticate = async () => actor;
  auth.actorInTransaction = async () => actor;
  auth.lockMfaRows = async () => {};
  auth.reserveMfa = async () => 'synthetic-reservation';
  const checkFresh = auth.requireFreshMfa.bind(auth);
  auth.requireFreshMfa = (current, at) => {
    assert.equal(inTransaction, true);
    policyCalls++;
    checkFresh(current, at);
    passedPolicy++;
  };
  // Unconnected Node HTTP objects provide the real transport base without a listener.
  const socket = new Socket();
  const request = new IncomingMessage(socket) as Request;
  request.headers = {
    origin: authConfig.origin,
    cookie: 'sh_session_dev=' + token,
    'x-csrf-token': auth.security.sessionCsrf(actor.tokenHash)
  };
  Object.defineProperty(request, 'ip', { value: '127.0.0.1' });
  const response = new ServerResponse(request) as Response;
  response.locals = { requestId: enrollmentId };
  return {
    module, actor, request, response, invalidCode,
    counts: () => ({ policyCalls, passedPolicy, writes }),
    reset: () => {
      policyCalls = 0;
      passedPolicy = 0;
      writes = 0;
    },
    close: async () => {
      await module.close();
      socket.destroy();
    }
  };
}

test('DEV01 each F08/F09/F10 transaction invokes the current AuthService policy after locks', async () => {
  for (const enabled of [false, true]) {
    const value = await fixture(enabled);
    try {
      const calls = [
        () => value.module.get(MembershipReviewService).decide(value.request, value.response, enrollmentId, { expectedVersion: 1 }, false),
        () => value.module.get(MemberAdministrationService).changeStatus(value.request, value.response, subjectId, { expectedVersion: 1, reason: 'Synthetic status' }, false),
        () => value.module.get(MemberRoleService).change(value.request, value.response, subjectId, { expectedVersion: 1, role: 'SUPER_ADMIN', reason: 'Synthetic role' })
      ];
      for (const call of calls) {
        value.reset();
        await assert.rejects(call, isCode(enabled ? 'SERVICE_NOT_READY' : 'MFA_FRESH_REQUIRED'));
        assert.deepEqual(value.counts(), { policyCalls: 1, passedPolicy: enabled ? 1 : 0, writes: 0 });
      }
    } finally {
      await value.close();
    }
  }
});

test('DEV01 MFA replacement and code rotation share policy while current password/new-device/manual proof remain required', async () => {
  for (const enabled of [false, true]) {
    const value = await fixture(enabled);
    const mfa = value.module.get(MfaService);
    try {
      await assert.rejects(() => mfa.start(value.request, value.response, { password: 'Wrong synthetic password' }), isCode('MFA_INVALID'));
      assert.deepEqual(value.counts(), { policyCalls: 0, passedPolicy: 0, writes: 0 });
      value.reset();
      if (enabled) {
        const started = await mfa.start(value.request, value.response, { password });
        assert.equal(typeof started.enrollmentId, 'string');
        assert.deepEqual(value.counts(), { policyCalls: 1, passedPolicy: 1, writes: 1 });
      } else {
        await assert.rejects(() => mfa.start(value.request, value.response, { password }), isCode('MFA_FRESH_REQUIRED'));
        assert.deepEqual(value.counts(), { policyCalls: 1, passedPolicy: 0, writes: 0 });
      }
      value.reset();
      await assert.rejects(() => mfa.confirm(value.request, value.response, {
        enrollmentId, code: value.invalidCode
      }), isCode(enabled ? 'MFA_INVALID' : 'MFA_FRESH_REQUIRED'));
      assert.deepEqual(value.counts(), { policyCalls: 1, passedPolicy: enabled ? 1 : 0, writes: 0 });
      value.reset();
      if (enabled) {
        const rotated = await mfa.rotateCodes(value.request, value.response, {});
        assert.equal(rotated.recoveryCodes.length, 10);
        assert.deepEqual(value.counts(), { policyCalls: 1, passedPolicy: 1, writes: 3 });
      } else {
        await assert.rejects(() => mfa.rotateCodes(value.request, value.response, {}), isCode('MFA_FRESH_REQUIRED'));
        assert.deepEqual(value.counts(), { policyCalls: 1, passedPolicy: 0, writes: 0 });
      }
      value.reset();
      await assert.rejects(() => mfa.verify(value.request, value.response, {
        password, code: value.invalidCode
      }, true), isCode('MFA_INVALID'));
      assert.deepEqual(value.counts(), { policyCalls: 0, passedPolicy: 0, writes: 0 });
      const summary = await mfa.security(value.request);
      assert.equal(summary.freshnessPolicy, enabled ? 'DEV_SESSION' : 'RECENT');
      assert.equal(summary.freshUntil, enabled
        ? value.actor.absoluteExpiresAt.toISOString()
        : new Date(value.actor.mfaVerifiedAt!.getTime() + 300000).toISOString());
    } finally {
      await value.close();
    }
  }
});
