import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash, randomUUID } from 'node:crypto';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { Test } from '@nestjs/testing';
import type { Request, Response } from 'express';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AuthService, type Actor } from '../src/modules/auth/auth.service.js';
import { AUTH_CONFIG, AuthError, AuthSecurity, tokenHash } from '../src/modules/auth/auth-security.js';
import { requireFreshMfa, validMfa } from '../src/modules/auth/mfa-freshness.js';
import { PrismaService } from '../src/common/prisma/prisma.service.js';
import { PasswordResetService } from '../src/modules/auth/password-reset.service.js';
import { PasswordResetThrottleService } from '../src/modules/auth/password-reset-throttle.service.js';
import { MemberAdministrationService } from '../src/modules/member-administration/member-admin.service.js';
import { hashPassword, verifyPassword } from '../src/modules/auth/password.service.js';
import { AppModule } from '../src/app.module.js';
import { configureHttp } from '../src/common/http/configure.js';
import { fetchClosed, syntheticConfig, syntheticMfaConfig, withBrowserCleanup } from './fixtures.js';

const actorId = '11111111-1111-4111-8111-111111111111';
const subjectId = '22222222-2222-4222-8222-222222222222';
const resetId = '33333333-3333-4333-8333-333333333333';
const token = 'A'.repeat(43);
const authConfig = { target: 'test' as const, secret: 'E'.repeat(43), origin: 'http://127.0.0.1:5174', secure: false };
const isCode = (expected: string) => (error: unknown) => error instanceof AuthError && error.code === expected;
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function actor(overrides: Partial<Actor> = {}): Actor {
  return {
    id: actorId, email: 'operator@space-hub.invalid', name: 'Synthetic operator',
    role: 'SUPER_ADMIN', status: 'ACTIVE', authVersion: 1, issuedVersion: 1,
    tokenHash: tokenHash(token), revokedAt: null,
    idleExpiresAt: new Date(Date.now() + 1800000), absoluteExpiresAt: new Date(Date.now() + 28800000),
    mfaVerifiedAt: new Date(), factorState: 'ACTIVE', factorVersion: actorId, mfaFactorVersion: actorId,
    ...overrides
  };
}

test('F11 real AuthService defaults deny restricted actors in authenticate and transaction, explicit capability gives limited DTO', async () => {
  let current = actor({
    mustChangePassword: true, temporaryExpiresAt: new Date(Date.now() + 600000), resetRequestId: resetId,
    mfaVerifiedAt: null, mfaFactorVersion: null
  });
  const tx = {
    $queryRaw: async (sql: TemplateStringsArray) => {
      if (sql.join('').includes('SELECT "userId" AS id')) return [{ id: current.id }];
      if (sql.join('').includes('SELECT u.id,u.email')) return [structuredClone(current)];
      return [];
    },
    $executeRaw: async () => 1
  };
  const db = { $transaction: async <T>(work: (value: typeof tx) => Promise<T>) => work(tx) };
  const module = await Test.createTestingModule({ providers: [
    AuthService, { provide: AUTH_CONFIG, useValue: authConfig }, { provide: PrismaService, useValue: db }
  ] }).compile();
  const socket = new Socket();
  const request = new IncomingMessage(socket) as Request;
  request.headers.cookie = 'sh_session_test=' + token;
  try {
    const auth = module.get(AuthService);
    const injectedDb = module.get(PrismaService);
    await assert.rejects(() => auth.authenticate(request, false), isCode('PASSWORD_CHANGE_REQUIRED'));
    await assert.rejects(() => injectedDb.$transaction(transaction => auth.actorInTransaction(transaction, current.tokenHash)), isCode('PASSWORD_CHANGE_REQUIRED'));
    for (const capability of ['SESSION_READ', 'PASSWORD_CHANGE', 'LOGOUT'] as const) {
      assert.equal((await auth.authenticate(request, false, capability)).mustChangePassword, true);
    }
    const state = auth.stateFor(current);
    assert.equal(state.access, 'PASSWORD_CHANGE_ONLY');
    assert.equal(state.passwordChangeRequired, true);
    assert.equal(state.passwordChangeExpiresAt, current.temporaryExpiresAt!.toISOString());
    assert.equal(state.mfa.verified, false);
    assert.equal(state.mfa.freshUntil, null);
    current = actor({ mfaRecoveryUntil: new Date(Date.now() + 600000), mfaVerifiedAt: null, mfaFactorVersion: null });
    await assert.rejects(() => auth.authenticate(request, false, 'PASSWORD_CHANGE'), isCode('MFA_RECOVERY_RESTRICTED'));
  } finally {
    socket.destroy();
    await module.close();
  }
});

test('F11 approval/reissue checks latest actor after request locks and commits only one secret while audit faults roll back', async () => {
  const now = new Date();
  const initialHash = await hashPassword('Synthetic original credential password');
  let state = {
    row: {
      id: resetId, userId: subjectId, status: 'PENDING', version: 1,
      credentialAuthVersionSnapshot: 1, createdAt: now, decidedAt: null as Date | null,
      issuedAt: null as Date | null, expiresAt: null as Date | null, reason: null as string | null,
      reviewer: null as { id: string; name: string } | null,
      subject: {
        id: subjectId, name: 'Synthetic member', email: 'member@space-hub.invalid', status: 'ACTIVE', role: 'MEMBER', authVersion: 1,
        credential: { mustChangePassword: false, temporaryExpiresAt: null as Date | null, resetRequestId: null as string | null }
      }
    },
    passwordHash: initialHash,
    events: [] as Record<string, unknown>[],
    revoked: false
  };
  let auditFault = false;
  let currentActor = actor();
  const order: string[] = [];
  const tx = {
    $queryRaw: async (sql: TemplateStringsArray, ...values: unknown[]) => {
      const query = sql.join('');
      order.push(query.includes('advisory') ? 'advisory' : query.includes('password_reset_requests') ? 'request' : query.includes('sessions') ? 'session' : 'user:' + values[0]);
      return [];
    },
    passwordResetRequest: {
      findUnique: async () => structuredClone(state.row),
      findMany: async () => [],
      update: async (query: { data: Record<string, unknown> }) => {
        Object.assign(state.row, query.data);
        state.row.reviewer = { id: actorId, name: 'Synthetic operator' };
        return { id: resetId };
      }
    },
    passwordResetEvent: {
      findUnique: async (query: { where: { actorId_operationId: { actorId: string; operationId: string } } }) => {
        const key = query.where.actorId_operationId;
        return state.events.some(row => row.actorId === key.actorId && row.operationId === key.operationId) ? { id: resetId } : null;
      },
      create: async (query: { data: Record<string, unknown> }) => {
        if (auditFault) throw new Error('Synthetic audit failure');
        state.events.push(query.data);
        return { id: randomUUID() };
      }
    },
    passwordCredential: {
      update: async (query: { data: { passwordHash: string; mustChangePassword: boolean; temporaryExpiresAt: Date; resetRequestId: string } }) => {
        state.passwordHash = query.data.passwordHash;
        state.row.subject.credential = {
          mustChangePassword: query.data.mustChangePassword,
          temporaryExpiresAt: query.data.temporaryExpiresAt,
          resetRequestId: query.data.resetRequestId
        };
        state.row.subject.authVersion++;
        return { userId: subjectId };
      }
    },
    session: { updateMany: async () => { state.revoked = true; return { count: 1 }; } }
  };
  const db = {
    passwordResetRequest: { findUnique: async () => ({ userId: subjectId }) },
    $transaction: async <T>(work: (value: typeof tx) => Promise<T>) => {
      const before = structuredClone(state);
      try { return await work(tx); } catch (error) { state = before; throw error; }
    }
  };
  const security = new AuthSecurity(authConfig);
  const auth = {
    security,
    authenticate: async () => actor(),
    actorInTransaction: async () => { order.push('actor-recheck'); return currentActor; },
    requireFreshMfa,
    lockMfaRows: async (_tx: unknown, id: string) => { order.push('mfa:' + id); }
  };
  const members = { admin: (value: Actor) => { if (!validMfa(value)) throw new AuthError('MFA_REQUIRED', 403); } };
  const module = await Test.createTestingModule({ providers: [
    PasswordResetService,
    { provide: PrismaService, useValue: db }, { provide: AuthService, useValue: auth },
    { provide: MemberAdministrationService, useValue: members },
    { provide: PasswordResetThrottleService, useValue: { reserve: async () => true } }
  ] }).compile();
  const socket = new Socket();
  const request = new IncomingMessage(socket) as Request;
  request.headers = { origin: authConfig.origin, cookie: 'sh_session_test=' + token, 'x-csrf-token': security.sessionCsrf(currentActor.tokenHash) };
  Object.defineProperty(request, 'ip', { value: '127.0.0.1' });
  const response = new ServerResponse(request) as Response;
  response.locals = { requestId: resetId };
  try {
    const service = module.get(PasswordResetService);
    const operationId = randomUUID();
    const body = { expectedVersion: 1, operationId, reason: 'Synthetic identity confirmation', identityConfirmed: true };
    const before = digest(state);
    auditFault = true;
    await assert.rejects(() => service.decide(request, response, resetId, body, 'APPROVE'), isCode('SERVICE_NOT_READY'));
    assert.equal(digest(state), before);
    auditFault = false;
    currentActor = actor({ mfaVerifiedAt: new Date(Date.now() - 300001) });
    await assert.rejects(() => service.decide(request, response, resetId, body, 'APPROVE'), isCode('MFA_FRESH_REQUIRED'));
    assert.equal(digest(state), before);
    currentActor = actor();
    order.length = 0;
    const granted = await service.decide(request, response, resetId, body, 'APPROVE');
    assert.equal('temporaryPassword' in granted, true);
    if (!('temporaryPassword' in granted) || typeof granted.temporaryPassword !== 'string') throw new Error('Expected private response');
    assert.equal(/^[A-Za-z0-9_-]{32}$/.test(granted.temporaryPassword), true);
    assert.equal(await verifyPassword(granted.temporaryPassword, state.passwordHash), true);
    assert.equal(state.row.subject.authVersion, 2);
    assert.equal(state.revoked, true);
    assert.equal(state.events.length, 1);
    assert.equal(state.row.expiresAt!.getTime() - state.row.issuedAt!.getTime(), 1800000);
    assert.deepEqual(order.slice(0, 3), ['advisory', 'user:' + actorId, 'user:' + subjectId]);
    assert.ok(order.indexOf('mfa:' + subjectId) < order.indexOf('session'));
    assert.ok(order.lastIndexOf('request') < order.indexOf('actor-recheck'));
    const committed = digest(state);
    await assert.rejects(() => service.decide(request, response, resetId, body, 'APPROVE'), isCode('RESET_ALREADY_PROCESSED'));
    assert.equal(digest(state), committed);
    const reissued = await service.decide(request, response, resetId, { ...body, expectedVersion: 2, operationId: randomUUID() }, 'REISSUE');
    assert.equal('temporaryPassword' in reissued, true);
    if (!('temporaryPassword' in reissued) || typeof reissued.temporaryPassword !== 'string') throw new Error('Expected private response');
    assert.equal(reissued.temporaryPassword !== granted.temporaryPassword, true);
    assert.equal(await verifyPassword(granted.temporaryPassword, state.passwordHash), false);
    assert.equal(await verifyPassword(reissued.temporaryPassword, state.passwordHash), true);
    assert.equal(state.row.subject.authVersion, 3);
  } finally {
    socket.destroy();
    await module.close();
  }
});

test('F11 sensitive namespaces keep no-store/no-cache for auth/parser/unmatched errors without reflecting private values', async () => {
  const logs: unknown[] = [];
  const module = await Test.createTestingModule({ imports: [AppModule.register(syntheticConfig(), authConfig, syntheticMfaConfig())] })
    .overrideProvider(PrismaService).useValue(withBrowserCleanup({ isReady: async () => true })).compile();
  const app = module.createNestApplication<NestExpressApplication>({ bodyParser: false, logger: false, forceCloseConnections: true });
  configureHttp(app, row => logs.push(row));
  await app.listen(0, '127.0.0.1');
  try {
    const base = await app.getUrl();
    const detail = await fetchClosed(base + '/api/admin/password-reset-requests/' + resetId);
    assert.equal(detail.status, 401);
    assert.equal(detail.headers.get('cache-control'), 'no-store, no-cache');
    const invalid = await fetchClosed(base + '/api/auth/password/change', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"currentPassword":"PRIVATE_SENTINEL"'
    });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.headers.get('cache-control'), 'no-store, no-cache');
    const missing = await fetchClosed(base + '/api/admin/password-reset-requests/PRIVATE_SENTINEL/unmatched');
    assert.equal(missing.status, 404);
    assert.equal(missing.headers.get('cache-control'), 'no-store, no-cache');
    assert.equal(JSON.stringify(logs).includes('PRIVATE_SENTINEL'), false);
    assert.equal(JSON.stringify(logs).includes(resetId), false);
  } finally {
    await app.close();
  }
});
