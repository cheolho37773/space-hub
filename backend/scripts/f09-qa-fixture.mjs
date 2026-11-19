import { createHash } from 'node:crypto';
import { createTargetClient, assertDatabaseIdentity } from './bootstrap-settings.mjs';
import { createMfaFixture } from './f17-qa-fixture.mjs';
import { createReviewBrowser } from './f08-qa-fixture.mjs';
import { verifyPassword } from '../dist/src/modules/auth/password.service.js';

export const createMemberAdminBrowser = createReviewBrowser;

export async function createMemberAdminFixture() {
  const client = createTargetClient('migrate', 'test');
  await client.connect();
  await assertDatabaseIdentity(client, 'test');
  const mfa = await createMfaFixture();
  const owned = new Map();
  let closed = false;

  async function eventBaseline() {
    return JSON.stringify((await client.query(
      'SELECT to_jsonb(t) AS value FROM app.member_status_events t WHERE NOT("userId"=ANY($1::uuid[]) OR "actorId"=ANY($1::uuid[])) ORDER BY to_jsonb(t)::text',
      [[...owned.keys()]]
    )).rows);
  }
  const beforeEvents = await eventBaseline();
  function own(value) {
    const result = owned.get(typeof value === 'string' ? value : value?.id);
    if (!result) throw new Error('F09 synthetic ownership required');
    return result;
  }

  const api = {
    async create({ role = 'MEMBER', status = 'ACTIVE', name = 'F09 Synthetic member', department = 'Synthetic' } = {}) {
      if (!['MEMBER', 'SUPER_ADMIN'].includes(role)
        || !['ACTIVE', 'PENDING', 'REJECTED', 'SUSPENDED', 'WITHDRAWN'].includes(status)
        || typeof name !== 'string' || !name.trim() || name.length > 100
        || department !== null && (typeof department !== 'string' || department.length > 100)) {
        throw new Error('Invalid F09 synthetic member');
      }
      const value = await mfa.create({ role, status: status === 'REJECTED' ? 'PENDING' : status });
      owned.set(value.id, value);
      await client.query('UPDATE app.users SET name=$1,department=$2,status=$3 WHERE id=$4', [name, department, status, value.id]);
      return value;
    },
    otp(seed, offset = 0) {
      return mfa.otp(seed, offset);
    },
    async ageFresh(value, seconds = 300) {
      const user = own(value);
      if (!Number.isInteger(seconds) || seconds < 0 || seconds > 3600) throw new Error('Invalid synthetic freshness');
      await client.query('UPDATE app.sessions SET "mfaVerifiedAt"=now()-make_interval(secs=>$1) WHERE "userId"=$2 AND "mfaVerifiedAt" IS NOT NULL AND "revokedAt" IS NULL', [seconds, user.id]);
    },
    async inspect(value) {
      const user = own(value);
      const row = (await client.query(
        'SELECT u.id,u.status,u.role,u."statusVersion",c."passwordHash" FROM app.users u JOIN app.password_credentials c ON c."userId"=u.id WHERE u.id=$1',
        [user.id]
      )).rows[0];
      const events = (await client.query(
        'SELECT action,"previousStatus","nextStatus","previousVersion","nextVersion",reason FROM app.member_status_events WHERE "userId"=$1 ORDER BY "nextVersion"',
        [user.id]
      )).rows;
      return {
        id: row.id,
        status: row.status,
        role: row.role,
        statusVersion: row.statusVersion,
        passwordOriginalMatches: await verifyPassword(user.password, row.passwordHash),
        events
      };
    },
    async identityDigest(value) {
      const user = own(value);
      const snapshot = {};
      for (const table of ['password_credentials', 'mfa_factors', 'mfa_recovery_codes', 'membership_reviews', 'membership_review_events']) {
        snapshot[table] = (await client.query(`SELECT to_jsonb(t) AS value FROM app.${table} t WHERE "userId"=$1 ORDER BY to_jsonb(t)::text`, [user.id])).rows;
      }
      return createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
    },
    async holdUser(value, change = {}) {
      const user = own(value);
      if (Object.keys(change).some(key => !['status', 'role'].includes(key))
        || change.status !== undefined && !['ACTIVE', 'SUSPENDED'].includes(change.status)
        || change.role !== undefined && !['MEMBER', 'SUPER_ADMIN'].includes(change.role)) {
        throw new Error('Invalid owned lock change');
      }
      const lock = createTargetClient('migrate', 'test');
      await lock.connect();
      await assertDatabaseIdentity(lock, 'test');
      await lock.query('BEGIN');
      await lock.query('SELECT id FROM app.users WHERE id=$1 FOR UPDATE', [user.id]);
      if (change.status) await lock.query('UPDATE app.users SET status=$1 WHERE id=$2', [change.status, user.id]);
      if (change.role) await lock.query('UPDATE app.users SET role=$1 WHERE id=$2', [change.role, user.id]);
      return async (commit = true) => {
        try { await lock.query(commit ? 'COMMIT' : 'ROLLBACK'); } finally { await lock.end(); }
      };
    },
    async close() {
      if (closed) return;
      try {
        await client.query('DELETE FROM app.member_status_events WHERE "userId"=ANY($1::uuid[]) OR "actorId"=ANY($1::uuid[])', [[...owned.keys()]]);
        if (await eventBaseline() !== beforeEvents) throw new Error('Existing F09 event baseline changed');
        await mfa.close();
      } catch {
        throw new Error('F09 own cleanup/preservation failed; values hidden');
      } finally {
        closed = true;
        await client.end();
      }
    }
  };
  return api;
}
