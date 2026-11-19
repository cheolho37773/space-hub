import { randomBytes, randomUUID } from 'node:crypto';
import { lstatSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { BACKEND, readPrivateEnv, targetOf } from './settings.mjs';
import { createTargetClient, assertDatabaseIdentity } from './bootstrap-settings.mjs';
import { loadMfaSettings } from './mfa-settings.mjs';
import { MfaCrypto } from '../dist/src/modules/auth/mfa-crypto.js';
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value);
const fields = [
  'OFFLINE_MFA_TARGET',
  'OFFLINE_MFA_REQUEST_ID',
  'OFFLINE_MFA_USER_ID',
  'OFFLINE_MFA_FACTOR_VERSION',
  'OFFLINE_MFA_GRANT',
  'OFFLINE_MFA_EXPIRES_AT'
];
export function readOfflineRequest(target, file) {
  targetOf(target);
  const path = resolve(file);
  if (path !== join(BACKEND, basename(path))
    || !new RegExp(`^\\.env\\.mfa-recovery\\.${target}\\.[0-9a-f-]{36}$`).test(basename(path))
    || lstatSync(path).size > 2048) throw new Error('Invalid owned MFA request file');
  const values = readPrivateEnv(path);
  if (Object.keys(values).length !== fields.length || fields.some(key => typeof values[key] !== 'string')
    || Object.keys(values).some(key => !fields.includes(key))
    || values.OFFLINE_MFA_TARGET !== target
    || !uuid(values.OFFLINE_MFA_REQUEST_ID)
    || !uuid(values.OFFLINE_MFA_USER_ID)
    || !uuid(values.OFFLINE_MFA_FACTOR_VERSION)
    || basename(path) !== `.env.mfa-recovery.${target}.${values.OFFLINE_MFA_REQUEST_ID}`
    || !/^[A-Za-z0-9_-]{43}$/.test(values.OFFLINE_MFA_GRANT)
    || new Date(values.OFFLINE_MFA_EXPIRES_AT).toISOString() !== values.OFFLINE_MFA_EXPIRES_AT) throw new Error('Invalid MFA request values; hidden');
  return { path, values };
}
async function connect(target) {
  const client = createTargetClient('migrate', target);
  await client.connect();
  try {
    await assertDatabaseIdentity(client, target);
    return client;
  } catch {
    await client.end();
    throw new Error('Offline MFA database identity failed');
  }
}
async function lock(client, userId) {
  const user = (await client.query('SELECT id,status,role,"authVersion" FROM app.users WHERE id=$1 FOR UPDATE', [userId])).rows[0];
  if (!user || user.status !== 'ACTIVE' || user.role !== 'SUPER_ADMIN') throw new Error('Offline MFA target unavailable');
  const factor = (await client.query('SELECT * FROM app.mfa_factors WHERE "userId"=$1 FOR UPDATE', [userId])).rows[0];
  if (!factor) throw new Error('Offline MFA factor unavailable');
  for (const table of ['mfa_enrollments', 'mfa_recovery_codes', 'offline_mfa_recovery_requests']) await client.query(`SELECT id FROM app.${table} WHERE "userId"=$1 ORDER BY id FOR UPDATE`, [userId]);
  return { user, factor };
}
async function event(client, userId, kind, id) {
  await client.query('INSERT INTO app.mfa_security_events(id,"userId",kind,"reasonCode","actorType","requestId") VALUES($1,$2,$3,$4,$5,$6)', [randomUUID(), userId, kind, 'OWNER_VERIFIED_DEVICE_LOSS', 'PROJECT_OWNER', id]);
}
export async function prepareOffline(target, userId, expectedFactorVersion) {
  targetOf(target);
  if (!uuid(userId) || !uuid(expectedFactorVersion)) throw new Error('Explicit target user/factor UUID required');
  const crypto = new MfaCrypto(loadMfaSettings(target)), client = await connect(target), id = randomUUID(), grant = randomBytes(32).toString('base64url'), path = join(BACKEND, `.env.mfa-recovery.${target}.${id}`), expiresAt = new Date(Date.now() + 600000);
  let created = false;
  try {
    await client.query('BEGIN');
    const { user, factor } = await lock(client, userId);
    if (factor.factorVersion !== expectedFactorVersion) throw new Error('Offline MFA version changed');
    await client.query('INSERT INTO app.offline_mfa_recovery_requests(id,"userId",target,"factorVersion","preparedAuthVersion","grantHash","expiresAt","actorType","reasonCode") VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)', [
      id,
      userId,
      target,
      factor.factorVersion,
      user.authVersion,
      crypto.hash(userId, factor.factorVersion, grant, 'offline-grant'),
      expiresAt,
      'PROJECT_OWNER',
      'OWNER_VERIFIED_DEVICE_LOSS'
    ]);
    await event(client, userId, 'OFFLINE_PREPARED', id);
    const values = {
      OFFLINE_MFA_TARGET: target,
      OFFLINE_MFA_REQUEST_ID: id,
      OFFLINE_MFA_USER_ID: userId,
      OFFLINE_MFA_FACTOR_VERSION: factor.factorVersion,
      OFFLINE_MFA_GRANT: grant,
      OFFLINE_MFA_EXPIRES_AT: expiresAt.toISOString()
    };
    writeFileSync(path, Object.entries(values).map(([key, value]) => `${key}=${value}`).join('\n') + '\n', { flag: 'wx', mode: 0o600 });
    created = true;
    await client.query('COMMIT');
    return {
      id,
      path,
      expiresAt: expiresAt.toISOString()
    };
  } catch {
    await client.query('ROLLBACK').catch(() => { });
    if (created) unlinkSync(path);
    throw new Error('Offline MFA preparation failed; values hidden');
  } finally {
    await client.end();
  }
}
export async function approveOffline(target, file, ownerConfirmed) {
  if (ownerConfirmed !== true) throw new Error('Project owner identity confirmation required');
  const { values } = readOfflineRequest(target, file), crypto = new MfaCrypto(loadMfaSettings(target)), client = await connect(target);
  try {
    await client.query('BEGIN');
    const { user, factor } = await lock(client, values.OFFLINE_MFA_USER_ID);
    const row = (await client.query('SELECT * FROM app.offline_mfa_recovery_requests WHERE id=$1', [values.OFFLINE_MFA_REQUEST_ID])).rows[0], now = new Date();
    if (!row || row.target !== target || row.userId !== user.id || row.factorVersion !== factor.factorVersion
      || row.factorVersion !== values.OFFLINE_MFA_FACTOR_VERSION
      || row.preparedAuthVersion !== user.authVersion
      || row.approvedAt
      || row.usedAt
      || row.expiresAt <= now
      || row.grantHash !== crypto.hash(user.id, factor.factorVersion, values.OFFLINE_MFA_GRANT, 'offline-grant')) throw new Error('Offline request invalid');
    const nextVersion = user.authVersion + 1;
    await client.query('UPDATE app.users SET "authVersion"=$1 WHERE id=$2', [nextVersion, user.id]);
    await client.query("UPDATE app.mfa_factors SET state='RECOVERY_REQUIRED' WHERE \"userId\"=$1", [user.id]);
    await client.query('UPDATE app.mfa_enrollments SET "cancelledAt"=$1 WHERE "userId"=$2 AND "consumedAt" IS NULL', [now, user.id]);
    await client.query('UPDATE app.mfa_recovery_codes SET "revokedAt"=$1 WHERE "userId"=$2 AND "revokedAt" IS NULL', [now, user.id]);
    await client.query('UPDATE app.offline_mfa_recovery_requests SET "approvedAt"=$1,"approvedAuthVersion"=$2 WHERE id=$3', [now, nextVersion, row.id]);
    await client.query('UPDATE app.sessions SET "revokedAt"=$1 WHERE "userId"=$2 AND "revokedAt" IS NULL', [now, user.id]);
    await event(client, user.id, 'OFFLINE_APPROVED', row.id);
    await client.query('COMMIT');
    return {
      requestId: row.id,
      expiresAt: row.expiresAt.toISOString(),
      approved: true
    };
  } catch {
    await client.query('ROLLBACK').catch(() => { });
    throw new Error('Offline MFA approval failed; values hidden');
  } finally {
    await client.end();
  }
}
export async function cleanupOffline(target, file) {
  const { path, values } = readOfflineRequest(target, file), client = await connect(target);
  try {
    const row = (await client.query('SELECT "usedAt","expiresAt","grantHash","userId","factorVersion",target FROM app.offline_mfa_recovery_requests WHERE id=$1', [values.OFFLINE_MFA_REQUEST_ID])).rows[0], crypto = new MfaCrypto(loadMfaSettings(target));
    if (!row || row.target !== target || row.userId !== values.OFFLINE_MFA_USER_ID
      || row.factorVersion !== values.OFFLINE_MFA_FACTOR_VERSION
      || row.grantHash !== crypto.hash(row.userId, row.factorVersion, values.OFFLINE_MFA_GRANT, 'offline-grant')
      || !row.usedAt && row.expiresAt > new Date()) throw new Error('Request file still usable or ownership mismatch');
    unlinkSync(path);
    return { removed: true };
  } finally {
    await client.end();
  }
}
