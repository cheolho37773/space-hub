import { randomBytes, randomUUID } from 'node:crypto';
import { unlinkSync, existsSync } from 'node:fs';
import { createTargetClient, assertDatabaseIdentity } from './bootstrap-settings.mjs';
import { loadMfaSettings } from './mfa-settings.mjs';
import { loadAuthSettings } from './auth-settings.mjs';
import { MfaCrypto } from '../dist/src/modules/auth/mfa-crypto.js';
import { AuthSecurity, tokenHash } from '../dist/src/modules/auth/auth-security.js';
import { hashPassword } from '../dist/src/modules/auth/password.service.js';
import { prepareOffline, approveOffline, readOfflineRequest } from './offline-mfa.mjs';
export function createMfaBrowser() {
  const jar = new Map();
  let csrf;
  return {
    async request(path, method = 'GET', body, headers = {}) {
      if (!/^(?:session|login|logout|me|signup|mfa\/(?:status|security|verify|reauth|recover|recover-offline|enrollment\/(?:start|confirm|cancel)|recovery-codes\/rotate))$/.test(path)) throw new Error('Test auth route required');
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
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(10000)
      });
      for (const cookie of response.headers.getSetCookie()) {
        const pair = cookie.split(';')[0], at = pair.indexOf('=');
        if (pair.slice(at + 1)) jar.set(pair.slice(0, at), pair.slice(at + 1)); else jar.delete(pair.slice(0, at));
      }
      const value = response.status === 204 ? null : await response.json(), auth = value?.auth ?? value;
      if (auth?.csrfToken) csrf = auth.csrfToken;
      return {
        status: response.status,
        body: value,
        headers: response.headers
      };
    },
    token: () => jar.get('sh_session_test'),
    snapshot: () => ({ cookie: [...jar].map(([key, value]) => `${key}=${value}`).join('; '), csrf })
  };
}
export async function createMfaFixture() {
  const client = createTargetClient('migrate', 'test');
  await client.connect();
  try {
    await assertDatabaseIdentity(client, 'test');
  } catch {
    await client.end();
    throw new Error('MFA test ownership failed');
  }
  const owned = new Map(), files = new Set(), crypto = new MfaCrypto(loadMfaSettings('test'));
  let closed = false;
  const requireOwned = value => {
    const id = typeof value === 'string' ? value : value?.id;
    if (!owned.has(id)) throw new Error('MFA fixture ownership mismatch');
    return owned.get(id);
  };
  async function snapshot() {
    const ids = [...owned.keys()], result = {};
    for (const [table, column] of [
      ['users', 'id'],
      ['password_credentials', 'userId'],
      ['member_security_events', 'userId'],
      ['sessions', 'userId'],
      ['mfa_factors', 'userId'],
      ['mfa_enrollments', 'userId'],
      ['mfa_recovery_codes', 'userId'],
      ['offline_mfa_recovery_requests', 'userId'],
      ['mfa_security_events', 'userId']
    ]) result[table] = (await client.query(`SELECT to_jsonb(t) AS value FROM app.${table} t WHERE NOT("${column}"=ANY($1::uuid[])) ORDER BY to_jsonb(t)::text`, [ids])).rows;
    result.bootstrap = (await client.query('SELECT to_jsonb(t) AS value FROM app.bootstrap_state t')).rows;
    return JSON.stringify(result);
  }
  const before = await snapshot();
  return {
    async create({ role = 'SUPER_ADMIN', status = 'ACTIVE' } = {}) {
      if (!['SUPER_ADMIN', 'MEMBER'].includes(role)
        || !['ACTIVE', 'PENDING', 'SUSPENDED', 'WITHDRAWN'].includes(status)) throw new Error('Invalid MFA fixture member');
      const value = {
        id: randomUUID(),
        email: `f17.${randomUUID()}@space-hub.invalid`,
        password: `Synthetic ${randomBytes(24).toString('base64url')}`
      };
      const hash = await hashPassword(value.password);
      await client.query('BEGIN');
      try {
        await client.query('INSERT INTO app.users(id,email,name,status,role,"updatedAt") VALUES($1,$2,$3,$4,$5,now())', [value.id, value.email, 'F17 Synthetic operator', status, role]);
        await client.query('INSERT INTO app.password_credentials("userId","passwordHash") VALUES($1,$2)', [value.id, hash]);
        await client.query('COMMIT');
        owned.set(value.id, value);
        return value;
      } catch (error) {
        await client.query('ROLLBACK');
        throw Object.assign(new Error('MFA fixture create failed'), { code: /^[A-Z0-9]{5}$/.test(error.code ?? '') ? error.code : 'HIDDEN' });
      }
    },
    otp(seed, offset = 0) {
      if (![-1, 0, 1].includes(offset)) throw new Error('OTP test window only');
      return crypto.code(seed, Math.floor(Date.now() / 1000) + offset * 30);
    },
    async inspect(value) {
      const own = requireOwned(value), factor = (await client.query('SELECT state,"factorVersion","recoveryGeneration",ciphertext,nonce,tag,"keyId","lastAcceptedStep" FROM app.mfa_factors WHERE "userId"=$1', [own.id])).rows[0], codes = (await client.query('SELECT "codeHash","usedAt","revokedAt","factorVersion","recoveryGeneration" FROM app.mfa_recovery_codes WHERE "userId"=$1', [own.id])).rows, events = (await client.query('SELECT kind FROM app.mfa_security_events WHERE "userId"=$1 ORDER BY "createdAt",id', [own.id])).rows;
      return {
        factorState: factor?.state ?? 'NONE',
        encryptedSeedStored: Boolean(factor?.ciphertext && factor?.nonce && factor?.tag && factor?.keyId),
        codeRows: codes.length,
        unusedCurrentCodes: codes.filter(row => !row.usedAt && !row.revokedAt && row.factorVersion === factor?.factorVersion
          && row.recoveryGeneration === factor?.recoveryGeneration).length,
        hashOnly: codes.every(row => /^[0-9a-f]{64}$/.test(row.codeHash)),
        auditKinds: events.map(row => row.kind)
      };
    },
    async budget(value) {
      const own = value ? requireOwned(value) : null, window = 900000, bucket = Math.floor(Date.now() / window), security = new AuthSecurity(loadAuthSettings('test'));
      const count = async (domain, source) => (await client.query('SELECT count FROM app.auth_throttles WHERE key=$1', [tokenHash(security.hmac(domain, `${bucket}:${source}`))])).rows[0]?.count ?? 0;
      const ip = await count('mfa-ip', '127.0.0.1'), account = own ? await count('mfa-account', own.id) : null;
      return {
        mfaIpCount: ip,
        mfaIpRemaining: Math.max(0, 100 - ip),
        ...(account === null ? {} : { mfaAccountCount: account, mfaAccountRemaining: Math.max(0, 5 - account) }),
        resetAt: new Date((bucket + 1) * window).toISOString()
      };
    },
    async prepareOffline(value) {
      const own = requireOwned(value), row = (await client.query('SELECT "factorVersion" FROM app.mfa_factors WHERE "userId"=$1', [own.id])).rows[0];
      if (!row) throw new Error('Fixture factor required');
      const prepared = await prepareOffline('test', own.id, row.factorVersion);
      files.add(prepared.path);
      const request = readOfflineRequest('test', prepared.path);
      return {
        requestId: prepared.id,
        path: prepared.path,
        grant: request.values.OFFLINE_MFA_GRANT
      };
    },
    async approveOffline(file) {
      if (!files.has(file)) throw new Error('Only own synthetic offline request');
      return approveOffline('test', file, true);
    },
    async ageFresh(value) {
      const own = requireOwned(value);
      await client.query('UPDATE app.sessions SET "mfaVerifiedAt"=now()-interval \'5 minutes\' WHERE "userId"=$1 AND "mfaVerifiedAt" IS NOT NULL AND "revokedAt" IS NULL', [own.id]);
    },
    async expirePending(value) {
      const own = requireOwned(value);
      await client.query('UPDATE app.mfa_enrollments SET "expiresAt"=now()-interval \'1 second\' WHERE "userId"=$1', [own.id]);
    },
    async expireRecovery(value) {
      const own = requireOwned(value);
      await client.query('UPDATE app.sessions SET "mfaRecoveryUntil"=now()-interval \'1 second\' WHERE "userId"=$1 AND "mfaRecoveryUntil" IS NOT NULL', [own.id]);
    },
    async nearAbsolute(value) {
      const own = requireOwned(value);
      await client.query('UPDATE app.sessions SET "lastSeenAt"=now(),"idleExpiresAt"=now()+interval \'2 seconds\',"absoluteExpiresAt"=now()+interval \'5 seconds\',"mfaRecoveryUntil"=CASE WHEN "mfaRecoveryUntil" IS NULL THEN NULL ELSE now()+interval \'5 seconds\' END WHERE "userId"=$1 AND "revokedAt" IS NULL', [own.id]);
    },
    async expireOffline(file) {
      if (!files.has(file)) throw new Error('Only own synthetic offline request');
      const request = readOfflineRequest('test', file);
      requireOwned(request.values.OFFLINE_MFA_USER_ID);
      await client.query('UPDATE app.offline_mfa_recovery_requests SET "expiresAt"=now()-interval \'1 second\' WHERE id=$1 AND "userId"=$2', [request.values.OFFLINE_MFA_REQUEST_ID, request.values.OFFLINE_MFA_USER_ID]);
    },
    async plaintextAbsent(value, secrets) {
      const own = requireOwned(value);
      if (!Array.isArray(secrets) || secrets.length > 50
        || secrets.some(secret => typeof secret !== 'string' || secret.length < 20 || secret.length > 4096)) throw new Error('Own long synthetic secrets required');
      const records = [];
      for (const table of [
        'mfa_factors',
        'mfa_enrollments',
        'mfa_recovery_codes',
        'offline_mfa_recovery_requests',
        'mfa_security_events'
      ]) records.push((await client.query(`SELECT to_jsonb(t) AS value FROM app.${table} t WHERE "userId"=$1`, [own.id])).rows);
      const serialized = JSON.stringify(records);
      return secrets.every(secret => !serialized.includes(secret));
    },
    async corruptFactor(value, field) {
      const own = requireOwned(value);
      if (!['ciphertext', 'nonce', 'tag', 'keyId', 'factorVersion'].includes(field)) throw new Error('Unsupported synthetic envelope field');
      const row = (await client.query(`SELECT "${field}" AS value FROM app.mfa_factors WHERE "userId"=$1`, [own.id])).rows[0];
      if (!row) throw new Error('Own factor required');
      const changed = field === 'factorVersion'
        ? randomUUID()
        : field === 'keyId' ? 'injected-key-mismatch' : field === 'nonce' ? 'A'.repeat(16) : field === 'tag' ? 'A'.repeat(22) : 'A'.repeat(43);
      await client.query(`UPDATE app.mfa_factors SET "${field}"=$1 WHERE "userId"=$2`, [changed, own.id]);
      return async () => {
        requireOwned(own.id);
        await client.query(`UPDATE app.mfa_factors SET "${field}"=$1 WHERE "userId"=$2`, [row.value, own.id]);
      };
    },
    async change(value, { status, role, password } = {}) {
      const own = requireOwned(value);
      if (status !== undefined && !['ACTIVE', 'PENDING', 'SUSPENDED', 'WITHDRAWN'].includes(status)
        || role !== undefined && !['MEMBER', 'SUPER_ADMIN'].includes(role)) throw new Error('Invalid synthetic member state');
      await client.query('BEGIN');
      try {
        await client.query('SELECT id FROM app.users WHERE id=$1 FOR UPDATE', [own.id]);
        if (status !== undefined) await client.query('UPDATE app.users SET status=$1 WHERE id=$2', [status, own.id]);
        if (role !== undefined) await client.query('UPDATE app.users SET role=$1 WHERE id=$2', [role, own.id]);
        if (password !== undefined) await client.query('UPDATE app.password_credentials SET "passwordHash"=$1 WHERE "userId"=$2', [await hashPassword(password), own.id]);
        await client.query('COMMIT');
      } catch {
        await client.query('ROLLBACK');
        throw new Error('Synthetic member change failed');
      }
    },
    async preserved() {
      return await snapshot() === before;
    },
    async close() {
      if (closed) return;
      try {
        await client.query('BEGIN');
        for (const id of owned.keys()) {
          for (const table of [
            'mfa_security_events',
            'offline_mfa_recovery_requests',
            'mfa_recovery_codes',
            'mfa_enrollments',
            'mfa_factors',
            'sessions',
            'password_credentials',
            'member_security_events'
          ]) await client.query(`DELETE FROM app.${table} WHERE "userId"=$1`, [id]);
          await client.query('DELETE FROM app.users WHERE id=$1', [id]);
        }
        await client.query('COMMIT');
        for (const file of files) if (existsSync(file)) {
          const request = readOfflineRequest('test', file);
          if (!owned.has(request.values.OFFLINE_MFA_USER_ID)) throw new Error('Request file ownership changed');
          unlinkSync(file);
        }
        if (await snapshot() !== before) throw new Error('MFA baseline changed');
      } catch {
        await client.query('ROLLBACK').catch(() => { });
        throw new Error('MFA synthetic cleanup/preservation failed; values hidden');
      } finally {
        closed = true;
        await client.end();
      }
    }
  };
}
