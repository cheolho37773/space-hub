import { randomUUID } from 'node:crypto';
import type { Client } from 'pg';
import { pendingMemberInput } from '../members/member-policy.js';
import { hashPassword } from '../auth/password.service.js';

export class BootstrapError extends Error {
  constructor(readonly code: 'BOOTSTRAP_COMPLETE' | 'EXISTING_MEMBERS' | 'INVALID_BOOTSTRAP' | 'BOOTSTRAP_FAILED' | 'BOOTSTRAP_EXPIRED') {
    super(code);
    this.name = 'BootstrapError';
  }
}
export interface BootstrapInput {
  email: string;
  name: string;
  password: string;
  expiresAt: number
}
export async function prepareBootstrap(input: BootstrapInput): Promise<{
  email: string;
  name: string;
  passwordHash: string;
  expiresAt: number
}> {
  try {
    const member = pendingMemberInput({ email: input.email, name: input.name });
    if (!Number.isFinite(input.expiresAt) || input.expiresAt <= Date.now()
      || input.expiresAt - Date.now() > 3600000) throw new Error();
    if (!/^[A-Za-z0-9_-]{43}$/.test(input.password)
      || Buffer.from(input.password, 'base64url').length !== 32
      || Buffer.from(input.password, 'base64url').toString('base64url') !== input.password) throw new Error();
    return {
      email: member.email,
      name: member.name,
      passwordHash: await hashPassword(input.password),
      expiresAt: input.expiresAt
    };
  } catch {
    throw new BootstrapError('INVALID_BOOTSTRAP');
  }
}
// Caller owns BEGIN/COMMIT/ROLLBACK; also reusable in an uncommitted QA transaction.
export async function bootstrapWithinTransaction(client: Client, prepared: Awaited<ReturnType<typeof prepareBootstrap>> & { temporary?: boolean }): Promise<void> {
  const state = await client.query('SELECT "initializedAt", "initialUserId" FROM app.bootstrap_state WHERE id=$1 FOR UPDATE', ['INITIAL_ADMIN']);
  if (state.rowCount !== 1) throw new BootstrapError('BOOTSTRAP_FAILED');
  if (state.rows[0].initializedAt || state.rows[0].initialUserId) throw new BootstrapError('BOOTSTRAP_COMPLETE');
  // Serialize account creation with other DB clients, including normal sign-up.
  await client.query('LOCK TABLE app.users IN SHARE ROW EXCLUSIVE MODE');
  const count = await client.query('SELECT count(*)::integer AS count FROM app.users');
  if (count.rows[0].count !== 0) throw new BootstrapError('EXISTING_MEMBERS');
  // Recheck after hashing and every DB lock wait, immediately before account writes.
  if (!Number.isFinite(prepared.expiresAt) || Date.now() >= prepared.expiresAt) throw new BootstrapError('BOOTSTRAP_EXPIRED');
  const id = randomUUID();
  await client.query('INSERT INTO app.users(id,email,name,status,role,"updatedAt") VALUES($1,$2,$3,$4,$5,now())', [id, prepared.email, prepared.name, 'ACTIVE', 'SUPER_ADMIN']);
  // Production first administrator: the password is temporary and must be changed before anything else.
  if (prepared.temporary) {
    await client.query('INSERT INTO app.password_credentials("userId","passwordHash","mustChangePassword","temporaryExpiresAt","bootstrapTemporary") VALUES($1,$2,true,$3,true)', [id, prepared.passwordHash, new Date(prepared.expiresAt)]);
  } else {
    await client.query('INSERT INTO app.password_credentials("userId","passwordHash") VALUES($1,$2)', [id, prepared.passwordHash]);
  }
  await client.query('INSERT INTO app.member_security_events(id,"userId",kind,"nextStatus","reasonCode") VALUES($1,$2,$3,$4,$5)', [randomUUID(), id, 'BOOTSTRAP_COMPLETED', 'ACTIVE', 'OFFLINE_INITIAL_ADMIN']);
  await client.query('UPDATE app.bootstrap_state SET "initializedAt"=now(), "initialUserId"=$1 WHERE id=$2', [id, 'INITIAL_ADMIN']);
}
export async function bootstrapAdmin(client: Client, input: BootstrapInput): Promise<void> {
  const prepared = await prepareBootstrap(input);
  await client.query('BEGIN');
  try {
    await bootstrapWithinTransaction(client, prepared);
    await client.query('COMMIT');
  }
  catch (error) {
    await client.query('ROLLBACK').catch(() => { });
    throw error instanceof BootstrapError ? error : new BootstrapError('BOOTSTRAP_FAILED');
  }
}
