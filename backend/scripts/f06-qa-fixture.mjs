// Test-only capabilities. Credentials/tokens are returned in memory, never printed.
import { randomBytes, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { BACKEND, readPrivateEnv, loadTargetEnv } from './settings.mjs';
import { createTargetClient, assertDatabaseIdentity } from './bootstrap-settings.mjs';
import { hashPassword } from '../dist/src/modules/auth/password.service.js';
import { tokenHash } from '../dist/src/modules/auth/auth-security.js';
import { AuthSecurity } from '../dist/src/modules/auth/auth-security.js';
import { loadAuthSettings } from './auth-settings.mjs';
export function readTestLogin() {
  // Bootstrap's one-hour deadline governs initial provisioning, not account login.
  const input = readPrivateEnv(join(BACKEND, '.env.bootstrap.test'));
  if (input.BOOTSTRAP_TARGET !== 'test' || input.BOOTSTRAP_EMAIL !== 'initial-admin.test@space-hub.invalid'
    || !/^[A-Za-z0-9_-]{43}$/.test(input.BOOTSTRAP_PASSWORD ?? '')) throw new Error('Test login unavailable; values hidden');
  return { email: input.BOOTSTRAP_EMAIL, password: input.BOOTSTRAP_PASSWORD };
}
export async function createTestFixture() {
  const client = createTargetClient('migrate', 'test');
  await client.connect();
  try {
    await assertDatabaseIdentity(client, 'test');

  } catch {
    await client.end();
    throw new Error('Test database ownership check failed');

  }
  const owned = new Set();
  const tokenHashes = new Set();
  const requireOwned = id => {
    if (!owned.has(id)) throw new Error('Fixture ownership mismatch');
  };
  const api = {
    async create({ status = 'ACTIVE', role = 'MEMBER' } = {}) {
      if (!['ACTIVE', 'PENDING', 'REJECTED', 'SUSPENDED', 'WITHDRAWN'].includes(status)
        || !['MEMBER', 'SUPER_ADMIN'].includes(role)) throw new Error('Invalid fixture state');
      const id = randomUUID(), email = `f06.${randomUUID()}@space-hub.invalid`, password = randomBytes(32).toString('base64url'), passwordHash = await hashPassword(password);
      await client.query('BEGIN');
      try {
        await client.query('INSERT INTO app.users(id,email,name,status,role,"updatedAt") VALUES($1,$2,$3,$4,$5,now())', [id, email, 'F06 Synthetic member', status, role]);
        await client.query('INSERT INTO app.password_credentials("userId","passwordHash") VALUES($1,$2)', [id, passwordHash]);
        await client.query('COMMIT');
        owned.add(id);
        return {
          id,
          email,
          password
        };
      } catch {
        await client.query('ROLLBACK');
        throw new Error('Fixture creation failed');
      }
    },
    async change(id, { status, role, email, credential } = {}) {
      requireOwned(id);
      if (status !== undefined && !['ACTIVE', 'PENDING', 'REJECTED', 'SUSPENDED', 'WITHDRAWN'].includes(status)
        || role !== undefined && !['MEMBER', 'SUPER_ADMIN'].includes(role)
        || email !== undefined && !/^f06\.[a-z0-9.-]+@space-hub.invalid$/.test(email)) throw new Error('Invalid fixture change');
      await client.query('BEGIN');
      try {
        for (const [key, value] of Object.entries({
          status,
          role,
          email
        })) if (value !== undefined) await client.query(`UPDATE app.users SET "${key}"=$1 WHERE id=$2`, [value, id]);
        if (credential !== undefined) {
          if (typeof credential !== 'string') throw new Error();
          await client.query('UPDATE app.password_credentials SET "passwordHash"=$1,"changedAt"=now() WHERE "userId"=$2', [await hashPassword(credential), id]);
        }
        await client.query('COMMIT');
      } catch {
        await client.query('ROLLBACK');
        throw new Error('Fixture change failed');
      }
    },
    async expire(id, kind = 'idle') {
      requireOwned(id);
      if (!['idle', 'absolute'].includes(kind)) throw new Error('Invalid expiry kind');
      await client.query(kind === 'idle'
        ? 'UPDATE app.sessions SET "lastSeenAt"=now()-interval \'31 minutes\',"idleExpiresAt"=now()-interval \'1 minute\' WHERE "userId"=$1'
        : 'UPDATE app.sessions SET "lastSeenAt"=now()-interval \'9 hours\',"idleExpiresAt"=now()-interval \'1 minute\',"absoluteExpiresAt"=now()-interval \'1 minute\' WHERE "userId"=$1', [id]);
    },
    async nearAbsolute(id) {
      requireOwned(id);
      return (await client.query('UPDATE app.sessions SET "lastSeenAt"=now(),"idleExpiresAt"=now()+interval \'2 seconds\',"absoluteExpiresAt"=now()+interval \'5 seconds\' WHERE "userId"=$1 AND "revokedAt" IS NULL RETURNING "lastSeenAt","idleExpiresAt","absoluteExpiresAt"', [id])).rows;
    },
    async ipBudget() {
      const window = 900000, bucket = Math.floor(Date.now() / window);
      const security = new AuthSecurity(loadAuthSettings('test'));
      const key = tokenHash(security.hmac('throttle-ip', `${bucket}:127.0.0.1`));
      const row = (await client.query('SELECT count FROM app.auth_throttles WHERE key=$1', [key])).rows[0];
      const count = row?.count ?? 0;
      return {
        count,
        remaining: Math.max(0, 100 - count),
        resetAt: new Date((bucket + 1) * window).toISOString()
      };
    },
    async runtimePrivileges() {
      const app = createTargetClient('app', 'test');
      try {
        await app.connect();
        const row = (await app.query(`SELECT current_database()='space_hub_test' AND current_user='space_hub_app' AS "identityCorrect",
          NOT has_table_privilege(current_user,'app.bootstrap_state','SELECT') AS "bootstrapReadDenied",
          NOT has_table_privilege(current_user,'app.bootstrap_state','UPDATE') AS "bootstrapWriteDenied",
          NOT has_table_privilege(current_user,'app._prisma_migrations','SELECT') AS "metadataReadDenied",
          NOT has_schema_privilege(current_user,'app','CREATE') AS "schemaCreateDenied",
          has_table_privilege(current_user,'app.sessions','SELECT') AND has_table_privilege(current_user,'app.sessions','INSERT') AND has_table_privilege(current_user,'app.sessions','UPDATE') AS "sessionAccess",
          NOT has_table_privilege(current_user,'app.sessions','DELETE') AS "sessionDeleteDenied",
          has_table_privilege(current_user,'app.auth_throttles','SELECT') AND has_table_privilege(current_user,'app.auth_throttles','INSERT') AND has_table_privilege(current_user,'app.auth_throttles','UPDATE') AND has_table_privilege(current_user,'app.auth_throttles','DELETE') AS "throttleAccess"`)).rows[0];
        return row;
      } finally {
        await app.end();
      }
    },
    async revoke(id) {
      requireOwned(id);
      await client.query('UPDATE app.sessions SET "revokedAt"=now() WHERE "userId"=$1', [id]);
    },
    async sessions(id) {
      requireOwned(id);
      return (await client.query('SELECT "createdAt","lastSeenAt","idleExpiresAt","absoluteExpiresAt","revokedAt","authVersion","mfaVerifiedAt",length("tokenHash") AS "hashLength" FROM app.sessions WHERE "userId"=$1 ORDER BY "createdAt"', [id])).rows;
    },
    async snapshot() {
      const r = await client.query(`SELECT (SELECT count(*)::int FROM app.users) AS users,(SELECT count(*)::int FROM app.password_credentials) AS credentials,(SELECT count(*)::int FROM app.member_security_events) AS events,(SELECT count(*)::int FROM app.bootstrap_state WHERE "initializedAt" IS NOT NULL AND "initialUserId" IS NOT NULL) AS "bootstrapComplete",(SELECT marker FROM app.foundation_probe WHERE id='F02') AS marker`);
      return r.rows[0];
    },
    async tokenStoredAsHash(id, token) {
      requireOwned(id);
      const r = await client.query('SELECT "tokenHash" FROM app.sessions WHERE "userId"=$1', [id]);
      tokenHashes.add(tokenHash(token));
      return r.rows.some(row => row.tokenHash === tokenHash(token)) && r.rows.every(row => row.tokenHash !== token);
    },
    async close() {
      try {
        await client.query('BEGIN');
        for (const id of owned) {
          await client.query('DELETE FROM app.sessions WHERE "userId"=$1', [id]);
          await client.query('DELETE FROM app.password_credentials WHERE "userId"=$1', [id]);
          await client.query('DELETE FROM app.member_security_events WHERE "userId"=$1', [id]);
          await client.query('DELETE FROM app.users WHERE id=$1', [id]);
        }
        await client.query('COMMIT');
      } catch {
        await client.query('ROLLBACK');
        throw new Error('Fixture cleanup failed; synthetic state preserved');
      } finally {
        await client.end();
      }
    }
  };
  return api;
}
export function testAppSettings() {
  return loadTargetEnv('app', 'test');
}
