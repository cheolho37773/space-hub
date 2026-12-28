import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import type { Client } from 'pg';
import type { PrismaService } from '../src/common/prisma/prisma.service.js';
import { MembersService, PUBLIC_MEMBER_SELECT, MemberOperationError } from '../src/modules/members/members.service.js';
import { canManageMembers, canUseService, normalizeEmail, pendingMemberInput } from '../src/modules/members/member-policy.js';
import { hashPassword, verifyPassword } from '../src/modules/auth/password.service.js';
import { PasswordCredentialsService } from '../src/modules/auth/password-credentials.service.js';
import { bootstrapAdmin, bootstrapWithinTransaction, prepareBootstrap, BootstrapError } from '../src/modules/bootstrap/bootstrap.js';
import { MemberRole, MemberStatus } from '../src/generated/prisma/enums.js';

test('F05 canonical email and strict member input; no role/status/hash injection', () => {
  assert.equal(normalizeEmail('  Person+tag@Example.INVALID  '), 'person+tag@example.invalid');
  for (const email of [
    null,
    '',
    'missing-at',
    'a b@host.invalid',
    '.a@host.invalid',
    'a..b@host.invalid',
    'a.@host.invalid',
    `a@${'d'.repeat(64)}.invalid`,
    'a@-host.invalid',
    'a@host-.invalid',
    `a@${'d'.repeat(240)}.invalid`
  ]) assert.throws(() => normalizeEmail(email), { message: 'Invalid member input' });
  assert.deepEqual(pendingMemberInput({
    email: 'a@example.invalid',
    name: ' Member ',
    department: ' Team '
  }), {
    email: 'a@example.invalid',
    name: 'Member',
    department: 'Team'
  });
  for (const injected of [
    { role: 'SUPER_ADMIN' },
    { status: 'ACTIVE' },
    { passwordHash: 'SECRET_SENTINEL' },
    { actor: 'anything' }
  ]) {
    assert.throws(() => pendingMemberInput({
      email: 'a@example.invalid',
      name: 'Member',
      ...injected
    }), { message: 'Invalid member input' });
  }
  for (const input of [
    null,
    [],
    Object.create({ email: 'a@example.invalid' }),
    { email: 'a@example.invalid', name: '' },
    { email: 'a@example.invalid', name: 'bad\nname' }
  ]) assert.throws(() => pendingMemberInput(input));
  assert.deepEqual(Object.values(MemberStatus), ['PENDING', 'ACTIVE', 'REJECTED', 'SUSPENDED', 'WITHDRAWN']);
  assert.deepEqual(Object.values(MemberRole), ['MEMBER', 'SUPER_ADMIN']);
});

test('F05 trusted member permission matrix: all states and both roles', () => {
  for (const status of Object.values(MemberStatus)) for (const role of Object.values(MemberRole)) {
    assert.equal(canUseService({ status, role }), status === 'ACTIVE');
    assert.equal(canManageMembers({ status, role }), status === 'ACTIVE' && role === 'SUPER_ADMIN');
  }
  assert.equal(canUseService(null), false);
  assert.equal(canManageMembers(undefined), false);
});

test('F05 Argon2id: PHC parameters, randomized salts, correct/wrong password, bounded malformed inputs', async () => {
  const password = randomBytes(32).toString('base64url');
  const [first, second] = await Promise.all([hashPassword(password), hashPassword(password)]);
  assert.equal(first.startsWith('$argon2id$v=19$m=19456,t=2,p=1$'), true);
  assert.equal(first !== second, true);
  assert.equal(await verifyPassword(password, first), true);
  assert.equal(await verifyPassword(password, second), true);
  assert.equal(await verifyPassword('wrong-password', first), false);
  const started = performance.now();
  for (const malformed of [
    null,
    '',
    '$argon2i$v=19$m=19456,t=2,p=1$salt$hash',
    first.replace('m=19456', 'm=4294967295'),
    first.replace('t=2', 't=1000000'),
    first.replace('p=1', 'p=16'),
    first.replace('v=19', 'v=16'),
    `${first}$extra`,
    first.slice(0, -1),
    'x'.repeat(100000)
  ]) assert.equal(await verifyPassword(password, malformed), false);
  assert.equal(performance.now() - started < 1000, true, 'Malformed cost requests must be rejected before KDF');
  assert.equal(await verifyPassword('a'.repeat(1025), first), false);
  await assert.rejects(hashPassword(''), { message: 'Invalid password input' });
});

test('F05 member creation uses a single transaction, fixed state, safe select and sanitized errors', async () => {
  const calls: string[] = [];
  const fake = {
    $transaction: async (work: (tx: unknown) => Promise<unknown>) => {
      calls.push('transaction');
      return work({
        user: {
          create: async (query: { data: { status: string; role: string }; select: unknown }) => {
            assert.equal(query.data.status, 'PENDING');
            assert.equal(query.data.role, 'MEMBER');
            assert.equal(query.select, PUBLIC_MEMBER_SELECT);
            calls.push('user');
            return {
              id: 'user-id',
              status: 'PENDING',
              role: 'MEMBER'
            };
          }
        }, memberSecurityEvent: {
          create: async (query: {
            data: {
              userId: string;
              kind: string;
              reasonCode: string
            }
          }) => {
            assert.equal(query.data.userId, 'user-id');
            assert.equal(query.data.kind, 'MEMBER_CREATED');
            assert.equal(query.data.reasonCode, 'SIGNUP_PENDING_APPROVAL');
            calls.push('event');
            return { id: 'event-id' };
          }
        },
        membershipReview: {
          create: async () => {
            calls.push('review');
            return { id: 'review-id', round: 1, version: 1 };
          }
        },
        membershipReviewEvent: {
          create: async () => {
            calls.push('review-event');
            return { id: 'review-event-id' };
          }
        },
        outboxEvent: { create: async () => { calls.push('outbox'); return { id: 'outbox-id' }; } }
      });
    }
  };
  const member = await new MembersService(fake as unknown as PrismaService).createPendingMember({ email: 'a@example.invalid', name: 'Member' });
  assert.deepEqual(calls, ['transaction', 'user', 'event', 'review', 'review-event', 'outbox']);
  assert.equal('passwordHash' in member, false);
  assert.equal('credential' in PUBLIC_MEMBER_SELECT, false);
  await assert.rejects(new MembersService({
    $transaction: async () => {
      throw Object.assign(new Error('SECRET_SENTINEL'), { code: 'P2002' });
    }
  } as unknown as PrismaService).createPendingMember({ email: 'a@example.invalid', name: 'Member' }), (error: unknown) => error instanceof MemberOperationError && error.message === 'EMAIL_UNAVAILABLE'
    && !JSON.stringify(error).includes('SECRET_SENTINEL'));
});

test('F05 credential create has no upsert/reset and never returns stored PHC', async () => {
  let stored = '';
  const fake = {
    passwordCredential: {
      create: async (query: { data: { passwordHash: string }; select: unknown }) => {
        stored = query.data.passwordHash;
        assert.deepEqual(query.select, { userId: true });
        return { userId: 'user-id' };
      }, findUnique: async () => ({ passwordHash: stored })
    }
  };
  const service = new PasswordCredentialsService(fake as unknown as PrismaService);
  assert.equal(await service.create('user-id', 'synthetic-password'), undefined);
  assert.equal(await service.verify('user-id', 'synthetic-password'), true);
  assert.equal(await service.verify('user-id', 'wrong-password'), false);
});

test('F05 bootstrap rolls back safely and permanently rejects completion or existing users', async () => {
  for (const scenario of ['complete', 'existing', 'failure', 'success']) {
    const calls: string[] = [];
    const fake = {
      query: async (sql: string) => {
        calls.push(sql);
        if (sql.startsWith('SELECT "initializedAt"')) return { rowCount: 1, rows: [{ initializedAt: scenario === 'complete' ? new Date() : null, initialUserId: null }] };
        if (sql.startsWith('SELECT count')) return { rows: [{ count: scenario === 'existing' ? 1 : 0 }] };
        if (sql.startsWith('INSERT INTO app.member_security_events') && scenario === 'failure') throw new Error('SECRET_SENTINEL database payload');
        return { rowCount: 1, rows: [] };
      }
    };
    const action = bootstrapAdmin(fake as unknown as Client, {
      email: 'initial-admin.test@space-hub.invalid',
      name: 'Test operator',
      password: randomBytes(32).toString('base64url'),
      expiresAt: Date.now() + 3600000
    });
    if (scenario === 'success') {
      await action;
      assert.equal(calls.at(-1), 'COMMIT');
    }
    else {
      await assert.rejects(action, (error: unknown) => error instanceof BootstrapError
        && error.code === ({
          complete: 'BOOTSTRAP_COMPLETE',
          existing: 'EXISTING_MEMBERS',
          failure: 'BOOTSTRAP_FAILED'
        }[scenario])
        && !error.message.includes('SECRET_SENTINEL'));
      assert.equal(calls.at(-1), 'ROLLBACK');
    }
    assert.equal(calls.some(sql => sql.includes('FOR UPDATE')), true);
    if (scenario !== 'complete') assert.equal(calls.includes('LOCK TABLE app.users IN SHARE ROW EXCLUSIVE MODE'), true);
  }
});


test('F05 bootstrap expiry is rechecked after preparation and after lock waits before writes', async t => {
  const start = Date.now();
  t.mock.timers.enable({ apis: ['Date'], now: start });
  for (const scenario of ['after-preparation', 'during-lock-wait']) {
    t.mock.timers.setTime(start);
    const prepared = await prepareBootstrap({
      email: 'initial-admin.test@space-hub.invalid',
      name: 'Test operator',
      password: randomBytes(32).toString('base64url'),
      expiresAt: start + 1000
    });
    if (scenario === 'after-preparation') t.mock.timers.setTime(start + 1000);
    const queries: string[] = [];
    const fake = {
      query: async (sql: string) => {
        queries.push(sql);
        if (sql.startsWith('SELECT "initializedAt"')) return { rowCount: 1, rows: [{ initializedAt: null, initialUserId: null }] };
        if (sql.startsWith('LOCK TABLE') && scenario === 'during-lock-wait') t.mock.timers.setTime(start + 1001);
        if (sql.startsWith('SELECT count')) return { rows: [{ count: 0 }] };
        return { rowCount: 1, rows: [] };
      }
    };
    await assert.rejects(bootstrapWithinTransaction(fake as unknown as Client, prepared), (error: unknown) => error instanceof BootstrapError && error.code === 'BOOTSTRAP_EXPIRED');
    assert.equal(queries.some(sql => sql.startsWith('INSERT') || sql.startsWith('UPDATE')), false);
  }
});
