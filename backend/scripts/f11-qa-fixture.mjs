import { createHash } from 'node:crypto';
import { createTargetClient, assertDatabaseIdentity } from './bootstrap-settings.mjs';
import { createMemberAdminFixture, createMemberAdminBrowser } from './f09-qa-fixture.mjs';
import { AuthSecurity, tokenHash } from '../dist/src/modules/auth/auth-security.js';
import { loadAuthSettings } from './auth-settings.mjs';
import { verifyPassword } from '../dist/src/modules/auth/password.service.js';

export const createPasswordResetBrowser = createMemberAdminBrowser;
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export async function createPasswordResetFixture() {
  const client = createTargetClient('migrate', 'test');
  await client.connect();
  await assertDatabaseIdentity(client, 'test');
  const base = await createMemberAdminFixture({ roleEvents: true });
  const owned = new Map();
  const held = new Set();
  let closed = false;
  function own(value) {
    const user = owned.get(typeof value === 'string' ? value : value?.id);
    if (!user) throw new Error('F11 synthetic ownership required');
    return user;
  }
  async function resetBaseline() {
    const result = {};
    for (const table of ['password_reset_requests', 'password_reset_events']) {
      result[table] = (await client.query(
        `SELECT to_jsonb(t) AS value FROM app.${table} t WHERE NOT("userId"=ANY($1::uuid[])) ORDER BY to_jsonb(t)::text`,
        [[...owned.keys()]]
      )).rows;
    }
    return JSON.stringify(result);
  }
  const before = await resetBaseline();
  const api = {
    async create(options = {}) {
      const user = await base.create(options);
      owned.set(user.id, user);
      user.email = user.email.replace(/^f17\./, 'f11.');
      await client.query('UPDATE app.users SET email=$1 WHERE id=$2', [user.email, user.id]);
      return user;
    },
    otp(seed, offset = 0) {
      return base.otp(seed, offset);
    },
    ageFresh(user, seconds = 300) {
      own(user);
      return base.ageFresh(user, seconds);
    },
    holdUser(user, change = {}) {
      own(user);
      return base.holdUser(user, change);
    },
    async holdAdministration() {
      const lock = createTargetClient('migrate', 'test');
      await lock.connect();
      await assertDatabaseIdentity(lock, 'test');
      await lock.query('BEGIN');
      await lock.query('SELECT pg_advisory_xact_lock(193674,9)');
      let released = false;
      const release = async (change = {}) => {
        if (released) return;
        try {
          if (Object.keys(change).some(key => !['user', 'role', 'status'].includes(key))
            || change.role !== undefined && !['MEMBER', 'SUPER_ADMIN'].includes(change.role)
            || change.status !== undefined && !['ACTIVE', 'SUSPENDED'].includes(change.status)) {
            throw new Error('Invalid owned administration lock change');
          }
          if (change.role !== undefined || change.status !== undefined) {
            const user = own(change.user);
            await lock.query('SELECT id FROM app.users WHERE id=$1 FOR UPDATE', [user.id]);
            if (change.role) await lock.query('UPDATE app.users SET role=$1 WHERE id=$2', [change.role, user.id]);
            if (change.status) await lock.query('UPDATE app.users SET status=$1 WHERE id=$2', [change.status, user.id]);
          }
          await lock.query('COMMIT');
        } catch (error) {
          await lock.query('ROLLBACK');
          throw error;
        } finally {
          released = true;
          held.delete(release);
          await lock.end();
        }
      };
      release.waiting = async () => (await client.query(`SELECT EXISTS(
        SELECT 1 FROM pg_locks WHERE locktype='advisory' AND classid=193674 AND objid=9 AND objsubid=2
          AND database=(SELECT oid FROM pg_database WHERE datname=current_database()) AND NOT granted
      ) AS waiting`)).rows[0].waiting;
      held.add(release);
      return release;
    },
    async expireTemporary(value) {
      const user = own(value);
      const credential = (await client.query('SELECT "resetRequestId" FROM app.password_credentials WHERE "userId"=$1 AND "mustChangePassword"', [user.id])).rows[0];
      if (!credential) throw new Error('Owned temporary credential required');
      await client.query('BEGIN');
      try {
        await client.query('SELECT id FROM app.users WHERE id=$1 FOR UPDATE', [user.id]);
        const expires = new Date(Date.now() - 1000);
        await client.query('UPDATE app.password_reset_requests SET "issuedAt"=$1,"expiresAt"=$2,version=version+1 WHERE id=$3 AND "userId"=$4', [new Date(expires.getTime() - 1800000), expires, credential.resetRequestId, user.id]);
        await client.query('UPDATE app.password_credentials SET "temporaryExpiresAt"=$1 WHERE "userId"=$2', [expires, user.id]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    },
    async credentialMatches(value, password) {
      const user = own(value);
      const row = (await client.query('SELECT "passwordHash" FROM app.password_credentials WHERE "userId"=$1', [user.id])).rows[0];
      return row ? verifyPassword(password, row.passwordHash) : false;
    },
    async inspect(value) {
      const user = own(value);
      const row = (await client.query('SELECT status,role,"authVersion","statusVersion" FROM app.users WHERE id=$1', [user.id])).rows[0];
      const credential = (await client.query('SELECT "passwordHash","mustChangePassword","temporaryExpiresAt","resetRequestId" FROM app.password_credentials WHERE "userId"=$1', [user.id])).rows[0];
      const mfa = {};
      for (const table of ['mfa_factors', 'mfa_enrollments', 'mfa_recovery_codes', 'offline_mfa_recovery_requests']) {
        mfa[table] = (await client.query(`SELECT to_jsonb(t) AS value FROM app.${table} t WHERE "userId"=$1 ORDER BY to_jsonb(t)::text`, [user.id])).rows;
      }
      const resetRequests = (await client.query('SELECT id,status,version,"credentialAuthVersionSnapshot","issuedAt","expiresAt" FROM app.password_reset_requests WHERE "userId"=$1 ORDER BY "createdAt",id', [user.id])).rows;
      const resetEvents = (await client.query('SELECT action,"resetRequestId","requestVersion","actorId","operationId" FROM app.password_reset_events WHERE "userId"=$1 ORDER BY "createdAt",id', [user.id])).rows;
      const activeSessions = (await client.query('SELECT count(*)::int AS count FROM app.sessions WHERE "userId"=$1 AND "revokedAt" IS NULL AND "absoluteExpiresAt">now() AND "idleExpiresAt">now()', [user.id])).rows[0].count;
      return {
        ...row,
        credentialDigest: credential ? digest(credential.passwordHash) : null,
        mfaDigest: digest(mfa),
        mustChangePassword: credential?.mustChangePassword ?? false,
        temporaryExpiresAt: credential?.temporaryExpiresAt?.toISOString() ?? null,
        resetRequestId: credential?.resetRequestId ?? null,
        resetRequests, resetEvents, activeSessions
      };
    },
    async budget(value) {
      const user = value ? own(value) : null;
      const security = new AuthSecurity(loadAuthSettings('test'));
      const bucket = Math.floor(Date.now() / 900000);
      const count = async (purpose, identity) => (await client.query('SELECT count FROM app.auth_throttles WHERE key=$1', [tokenHash(security.hmac(purpose, `${bucket}:${identity}`))])).rows[0]?.count ?? 0;
      const result = { resetAt: new Date((bucket + 1) * 900000).toISOString() };
      for (const purpose of ['request', 'action', 'change']) {
        const ip = await count('password-reset-' + purpose + '-ip', '127.0.0.1');
        result[purpose + 'IpCount'] = ip;
        result[purpose + 'IpRemaining'] = Math.max(0, 30 - ip);
        if (user) {
          const identity = await count('password-reset-' + purpose + '-identity', purpose === 'request' ? user.email : user.id);
          result[purpose + 'IdentityCount'] = identity;
          result[purpose + 'IdentityRemaining'] = Math.max(0, (purpose === 'request' ? 3 : 10) - identity);
        }
      }
      return result;
    },
    async close() {
      if (closed) return;
      try {
        for (const release of [...held]) await release();
        await client.query('BEGIN');
        await client.query('DELETE FROM app.password_reset_events WHERE "userId"=ANY($1::uuid[])', [[...owned.keys()]]);
        await client.query('UPDATE app.password_credentials SET "mustChangePassword"=false,"temporaryExpiresAt"=NULL,"resetRequestId"=NULL WHERE "userId"=ANY($1::uuid[])', [[...owned.keys()]]);
        await client.query('DELETE FROM app.password_reset_requests WHERE "userId"=ANY($1::uuid[])', [[...owned.keys()]]);
        await client.query('COMMIT');
        if (await resetBaseline() !== before) throw new Error('Existing F11 baseline changed');
        await base.close();
      } catch {
        await client.query('ROLLBACK').catch(() => {});
        throw new Error('F11 own fixture cleanup/baseline failed; values hidden');
      } finally {
        closed = true;
        await client.end();
      }
    }
  };
  return api;
}
