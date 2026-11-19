// Test-only synthetic candidates and scoped cleanup. Never print returned credentials.
import { randomBytes, randomUUID } from 'node:crypto';
import { createTargetClient, assertDatabaseIdentity } from './bootstrap-settings.mjs';
import { loadAuthSettings } from './auth-settings.mjs';
import { AuthSecurity, tokenHash } from '../dist/src/modules/auth/auth-security.js';
import { verifyPassword } from '../dist/src/modules/auth/password.service.js';

export function createSignupBrowser() {
  const jar = new Map();
  let csrf;
  return {
    async request(path, method = 'GET', body, headers = {}) {
      if (!['session', 'signup', 'login', 'me', 'logout'].includes(path)) throw new Error('Test auth path required');
      const response = await fetch(`http://127.0.0.1:3001/api/auth/${path}`, {
        method,
        headers: {
          Connection: 'close',
          Origin: 'http://127.0.0.1:5174',
          ...(jar.size ? { Cookie: [...jar].map(([key, value]) => `${key}=${value}`).join('; ') } : {}),
          ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...headers
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(6000)
      });
      for (const cookie of response.headers.getSetCookie()) {
        const pair = cookie.split(';')[0], at = pair.indexOf('=');
        if (pair.slice(at + 1)) jar.set(pair.slice(0, at), pair.slice(at + 1)); else jar.delete(pair.slice(0, at));
      }
      const value = response.status === 204 ? null : await response.json();
      if (value?.csrfToken) csrf = value.csrfToken;
      return {
        status: response.status,
        body: value,
        headers: response.headers
      };
    },
    hasSession: () => jar.has('sh_session_test'),
  };
}

export async function createSignupFixture() {
  const client = createTargetClient('migrate', 'test');
  await client.connect();
  try {
    await assertDatabaseIdentity(client, 'test');
  } catch {
    await client.end();
    throw new Error('Test signup database ownership check failed');
  }
  const candidates = new Map();
  let closed = false;
  const requireOwned = candidate => {
    const email = typeof candidate === 'string' ? candidate : candidate?.email;
    if (typeof email !== 'string' || !candidates.has(email.trim().toLowerCase())) throw new Error('Signup fixture ownership mismatch');
    return candidates.get(email.trim().toLowerCase());
  };
  async function existingSnapshot() {
    const emails = [...candidates.keys()];
    const users = (await client.query('SELECT to_jsonb(u) AS value FROM app.users u WHERE NOT(email=ANY($1::text[])) ORDER BY id', [emails])).rows;
    const credentials = (await client.query('SELECT to_jsonb(c) AS value FROM app.password_credentials c JOIN app.users u ON u.id=c."userId" WHERE NOT(u.email=ANY($1::text[])) ORDER BY c."userId"', [emails])).rows;
    const events = (await client.query('SELECT to_jsonb(e) AS value FROM app.member_security_events e JOIN app.users u ON u.id=e."userId" WHERE NOT(u.email=ANY($1::text[])) ORDER BY e.id', [emails])).rows;
    const bootstrap = (await client.query('SELECT to_jsonb(s) AS value FROM app.bootstrap_state s ORDER BY id')).rows;
    return JSON.stringify({
      users,
      credentials,
      events,
      bootstrap
    });
  }
  const before = await existingSnapshot();
  const api = {
    candidate(overrides = {}) {
      if (Object.keys(overrides).some(key => !['password', 'name', 'department'].includes(key))) throw new Error('Unsupported signup fixture override');
      const value = {
        email: `f07.${randomUUID()}@space-hub.invalid`,
        password: `Synthetic ${randomBytes(18).toString('base64url')}`,
        name: 'F07 Synthetic signup',
        noticeVersion: 'local-signup-v1',
        ...overrides
      };
      candidates.set(value.email, { ...value });
      return value;
    },
    async inspect(candidate) {
      const own = requireOwned(candidate);
      const row = (await client.query('SELECT u.id,u.status,u.role,u.department,c."passwordHash" FROM app.users u LEFT JOIN app.password_credentials c ON c."userId"=u.id WHERE u.email=$1', [own.email])).rows[0];
      if (!row) return { created: false };
      const event = (await client.query('SELECT kind,"nextStatus","reasonCode","actorId" FROM app.member_security_events WHERE "userId"=$1', [row.id])).rows;
      const sessions = (await client.query('SELECT count(*)::int AS count FROM app.sessions WHERE "userId"=$1', [row.id])).rows[0].count;
      return {
        created: true,
        status: row.status,
        role: row.role,
        departmentPresent: row.department !== null,
        departmentMatches: row.department === (typeof own.department === 'string' && own.department.trim() ? own.department.trim() : null),
        credentialPresent: typeof row.passwordHash === 'string',
        argon2id: row.passwordHash?.startsWith('$argon2id$v=19$m=19456,t=2,p=1$') ?? false,
        passwordOriginalMatches: await verifyPassword(own.password, row.passwordHash),
        eventCount: event.length,
        noticeEventCorrect: event.length === 1 && event[0].kind === 'MEMBER_CREATED' && event[0].nextStatus === 'PENDING'
          && event[0].reasonCode === 'DIRECT_SIGNUP_LOCAL_V1'
          && event[0].actorId === null,
        sessions
      };
    },
    async budget(candidate) {
      const window = 900000, bucket = Math.floor(Date.now() / window), security = new AuthSecurity(loadAuthSettings('test'));
      const count = async (domain, value) => {
        const key = tokenHash(security.hmac(domain, `${bucket}:${value}`));
        return (await client.query('SELECT count FROM app.auth_throttles WHERE key=$1', [key])).rows[0]?.count ?? 0;
      };
      const signupIpCount = await count('signup-ip', '127.0.0.1'), loginIpCount = await count('throttle-ip', '127.0.0.1');
      const emailCount = candidate ? await count('signup-email', requireOwned(candidate).email) : undefined;
      return {
        signupIpCount,
        signupIpRemaining: Math.max(0, 10 - signupIpCount),
        loginIpCount,
        loginIpRemaining: Math.max(0, 100 - loginIpCount),
        ...(emailCount === undefined ? {} : { signupEmailCount: emailCount, signupEmailRemaining: Math.max(0, 3 - emailCount) }),
        resetAt: new Date((bucket + 1) * window).toISOString()
      };
    },
    async preserved() {
      return (await existingSnapshot()) === before;
    },
    async close() {
      if (closed) return;
      try {
        await client.query('BEGIN');
        for (const email of candidates.keys()) {
          const row = (await client.query('SELECT id FROM app.users WHERE email=$1 FOR UPDATE', [email])).rows[0];
          if (!row) continue;
          await client.query('DELETE FROM app.sessions WHERE "userId"=$1', [row.id]);
          await client.query('DELETE FROM app.password_credentials WHERE "userId"=$1', [row.id]);
          await client.query('DELETE FROM app.member_security_events WHERE "userId"=$1', [row.id]);
          await client.query('DELETE FROM app.users WHERE id=$1', [row.id]);
        }
        await client.query('COMMIT');
        if ((await existingSnapshot()) !== before) throw new Error('Signup fixture baseline changed');
      } catch {
        await client.query('ROLLBACK').catch(() => { });
        throw new Error('Signup fixture cleanup/preservation failed; values hidden');
      }
      finally {
        closed = true;
        await client.end();
      }
    },
  };
  return api;
}
