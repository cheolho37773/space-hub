import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { MfaCrypto, type MfaConfig } from '../modules/auth/mfa-crypto.js';
import { connectOwner, inTransaction, JobExit, type JobContext, type JobEnv, type JobResult } from './job-runtime.js';

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const KEY43 = /^[A-Za-z0-9_-]{43}$/;
const canonical = (value: string | undefined): value is string => typeof value === 'string' && KEY43.test(value)
  && Buffer.from(value, 'base64url').toString('base64url') === value;

export function recoveryInput(env: JobEnv): { userId: string; grant: string; mfa: MfaConfig } {
  const userId = env.OFFLINE_MFA_USER_ID;
  const grant = env.OFFLINE_MFA_GRANT;
  const encryptionKey = env.MFA_ENCRYPTION_KEY;
  const recoverySecret = env.MFA_RECOVERY_SECRET;
  if (!userId || !UUID.test(userId) || !canonical(grant) || env.MFA_KEY_ID !== 'prod-v1'
    || !canonical(encryptionKey) || !canonical(recoverySecret)
    || encryptionKey === recoverySecret || grant === encryptionKey || grant === recoverySecret) throw new JobExit(2, 'INPUT_INVALID');
  return { userId, grant, mfa: { target: 'prod', keyId: env.MFA_KEY_ID, encryptionKey, recoverySecret } };
}

async function event(client: Client, userId: string, kind: string, requestId: string): Promise<void> {
  await client.query('INSERT INTO app.mfa_security_events(id,"userId",kind,"reasonCode","actorType","requestId") VALUES($1,$2,$3,$4,$5,$6)',
    [randomUUID(), userId, kind, 'OWNER_VERIFIED_DEVICE_LOSS', 'PROJECT_OWNER', requestId]);
}

// Prepare, approve and revoke sessions in one transaction (the administrator verified the operator out of band).
export async function recoverWithinTransaction(client: Client, userId: string, grant: string, crypto: MfaCrypto): Promise<{ requestId: string; expiresAt: Date }> {
  const user = (await client.query('SELECT id,status,role,"authVersion" FROM app.users WHERE id=$1 FOR UPDATE', [userId])).rows[0];
  if (!user || user.status !== 'ACTIVE' || user.role !== 'SUPER_ADMIN') throw new JobExit(3, 'TARGET_NOT_ELIGIBLE');
  const factor = (await client.query('SELECT "factorVersion" FROM app.mfa_factors WHERE "userId"=$1 FOR UPDATE', [userId])).rows[0];
  if (!factor) throw new JobExit(3, 'MFA_NOT_ENROLLED');
  for (const table of ['mfa_enrollments', 'mfa_recovery_codes', 'offline_mfa_recovery_requests']) {
    await client.query(`SELECT id FROM app.${table} WHERE "userId"=$1 ORDER BY id FOR UPDATE`, [userId]);
  }
  await client.query('SELECT id FROM app.sessions WHERE "userId"=$1 ORDER BY id FOR UPDATE', [userId]);
  const requestId = randomUUID();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 600_000);
  const nextVersion = user.authVersion + 1;
  await client.query(`INSERT INTO app.offline_mfa_recovery_requests(id,"userId",target,"factorVersion","preparedAuthVersion","approvedAuthVersion",
    "grantHash","createdAt","expiresAt","approvedAt","actorType","reasonCode") VALUES($1,$2,'prod',$3,$4,$5,$6,$7,$8,$7,'PROJECT_OWNER','OWNER_VERIFIED_DEVICE_LOSS')`,
  [requestId, userId, factor.factorVersion, user.authVersion, nextVersion, crypto.hash(userId, factor.factorVersion, grant, 'offline-grant'), now, expiresAt]);
  await client.query('UPDATE app.users SET "authVersion"=$1 WHERE id=$2', [nextVersion, userId]);
  await client.query("UPDATE app.mfa_factors SET state='RECOVERY_REQUIRED' WHERE \"userId\"=$1", [userId]);
  await client.query('UPDATE app.mfa_enrollments SET "cancelledAt"=$1 WHERE "userId"=$2 AND "consumedAt" IS NULL', [now, userId]);
  await client.query('UPDATE app.mfa_recovery_codes SET "revokedAt"=$1 WHERE "userId"=$2 AND "revokedAt" IS NULL', [now, userId]);
  await client.query('UPDATE app.sessions SET "revokedAt"=$1 WHERE "userId"=$2 AND "revokedAt" IS NULL', [now, userId]);
  await event(client, userId, 'OFFLINE_PREPARED', requestId);
  await event(client, userId, 'OFFLINE_APPROVED', requestId);
  return { requestId, expiresAt };
}

export async function runMfaRecovery(env: JobEnv, context: JobContext): Promise<JobResult> {
  const input = recoveryInput(env);
  const crypto = new MfaCrypto(input.mfa);
  const client = await connectOwner(env, context);
  const result = await inTransaction(client, () => recoverWithinTransaction(client, input.userId, input.grant, crypto));
  return { code: 'APPROVED', requestId: result.requestId, expiresAt: result.expiresAt.toISOString() };
}
