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
import { MemberRoleService } from '../src/modules/member-administration/member-role.service.js';
import { memberRoleInput, roleAvailability } from '../src/modules/member-administration/member-role-policy.js';
import { fetchClosed, syntheticConfig, syntheticMfaConfig, withBrowserCleanup } from './fixtures.js';

const actorId = '11111111-1111-4111-8111-111111111111';
const subjectId = '22222222-2222-4222-8222-222222222222';
const code = (expected: string) => (error: unknown) => error instanceof AuthError && error.code === expected;

test('F10 role input accepts two roles/reasons only and availability does not read credential hashes', async () => {
  const value = { expectedVersion: 1, role: 'SUPER_ADMIN', reason: '  Synthetic\r\nreason  ' };
  assert.equal(memberRoleInput(value).reason, 'Synthetic\nreason');
  assert.equal([...memberRoleInput({ ...value, reason: '🙂'.repeat(500) }).reason].length, 500);
  for (const input of [
    [], null,
    { ...value, role: 'BUILDING_ADMIN' },
    { ...value, expectedVersion: 0 },
    { ...value, reason: '' },
    { ...value, reason: 'x'.repeat(501) },
    { ...value, reason: '\uD800' },
    { ...value, reason: 'x\t' },
    { ...value, buildingIds: [] },
    { ...value, sensitiveAccess: true },
    { ...value, password: 'PRIVATE' }
  ]) {
    assert.throws(() => memberRoleInput(input), code('VALIDATION_FAILED'));
  }
  let credentials = 0;
  const tx = {
    passwordCredential: {
      count: async (query: unknown) => {
        assert.deepEqual(query, { where: { userId: subjectId } });
        return credentials;
      }
    },
    user: { count: async () => 1 }
  };
  const row = { id: subjectId, status: 'ACTIVE', role: 'MEMBER' };
  assert.equal((await roleAvailability(tx as never, row, actorId)).roleRestrictionCode, 'ADMIN_LOGIN_METHOD_UNSUPPORTED');
  credentials = 1;
  assert.deepEqual((await roleAvailability(tx as never, row, actorId)).allowedRoleChanges, ['SUPER_ADMIN']);
  assert.equal((await roleAvailability(tx as never, row, subjectId)).roleRestrictionCode, 'SELF_ROLE_CHANGE_FORBIDDEN');
  assert.equal((await roleAvailability(tx as never, { ...row, status: 'SUSPENDED' }, actorId)).roleRestrictionCode, 'MEMBER_STATE_INVALID');
  assert.equal((await roleAvailability(tx as never, { ...row, role: 'SUPER_ADMIN' }, actorId)).roleRestrictionCode, 'LAST_ADMIN_PROTECTED');
});

test('F10 role transaction shares advisory order, rechecks actor/fresh and rolls back role/audit/session atomically', async () => {
  const initial = {
    row: {
      id: subjectId,
      email: 'synthetic@space-hub.invalid',
      name: 'Synthetic',
      department: null,
      status: 'ACTIVE',
      role: 'MEMBER',
      createdAt: new Date(),
      statusVersion: 1,
      authVersion: 4
    },
    events: [] as Record<string, unknown>[],
    revoked: false
  };
  let state = structuredClone(initial);
  let auditFault = false;
  let verifiedAt = new Date();
  let credentials = 1;
  let activeAdmins = 2;
  let actorRole = 'SUPER_ADMIN';
  const order: string[] = [];
  const actor = (): Actor => ({
    id: actorId, email: 'operator@space-hub.invalid', name: 'Synthetic operator', status: 'ACTIVE', role: actorRole,
    authVersion: 1, issuedVersion: 1, tokenHash: 'hash', revokedAt: null,
    absoluteExpiresAt: new Date(Date.now() + 28800000), idleExpiresAt: new Date(Date.now() + 1800000),
    mfaVerifiedAt: verifiedAt, factorState: 'ACTIVE', factorVersion: 'factor', mfaFactorVersion: 'factor'
  });
  const tx = {
    $queryRaw: async (sql: TemplateStringsArray, ...values: unknown[]) => {
      const query = sql.join('');
      order.push(query.includes('advisory') ? 'advisory' : query.includes('sessions') ? 'session' : 'user:' + values[0]);
      return [];
    },
    user: {
      findUnique: async (query: { where: { id: string } }) => query.where.id === actorId
        ? { ...structuredClone(state.row), id: actorId, role: 'SUPER_ADMIN' }
        : structuredClone(state.row),
      count: async () => activeAdmins,
      updateMany: async (query: { data: { role: string } }) => {
        state.row.role = query.data.role;
        state.row.statusVersion++;
        state.row.authVersion++;
        return { count: 1 };
      }
    },
    passwordCredential: { count: async () => credentials },
    reservation: { count: async () => 0 },
    memberRoleEvent: {
      create: async (query: { data: Record<string, unknown> }) => {
        if (auditFault) throw new Error('PRIVATE_AUDIT_SENTINEL');
        state.events.push(query.data);
      }
    },
    session: { updateMany: async () => { state.revoked = true; } }
  };
  const db = {
    $transaction: async (work: (tx: unknown) => Promise<unknown>) => {
      const before = structuredClone(state);
      try {
        return await work(tx);
      } catch (error) {
        state = before;
        throw error;
      }
    }
  } as unknown as PrismaService;
  const auth = {
    requireFreshMfa,
    authenticate: async () => ({ ...actor(), role: 'SUPER_ADMIN' }),
    actorInTransaction: async () => {
      order.push('actor-recheck');
      return actor();
    },
    lockMfaRows: async (_tx: unknown, id: string) => { order.push('mfa:' + id); },
    security: { origin: () => {}, csrf: () => {}, sessionToken: () => 'token' }
  } as unknown as AuthService;
  const throttle = { reserveRole: async () => {} } as unknown as MemberAdminThrottleService;
  const members = new MemberAdministrationService(db, auth, throttle);
  const service = new MemberRoleService(db, auth, members, throttle);
  const request = {} as Request;
  const response = { locals: { requestId: actorId } } as unknown as Response;
  const body = { expectedVersion: 1, role: 'SUPER_ADMIN', reason: 'Synthetic grant' };
  auditFault = true;
  await assert.rejects(() => service.change(request, response, subjectId, body), code('SERVICE_NOT_READY'));
  assert.deepEqual(state, initial);
  auditFault = false;
  verifiedAt = new Date(Date.now() - 300000);
  await assert.rejects(() => service.change(request, response, subjectId, body), code('MFA_FRESH_REQUIRED'));
  verifiedAt = new Date();
  actorRole = 'MEMBER';
  await assert.rejects(() => service.change(request, response, subjectId, body), code('FORBIDDEN'));
  actorRole = 'SUPER_ADMIN';
  await assert.rejects(() => service.change(request, response, actorId, body), code('SELF_ROLE_CHANGE_FORBIDDEN'));
  await assert.rejects(() => service.change(request, response, subjectId, { ...body, expectedVersion: 2 }), code('MEMBER_ROLE_CONFLICT'));
  credentials = 0;
  await assert.rejects(() => service.change(request, response, subjectId, body), code('ADMIN_LOGIN_METHOD_UNSUPPORTED'));
  credentials = 1;
  order.length = 0;
  const granted = await service.change(request, response, subjectId, body);
  assert.equal(granted.member.role, 'SUPER_ADMIN');
  assert.equal(granted.member.status, 'ACTIVE');
  assert.equal(granted.member.statusVersion, 2);
  assert.equal(Object.hasOwn(granted.member, 'authVersion'), false);
  assert.equal(state.row.authVersion, 5);
  assert.equal(state.events[0]!.previousRole, 'MEMBER');
  assert.equal(state.revoked, true);
  assert.deepEqual(order.slice(0, 3), ['advisory', 'user:' + actorId, 'user:' + subjectId]);
  assert.ok(order.indexOf('mfa:' + subjectId) < order.indexOf('session'));
  assert.ok(order.indexOf('session') < order.indexOf('actor-recheck'));
  activeAdmins = 1;
  await assert.rejects(() => service.change(request, response, subjectId, { expectedVersion: 2, role: 'MEMBER', reason: 'Synthetic revoke' }), code('LAST_ADMIN_PROTECTED'));
});

test('F10 role quota uses a separate purpose and fails closed', async () => {
  let count = 1;
  let broken = false;
  const domains: string[] = [];
  const db = {
    $transaction: async (work: (tx: unknown) => Promise<unknown>) => {
      if (broken) throw new Error('PRIVATE_DB_SENTINEL');
      return work({ $queryRaw: async () => [{ count }], $executeRaw: async () => 0 });
    }
  } as unknown as PrismaService;
  const auth = {
    security: {
      hmac: (domain: string) => {
        domains.push(domain);
        return domain;
      }
    }
  } as unknown as AuthService;
  const throttle = new MemberAdminThrottleService(db, auth);
  await throttle.reserveRole(actorId);
  assert.deepEqual(domains, ['member-admin-role']);
  count = 101;
  await assert.rejects(() => throttle.reserveRole(actorId), code('AUTH_RATE_LIMITED'));
  broken = true;
  await assert.rejects(() => throttle.reserveRole(actorId), code('SERVICE_NOT_READY'));
});

test('F10 role endpoints keep no-store on auth/parser errors without logging reason or id', async () => {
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
    const history = await fetchClosed(base + '/api/admin/members/' + subjectId + '/role-history');
    assert.equal(history.status, 401);
    assert.equal(history.headers.get('cache-control'), 'no-store');
    const bad = await fetchClosed(base + '/api/admin/members/' + subjectId + '/role', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"reason":"PRIVATE_SENTINEL"' });
    assert.equal(bad.status, 400);
    assert.equal(bad.headers.get('cache-control'), 'no-store');
    assert.equal(JSON.stringify(logs).includes(subjectId), false);
    assert.equal(JSON.stringify(logs).includes('PRIVATE_SENTINEL'), false);
  } finally {
    await app.close();
  }
});
