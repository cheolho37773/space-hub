import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { BootstrapError, bootstrapWithinTransaction, prepareBootstrap } from '../modules/bootstrap/bootstrap.js';
import { hashPassword } from '../modules/auth/password.service.js';
import { connectOwner, inTransaction, JobExit, type JobContext, type JobEnv, type JobResult } from './job-runtime.js';

const KEY43 = /^[A-Za-z0-9_-]{43}$/;

function parseReissue(value: string | undefined): boolean {
  if (value === undefined || value === 'false') return false;
  if (value === 'true') return true;
  throw new JobExit(2, 'INPUT_INVALID');
}

function parseExpiry(value: string | undefined): number {
  const time = Date.parse(value ?? '');
  if (!value || !Number.isFinite(time)) throw new JobExit(2, 'INPUT_INVALID');
  // At most one hour ahead, as for the original bootstrap.
  if (time <= Date.now()) throw new JobExit(2, 'BOOTSTRAP_EXPIRED');
  if (time - Date.now() > 3_600_000) throw new JobExit(2, 'INPUT_INVALID');
  return time;
}

function mapBootstrapError(error: unknown): never {
  if (error instanceof BootstrapError) {
    if (error.code === 'INVALID_BOOTSTRAP') throw new JobExit(2, 'INPUT_INVALID');
    if (error.code === 'BOOTSTRAP_EXPIRED') throw new JobExit(2, 'BOOTSTRAP_EXPIRED');
    if (error.code === 'BOOTSTRAP_COMPLETE') throw new JobExit(3, 'BOOTSTRAP_ALREADY_DONE');
    if (error.code === 'EXISTING_MEMBERS') throw new JobExit(3, 'MEMBERS_EXIST');
  }
  throw error;
}

// Re-issues the temporary password only while the sole active administrator has not finished MFA enrollment.
export async function reissueWithinTransaction(client: Client, passwordHash: string, expiresAt: number): Promise<void> {
  const state = await client.query('SELECT "initialUserId" FROM app.bootstrap_state WHERE id=$1 FOR UPDATE', ['INITIAL_ADMIN']);
  const userId: string | null = state.rows[0]?.initialUserId ?? null;
  if (!userId) throw new JobExit(3, 'REISSUE_NOT_ALLOWED');
  const user = (await client.query('SELECT id,status,role FROM app.users WHERE id=$1 FOR UPDATE', [userId])).rows[0];
  if (!user || user.status !== 'ACTIVE' || user.role !== 'SUPER_ADMIN') throw new JobExit(3, 'REISSUE_NOT_ALLOWED');
  const admins = await client.query("SELECT id FROM app.users WHERE role='SUPER_ADMIN' AND status='ACTIVE' ORDER BY id FOR UPDATE");
  if (admins.rowCount !== 1 || admins.rows[0].id !== userId) throw new JobExit(3, 'REISSUE_NOT_ALLOWED');
  await client.query('SELECT id FROM app.sessions WHERE "userId"=$1 ORDER BY id FOR UPDATE', [userId]);
  const factor = await client.query('SELECT 1 FROM app.mfa_factors WHERE "userId"=$1 FOR UPDATE', [userId]);
  const enrolled = await client.query("SELECT 1 FROM app.mfa_security_events WHERE \"userId\"=$1 AND kind IN ('FACTOR_ENROLLED','FACTOR_REPLACED') LIMIT 1", [userId]);
  if (factor.rowCount || enrolled.rowCount) throw new JobExit(3, 'MFA_ALREADY_ENROLLED');
  const credential = await client.query('SELECT 1 FROM app.password_credentials WHERE "userId"=$1 FOR UPDATE', [userId]);
  if (credential.rowCount !== 1) throw new JobExit(3, 'REISSUE_NOT_ALLOWED');
  if (Date.now() >= expiresAt) throw new JobExit(2, 'BOOTSTRAP_EXPIRED');
  await client.query(`UPDATE app.password_credentials SET "passwordHash"=$2,"changedAt"=now(),"mustChangePassword"=true,
    "temporaryExpiresAt"=$3,"resetRequestId"=NULL,"bootstrapTemporary"=true WHERE "userId"=$1`, [userId, passwordHash, new Date(expiresAt)]);
  await client.query('UPDATE app.sessions SET "revokedAt"=now() WHERE "userId"=$1 AND "revokedAt" IS NULL', [userId]);
  await client.query('INSERT INTO app.member_security_events(id,"userId",kind,"nextStatus","reasonCode") VALUES($1,$2,$3,$4,$5)',
    [randomUUID(), userId, 'BOOTSTRAP_COMPLETED', 'ACTIVE', 'OFFLINE_INITIAL_ADMIN_REISSUE']);
}

export async function runBootstrap(env: JobEnv, context: JobContext): Promise<JobResult> {
  const reissue = parseReissue(env.BOOTSTRAP_REISSUE);
  const expiresAt = parseExpiry(env.BOOTSTRAP_EXPIRES_AT);
  const password = env.BOOTSTRAP_PASSWORD ?? '';
  if (!KEY43.test(password) || Buffer.from(password, 'base64url').toString('base64url') !== password) throw new JobExit(2, 'INPUT_INVALID');
  if (reissue) {
    const passwordHash = await hashPassword(password);
    const client = await connectOwner(env, context);
    await inTransaction(client, () => reissueWithinTransaction(client, passwordHash, expiresAt));
    return { code: 'REISSUED' };
  }
  let prepared: Awaited<ReturnType<typeof prepareBootstrap>>;
  try {
    prepared = await prepareBootstrap({ email: env.BOOTSTRAP_EMAIL ?? '', name: env.BOOTSTRAP_NAME ?? '', password, expiresAt });
  } catch (error) {
    return mapBootstrapError(error);
  }
  const client = await connectOwner(env, context);
  try {
    await inTransaction(client, () => bootstrapWithinTransaction(client, { ...prepared, temporary: true }));
  } catch (error) {
    mapBootstrapError(error);
  }
  return { code: 'CREATED' };
}
