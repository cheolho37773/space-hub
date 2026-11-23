import { randomBytes, randomUUID } from 'node:crypto';
import { createTargetClient, assertDatabaseIdentity } from './bootstrap-settings.mjs';
import { loadTargetEnv } from './settings.mjs';
import { loadAuthSettings } from './auth-settings.mjs';
import { createMfaFixture } from './f17-qa-fixture.mjs';
import { AuthSecurity, tokenHash } from '../dist/src/modules/auth/auth-security.js';
import { PrismaService } from '../dist/src/common/prisma/prisma.service.js';
import { readRuntimeConfig } from '../dist/src/common/config/runtime.js';
import { hashPassword, verifyPassword } from '../dist/src/modules/auth/password.service.js';
import { createPendingMemberWithinTransaction } from '../dist/src/modules/members/pending-member.js';

export function createReviewBrowser() {
  const cookies = new Map();
  let csrf;
  const api = {
    async request(path, method = 'GET', body, headers = {}) {
      if (![
        '/api/auth/', '/api/admin/membership-applications', '/api/membership/application',
        '/api/admin/members', '/api/admin/password-reset-requests'
      ].some(prefix => path.startsWith(prefix)) || path.includes('#')) {
        throw new Error('Test API path required');
      }
      const response = await fetch('http://127.0.0.1:3001' + path, {
        method,
        headers: {
          Connection: 'close',
          Origin: 'http://127.0.0.1:5174',
          ...(cookies.size ? { Cookie: [...cookies].map(([key, value]) => key + '=' + value).join('; ') } : {}),
          ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...headers
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(10000)
      });
      for (const cookie of response.headers.getSetCookie()) {
        const pair = cookie.split(';')[0];
        const at = pair.indexOf('=');
        if (pair.slice(at + 1)) cookies.set(pair.slice(0, at), pair.slice(at + 1));
        else cookies.delete(pair.slice(0, at));
      }
      const value = response.status === 204 ? null : await response.json();
      const auth = value?.auth ?? value;
      if (auth?.csrfToken) csrf = auth.csrfToken;
      return { status: response.status, body: value, headers: response.headers };
    },
    auth(path, method = 'GET', body, headers = {}) {
      return api.request('/api/auth/' + path, method, body, headers);
    },
    snapshot() {
      return { cookie: [...cookies].map(([key, value]) => key + '=' + value).join('; '), csrf };
    }
  };
  return api;
}

export async function createReviewFixture() {
  const client = createTargetClient('migrate', 'test');
  await client.connect();
  try {
    await assertDatabaseIdentity(client, 'test');
  } catch {
    await client.end();
    throw new Error('F08 test ownership failed');
  }
  const candidates = new Map();
  const mfa = await createMfaFixture();
  const prisma = new PrismaService(readRuntimeConfig(loadTargetEnv('app', 'test')));
  let closed = false;

  async function reviewBaseline() {
    const rows = {};
    const ids = [...candidates.values()].map(value => value.id).filter(Boolean);
    for (const table of ['membership_reviews', 'membership_review_events']) {
      rows[table] = (await client.query(
        `SELECT to_jsonb(t) AS value FROM app.${table} t WHERE NOT("userId"=ANY($1::uuid[])) ORDER BY to_jsonb(t)::text`,
        [ids]
      )).rows;
    }
    return JSON.stringify(rows);
  }
  const before = await reviewBaseline();

  function own(candidate) {
    const email = typeof candidate === 'string' ? candidate : candidate?.email;
    const value = typeof email === 'string' ? candidates.get(email.trim().toLowerCase()) : null;
    if (!value) throw new Error('F08 fixture candidate ownership mismatch');
    return value;
  }

  async function claim(candidate) {
    const value = own(candidate);
    const user = (await client.query('SELECT id FROM app.users WHERE email=$1', [value.body.email])).rows[0];
    if (value.id && user?.id !== value.id) throw new Error('F08 claimed user changed');
    if (user) value.id = user.id;
    return value;
  }

  const api = {
    async candidate(overrides = {}) {
      if (Object.keys(overrides).some(key => !['name', 'department', 'password'].includes(key))) {
        throw new Error('Unsupported F08 synthetic candidate override');
      }
      const body = {
        email: `f08.${randomUUID()}@space-hub.invalid`,
        password: 'Synthetic ' + randomBytes(24).toString('base64url'),
        name: 'F08 Synthetic applicant',
        noticeVersion: 'local-signup-v1',
        ...overrides
      };
      const exists = (await client.query('SELECT id FROM app.users WHERE email=$1', [body.email])).rowCount;
      if (exists) throw new Error('F08 candidate must be new');
      candidates.set(body.email, { body, id: null });
      return body;
    },
    async directPending(overrides = {}) {
      const body = await api.candidate(overrides);
      const passwordHash = await hashPassword(body.password);
      await prisma.$transaction(tx => createPendingMemberWithinTransaction(
        tx,
        { email: body.email, name: body.name, ...(body.department?.trim() ? { department: body.department.trim() } : {}) },
        'SIGNUP_PENDING_APPROVAL',
        passwordHash
      ));
      await claim(body);
      return body;
    },
    createOperator() {
      return mfa.create();
    },
    otp(seed, offset = 0) {
      return mfa.otp(seed, offset);
    },
    ageFresh(operator) {
      return mfa.ageFresh(operator);
    },
    changeOperator(operator, change) {
      return mfa.change(operator, change);
    },
    async inspect(candidate) {
      const value = await claim(candidate);
      if (!value.id) return { created: false };
      const row = (await client.query(
        'SELECT u.status,u.role,u.name,u.department,c."passwordHash" FROM app.users u LEFT JOIN app.password_credentials c ON c."userId"=u.id WHERE u.id=$1',
        [value.id]
      )).rows[0];
      const reviews = (await client.query(
        'SELECT id,round,version,status,source,"snapshotName","snapshotDepartment","rejectionReason","legacyDecisionUnknown" FROM app.membership_reviews WHERE "userId"=$1 ORDER BY round',
        [value.id]
      )).rows;
      const events = (await client.query(
        'SELECT kind FROM app.membership_review_events WHERE "userId"=$1 ORDER BY "createdAt",id', [value.id]
      )).rows;
      const originalEventCount = (await client.query(
        'SELECT count(*)::int AS count FROM app.member_security_events WHERE "userId"=$1', [value.id]
      )).rows[0].count;
      return {
        created: true,
        memberStatus: row.status,
        memberRole: row.role,
        passwordOriginalMatches: await verifyPassword(value.body.password, row.passwordHash),
        originalMemberEventCount: originalEventCount,
        reviews,
        reviewEventKinds: events.map(event => event.kind)
      };
    },
    async budget(candidate, operator) {
      const security = new AuthSecurity(loadAuthSettings('test'));
      const window = 900000;
      const bucket = Math.floor(Date.now() / window);
      const count = async (domain, subject) => (await client.query(
        'SELECT count FROM app.auth_throttles WHERE key=$1',
        [tokenHash(security.hmac(domain, `${bucket}:${subject}`))]
      )).rows[0]?.count ?? 0;
      const resubmitIpCount = await count('membership-resubmit-ip', '127.0.0.1');
      const signupIpCount = await count('signup-ip', '127.0.0.1');
      const result = {
        resubmitIpCount,
        resubmitIpRemaining: Math.max(0, 30 - resubmitIpCount),
        signupIpCount,
        signupIpRemaining: Math.max(0, 10 - signupIpCount),
        resetAt: new Date((bucket + 1) * window).toISOString()
      };
      if (candidate) {
        const value = await claim(candidate);
        if (!value.id) throw new Error('Claimed candidate required');
        const memberCount = await count('membership-resubmit-member', value.id);
        Object.assign(result, { resubmitMemberCount: memberCount, resubmitMemberRemaining: Math.max(0, 3 - memberCount) });
      }
      if (operator) {
        const actorCount = await count('membership-review-actor', operator.id);
        Object.assign(result, { reviewActorCount: actorCount, reviewActorRemaining: Math.max(0, 100 - actorCount) });
      }
      return result;
    },
    async close() {
      if (closed) return;
      try {
        await client.query('BEGIN');
        for (const value of candidates.values()) {
          const user = (await client.query('SELECT id FROM app.users WHERE email=$1 FOR UPDATE', [value.body.email])).rows[0];
          if (!user) continue;
          if (value.id && value.id !== user.id) throw new Error('F08 cleanup user ownership changed');
          for (const table of [
            'membership_review_events', 'membership_reviews', 'mfa_security_events',
            'offline_mfa_recovery_requests', 'mfa_recovery_codes', 'mfa_enrollments',
            'mfa_factors', 'sessions', 'password_credentials', 'member_security_events'
          ]) {
            await client.query(`DELETE FROM app.${table} WHERE "userId"=$1`, [user.id]);
          }
          await client.query('DELETE FROM app.users WHERE id=$1', [user.id]);
        }
        await client.query('COMMIT');
        if (await reviewBaseline() !== before) throw new Error('Existing review baseline changed');
        await mfa.close();
      } catch {
        await client.query('ROLLBACK').catch(() => {});
        throw new Error('F08 own fixture cleanup/preservation failed; values hidden');
      } finally {
        closed = true;
        await prisma.$disconnect();
        await client.end();
      }
    }
  };
  return api;
}
