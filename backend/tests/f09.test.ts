import assert from 'node:assert/strict';
import test from 'node:test';
import type { Request, Response } from 'express';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/common/prisma/prisma.service.js';
import { configureHttp } from '../src/common/http/configure.js';
import { AuthError } from '../src/modules/auth/auth-security.js';
import { requireFreshMfa } from '../src/modules/auth/mfa-freshness.js';
import type { Actor, AuthService } from '../src/modules/auth/auth.service.js';
import { MemberAdministrationService } from '../src/modules/member-administration/member-admin.service.js';
import { MemberAdminThrottleService } from '../src/modules/member-administration/member-admin-throttle.service.js';
import {
  literalMemberPattern,
  memberCursor,
  memberHistoryPage,
  memberPage,
  memberSearch
} from '../src/modules/member-administration/member-admin-policy.js';
import { rejectionReason } from '../src/modules/membership-review/review-policy.js';
import { fetchClosed, syntheticConfig, syntheticMfaConfig, withBrowserCleanup } from './fixtures.js';

const actorId = '11111111-1111-4111-8111-111111111111';
const subjectId = '22222222-2222-4222-8222-222222222222';
const code = (expected: string) => (error: unknown) => error instanceof AuthError && error.code === expected;

test('F09 strict search/Unicode reasons and canonical scoped cursors preserve literal wildcards and hide q', () => {
  assert.equal(memberSearch({ q: '  Name  ', status: 'SUSPENDED', role: 'SUPER_ADMIN' }).q, 'Name');
  assert.equal(memberSearch({ q: '  ' }).q, '');
  assert.equal(literalMemberPattern('a%_\\b'), '%a\\%\\_\\\\b%');
  for (const input of [null, [], { q: 'x' }, { q: '🙂'.repeat(255) }, { q: 'ab\t' }, { q: '\uD800ab' }, { status: ['ACTIVE'] }, { role: 'OWNER' }, { userId: subjectId }]) {
    assert.throws(() => memberSearch(input), code('VALIDATION_FAILED'));
  }
  const scope = 'HMAC_SCOPE_WITHOUT_SEARCH_TEXT';
  const cursor = memberCursor({ id: subjectId, createdAt: new Date('2026-11-19T00:00:00.000Z') }, scope);
  assert.equal(memberPage(1, cursor, scope).boundary!.id, subjectId);
  assert.throws(() => memberPage(1, cursor, 'OTHER_FILTER'), code('VALIDATION_FAILED'));
  for (const limit of [0, 51, '20', 1.5, null]) assert.throws(() => memberPage(limit, undefined, scope), code('VALIDATION_FAILED'));
  assert.throws(() => memberHistoryPage({ limit: ['2'] }, scope), code('VALIDATION_FAILED'));
  assert.throws(() => memberPage(1, cursor + '=', scope), code('VALIDATION_FAILED'));
  assert.equal(rejectionReason('  Synthetic\r\nreason  '), 'Synthetic\nreason');
  assert.equal([...rejectionReason('🙂'.repeat(500))].length, 500);
  for (const reason of ['', 'x'.repeat(501), 'x\t', '\uD800']) assert.throws(() => rejectionReason(reason), code('VALIDATION_FAILED'));
});

test('F09 status transactions: advisory first, sorted auth locks, fresh/OCC/origin/admin checks and atomic audit rollback', async () => {
  const initial = {
    row: {
      id: subjectId,
      email: 'synthetic@space-hub.invalid',
      name: 'Synthetic',
      department: null,
      status: 'ACTIVE',
      role: 'MEMBER',
      createdAt: new Date(),
      statusVersion: 1
    },
    events: [] as { action: string; nextVersion: number; previousStatus: string; nextStatus: string }[],
    revoked: false
  };
  let state = structuredClone(initial);
  let auditFault = false;
  let verifiedAt = new Date();
  let activeAdmins = 2;
  const order: string[] = [];
  const actor = (): Actor => ({
    id: actorId, email: 'operator@space-hub.invalid', name: 'Synthetic operator', status: 'ACTIVE', role: 'SUPER_ADMIN',
    authVersion: 1, issuedVersion: 1, tokenHash: 'hash', revokedAt: null,
    absoluteExpiresAt: new Date(Date.now() + 28800000), idleExpiresAt: new Date(Date.now() + 1800000),
    mfaVerifiedAt: verifiedAt, factorState: 'ACTIVE', factorVersion: 'factor', mfaFactorVersion: 'factor'
  });
  const tx = {
    passwordCredential: { count: async () => 1 },
    reservation: { count: async () => 0 },
    $queryRaw: async (sql: TemplateStringsArray, ...values: unknown[]) => {
      const query = sql.join('');
      order.push(query.includes('advisory') ? 'advisory' : query.includes('sessions') ? 'session' : 'user:' + values[0]);
      return [];
    },
    user: {
      findUnique: async () => state.row,
      count: async () => activeAdmins,
      updateMany: async (query: { data: { status: string } }) => {
        state.row.status = query.data.status;
        state.row.statusVersion++;
        return { count: 1 };
      }
    },
    memberStatusEvent: {
      findFirst: async () => state.events.at(-1) ?? null,
      create: async (query: { data: typeof state.events[number] }) => {
        if (auditFault) throw new Error('PRIVATE_AUDIT_SENTINEL');
        state.events.push(query.data);
      }
    },
    session: { updateMany: async () => { state.revoked = true; } }
  };
  const db = {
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
  const service = new MemberAdministrationService(db, auth, { reserve: async () => {} } as unknown as MemberAdminThrottleService);
  const request = {} as Request;
  const response = { locals: { requestId: actorId } } as unknown as Response;
  const body = { expectedVersion: 1, reason: '<Synthetic>\nreason' };

  auditFault = true;
  await assert.rejects(() => service.changeStatus(request, response, subjectId, body, false), code('SERVICE_NOT_READY'));
  assert.deepEqual(state, initial);
  auditFault = false;
  verifiedAt = new Date(Date.now() - 300000);
  await assert.rejects(() => service.changeStatus(request, response, subjectId, body, false), code('MFA_FRESH_REQUIRED'));
  verifiedAt = new Date();
  await assert.rejects(() => service.changeStatus(request, response, subjectId, { ...body, expectedVersion: 2 }, false), code('MEMBER_STATUS_CONFLICT'));
  await assert.rejects(() => service.changeStatus(request, response, actorId, body, false), code('SELF_SUSPENSION_FORBIDDEN'));
  state.row.role = 'SUPER_ADMIN';
  activeAdmins = 1;
  await assert.rejects(() => service.changeStatus(request, response, subjectId, body, false), code('LAST_ADMIN_PROTECTED'));
  state.row = structuredClone(initial.row);
  state.row.status = 'SUSPENDED';
  await assert.rejects(() => service.changeStatus(request, response, subjectId, body, true), code('STATUS_ORIGIN_UNKNOWN'));
  state = structuredClone(initial);
  order.length = 0;
  const suspended = await service.changeStatus(request, response, subjectId, body, false);
  assert.equal(suspended.member.status, 'SUSPENDED');
  assert.equal(suspended.member.statusVersion, 2);
  assert.equal(suspended.member.suspensionOrigin, 'F09');
  assert.equal(state.revoked, true);
  assert.equal(state.events.length, 1);
  assert.deepEqual(order.slice(0, 3), ['advisory', 'user:' + actorId, 'user:' + subjectId]);
  assert.ok(order.indexOf('mfa:' + subjectId) < order.indexOf('session'));
  assert.ok(order.indexOf('session') < order.indexOf('actor-recheck'));
  const reactivated = await service.changeStatus(request, response, subjectId, { expectedVersion: 2, reason: 'Synthetic restoration' }, true);
  assert.equal(reactivated.member.status, 'ACTIVE');
  assert.equal(reactivated.member.statusVersion, 3);
  assert.equal(state.events.length, 2);
});

test('F09 search/status throttles have distinct HMAC purposes and fail closed', async () => {
  const domains: string[] = [];
  let count = 1;
  let broken = false;
  const db = {
    $transaction: async (work: (tx: unknown) => Promise<unknown>) => {
      if (broken) throw new Error('PRIVATE_DB_SENTINEL');
      return work({ $queryRaw: async () => [{ count }], $executeRaw: async () => 0 });
    }
  } as unknown as PrismaService;
  const auth = { security: { hmac: (domain: string) => { domains.push(domain); return domain; } } } as unknown as AuthService;
  const throttle = new MemberAdminThrottleService(db, auth);
  await throttle.reserve(actorId, true);
  await throttle.reserve(actorId, false);
  assert.deepEqual(domains, ['member-admin-search', 'member-admin-status']);
  count = 61;
  await assert.rejects(() => throttle.reserve(actorId, true), code('AUTH_RATE_LIMITED'));
  await throttle.reserve(actorId, false);
  broken = true;
  await assert.rejects(() => throttle.reserve(actorId, false), code('SERVICE_NOT_READY'));
});

test('F09 HTTP namespace parser/auth/unmatched errors are no-store with fixed private logs', async () => {
  const logs: unknown[] = [];
  const module = await Test.createTestingModule({ imports: [AppModule.register(
    syntheticConfig(),
    { target: 'test', secret: 'A'.repeat(43), origin: 'http://127.0.0.1:5174', secure: false },
    syntheticMfaConfig()
  )] }).overrideProvider(PrismaService).useValue(withBrowserCleanup({ isReady: async () => true })).compile();
  const app = module.createNestApplication<NestExpressApplication>({ bodyParser: false, logger: false, forceCloseConnections: true });
  configureHttp(app, record => logs.push(record));
  await app.listen(0, '127.0.0.1');
  try {
    const base = await app.getUrl();
    const unauthorized = await fetchClosed(base + '/api/admin/members/search', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(unauthorized.status, 401);
    assert.equal(unauthorized.headers.get('cache-control'), 'no-store');
    const invalid = await fetchClosed(base + '/api/admin/members/search', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"q":"PRIVATE_SENTINEL"' });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.headers.get('cache-control'), 'no-store');
    const missing = await fetchClosed(base + '/api/admin/members/PRIVATE_SENTINEL/unmatched');
    assert.equal(missing.status, 404);
    assert.equal(missing.headers.get('cache-control'), 'no-store');
    assert.equal(JSON.stringify(logs).includes('PRIVATE_SENTINEL'), false);
  } finally {
    await app.close();
  }
});
