import 'reflect-metadata';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import type { PrismaService } from '../src/common/prisma/prisma.service.js';
import { PrismaService as PrismaProvider } from '../src/common/prisma/prisma.service.js';
import { AuthService, type Actor } from '../src/modules/auth/auth.service.js';
import { AuthError } from '../src/modules/auth/auth-security.js';
import { requireFreshMfa } from '../src/modules/auth/mfa-freshness.js';
import { MembershipReviewService } from '../src/modules/membership-review/review.service.js';
import { ReviewThrottleService } from '../src/modules/membership-review/review-throttle.service.js';
import {
  rejectionReason,
  resubmissionInput,
  reviewCursor,
  reviewPage,
  reviewUuid,
  reviewVersion
} from '../src/modules/membership-review/review-policy.js';
import { createPendingMemberWithinTransaction } from '../src/modules/members/pending-member.js';
import { AppModule } from '../src/app.module.js';
import { configureHttp } from '../src/common/http/configure.js';
import { fetchClosed, syntheticConfig, syntheticMfaConfig, withBrowserCleanup } from './fixtures.js';

const actorId = '11111111-1111-4111-8111-111111111111';
const subjectId = '22222222-2222-4222-8222-222222222222';
const reviewId = '33333333-3333-4333-8333-333333333333';
const code = (expected: string) => (error: unknown) => error instanceof AuthError && error.code === expected;

test('F08 policy: Unicode reason/CRLF/controls, profile-only input, strict bounded scoped cursors', () => {
  assert.equal(rejectionReason('  Synthetic\r\nreason  '), 'Synthetic\nreason');
  assert.equal([...rejectionReason('🙂'.repeat(500))].length, 500);
  for (const value of ['', ' \n ', 'x'.repeat(501), 'x\t', 'x\0', 'x\u0085', '\uD800']) {
    assert.throws(() => rejectionReason(value), code('VALIDATION_FAILED'));
  }
  assert.equal(reviewUuid(reviewId.toUpperCase()), reviewId);
  for (const value of [null, {}, [], 'wrong-id']) assert.throws(() => reviewUuid(value), code('VALIDATION_FAILED'));
  for (const value of [0, -1, 1.5, '1', 2147483648]) assert.throws(() => reviewVersion(value), code('VALIDATION_FAILED'));
  const profile = resubmissionInput({ applicationId: reviewId, expectedVersion: 1, name: ' New ', department: '   ' }, 'member@space-hub.invalid');
  assert.equal(profile.name, 'New');
  assert.equal(profile.department, null);
  for (const extra of [{ email: 'other@space-hub.invalid' }, { password: 'PRIVATE' }, { role: 'SUPER_ADMIN' }]) {
    assert.throws(() => resubmissionInput({ applicationId: reviewId, expectedVersion: 1, name: 'Name', ...extra }, 'member@space-hub.invalid'), code('VALIDATION_FAILED'));
  }
  const at = new Date('2026-11-19T00:00:00.000Z');
  const cursor = reviewCursor({ id: reviewId, sortAt: at }, 'admin-status:PENDING');
  assert.equal(reviewPage({ cursor }, 'admin-status', true).boundary!.id, reviewId);
  for (const query of [{ cursor, status: 'REJECTED' }, { limit: '51' }, { limit: '01' }, { limit: ['2'] }, { status: 'ACTIVE' }, { userId: actorId }, { cursor: '!' }]) {
    assert.throws(() => reviewPage(query, 'admin-status', true), code('VALIDATION_FAILED'));
  }
  assert.throws(() => reviewPage({ cursor }, 'self-history:' + subjectId), code('VALIDATION_FAILED'));
});

test('F08 pending creation includes credential/member audit/review1/submission audit in one transaction capability', async () => {
  const calls: string[] = [];
  let submitted: Record<string, unknown> | undefined;
  const tx = {
    user: { create: async () => { calls.push('user'); return { id: subjectId, name: 'Synthetic', department: null }; } },
    passwordCredential: { create: async () => { calls.push('credential'); } },
    memberSecurityEvent: { create: async () => { calls.push('member-event'); } },
    membershipReview: { create: async (query: { data: Record<string, unknown> }) => { calls.push('review'); submitted = query.data; return { id: reviewId, round: 1, version: 1 }; } },
    membershipReviewEvent: { create: async (query: { data: Record<string, unknown> }) => { calls.push('review-event'); assert.equal(query.data.kind, 'SUBMITTED'); assert.equal(query.data.actorId, null); } },
    outboxEvent: { create: async (query: { data: Record<string, unknown> }) => { calls.push('outbox'); assert.equal(query.data.kind, 'MEMBERSHIP_SUBMITTED'); } }
  };
  await createPendingMemberWithinTransaction(tx as never, { email: 'synthetic@space-hub.invalid', name: 'Synthetic' }, 'DIRECT_SIGNUP_LOCAL_V1', 'private-phc', actorId);
  assert.deepEqual(calls, ['user', 'credential', 'member-event', 'review', 'review-event', 'outbox']);
  assert.equal(submitted!.round, 1);
  assert.equal(submitted!.status, 'PENDING');
  assert.equal(submitted!.source, 'DIRECT_SIGNUP');
});

test('F08 decisions: sorted User/auth/Session/Review locks, tx freshness, OCC and audit fault rollback', async () => {
  const now = new Date();
  const initial = {
    row: {
      id: reviewId, userId: subjectId, round: 1, version: 1, status: 'PENDING',
      snapshotName: 'Original', snapshotDepartment: null, source: 'DIRECT_SIGNUP',
      submittedAt: now, importedAt: null, sortAt: now, reviewedAt: null,
      rejectionReason: null, legacyDecisionUnknown: false,
      applicant: { id: subjectId, email: 'synthetic@space-hub.invalid', status: 'PENDING', role: 'MEMBER', membershipReviews: [{ id: reviewId }] },
      reviewer: null
    },
    revoked: false,
    events: 0
  };
  let state = structuredClone(initial);
  let failedAudit = false;
  let verifiedAt = new Date();
  const order: string[] = [];
  const actor = (): Actor => ({
    id: actorId, email: 'operator@space-hub.invalid', name: 'Synthetic', status: 'ACTIVE', role: 'SUPER_ADMIN',
    authVersion: 1, issuedVersion: 1, tokenHash: 'hash', revokedAt: null,
    absoluteExpiresAt: new Date(Date.now() + 28800000), idleExpiresAt: new Date(Date.now() + 1800000),
    mfaVerifiedAt: verifiedAt, factorState: 'ACTIVE', factorVersion: 'factor', mfaFactorVersion: 'factor'
  });
  const tx = {
    $queryRaw: async (sql: TemplateStringsArray, ...values: unknown[]) => { order.push(sql.join('').includes('membership_reviews') ? 'review-lock' : sql.join('').includes('sessions') ? 'session-lock' : 'user:' + values[0]); return []; },
    membershipReview: {
      findUnique: async () => state.row,
      findUniqueOrThrow: async () => state.row,
      updateMany: async (query: { data: Record<string, unknown> }) => { Object.assign(state.row, query.data); return { count: 1 }; }
    },
    user: { update: async (query: { data: { status: string } }) => { state.row.applicant.status = query.data.status; } },
    membershipReviewEvent: { create: async () => { if (failedAudit) throw new Error('PRIVATE_DB_SENTINEL'); state.events++; } },
    outboxEvent: { create: async (query: { data: Record<string, unknown> }) => { assert.equal(query.data.kind, 'MEMBERSHIP_DECIDED'); } },
    session: { updateMany: async () => { state.revoked = true; } }
  };
  const db = {
    membershipReview: { findUnique: async () => ({ userId: subjectId }) },
    $transaction: async (work: (tx: unknown) => Promise<unknown>) => {
      const before = structuredClone(state);
      try { return await work(tx); } catch (error) { state = before; throw error; }
    }
  } as unknown as PrismaService;
  const auth = {
    requireFreshMfa,
    authenticate: async () => actor(),
    actorInTransaction: async () => { order.push('actor-recheck'); return actor(); },
    lockMfaRows: async (_tx: unknown, id: string) => { order.push('mfa:' + id); },
    security: { origin: () => {}, csrf: () => {}, sessionToken: () => 'token' }
  } as unknown as AuthService;
  const throttle = { reserve: async () => {} } as unknown as ReviewThrottleService;
  const service = new MembershipReviewService(db, auth, throttle);
  const req = { ip: '127.0.0.1' } as Request;
  const res = { locals: { requestId: actorId } } as unknown as Response;
  failedAudit = true;
  await assert.rejects(() => service.decide(req, res, reviewId, { expectedVersion: 1, reason: 'Synthetic reason' }, true), code('SERVICE_NOT_READY'));
  assert.deepEqual(state, initial);
  failedAudit = false;
  verifiedAt = new Date(Date.now() - 300001);
  await assert.rejects(() => service.decide(req, res, reviewId, { expectedVersion: 1 }, false), code('MFA_FRESH_REQUIRED'));
  assert.deepEqual(state, initial);
  verifiedAt = new Date();
  await assert.rejects(() => service.decide(req, res, reviewId, { expectedVersion: 2 }, false), code('APPLICATION_CONFLICT'));
  order.length = 0;
  const result = await service.decide(req, res, reviewId, { expectedVersion: 1, reason: '<synthetic>\nreason' }, true);
  assert.equal(result.memberStatus, 'REJECTED');
  assert.equal(result.application.rejectionReason, '<synthetic>\nreason');
  assert.equal(state.revoked, true);
  assert.equal(state.events, 1);
  assert.deepEqual(order.slice(0, 2), ['user:' + actorId, 'user:' + subjectId]);
  assert.ok(order.indexOf('mfa:' + subjectId) < order.indexOf('session-lock'));
  assert.ok(order.indexOf('review-lock') < order.indexOf('actor-recheck'));
});

test('F08 HTTP new namespaces keep no-store for auth/parser/unmatched errors and fixed private logs', async () => {
  const logs: unknown[] = [];
  const module = await Test.createTestingModule({ imports: [AppModule.register(
    syntheticConfig(),
    { target: 'test', secret: 'A'.repeat(43), origin: 'http://127.0.0.1:5174', secure: false },
    syntheticMfaConfig()
  )] }).overrideProvider(PrismaProvider).useValue(withBrowserCleanup({
    isReady: async () => true,
    $transaction: async (work: (tx: unknown) => unknown) => work({})
  })).compile();
  const app = module.createNestApplication<NestExpressApplication>({ bodyParser: false, logger: false, forceCloseConnections: true });
  configureHttp(app, record => logs.push(record));
  await app.listen(0, '127.0.0.1');
  try {
    const base = await app.getUrl();
    for (const path of ['/api/admin/membership-applications', '/api/membership/application']) {
      const response = await fetchClosed(base + path);
      assert.equal(response.status, 401);
      assert.equal(response.headers.get('cache-control'), 'no-store');
    }
    const invalid = await fetchClosed(base + '/api/membership/application/resubmit', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"name":"PRIVATE_SENTINEL"'
    });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.headers.get('cache-control'), 'no-store');
    const missing = await fetchClosed(base + '/api/admin/membership-applications/PRIVATE_SENTINEL/unmatched');
    assert.equal(missing.status, 404);
    assert.equal(missing.headers.get('cache-control'), 'no-store');
    assert.equal(JSON.stringify(logs).includes('PRIVATE_SENTINEL'), false);
  } finally {
    await app.close();
  }
});
