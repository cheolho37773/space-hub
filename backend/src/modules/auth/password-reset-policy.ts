import { timingSafeEqual } from 'node:crypto';
import { AuthError, type AuthSecurity } from './auth-security.js';
import { newPassword } from './password-policy.js';
import { normalizeEmail } from '../members/member-policy.js';
import { rejectionReason, reviewObject, reviewUuid, reviewVersion } from '../membership-review/review-policy.js';

export type ResetAction = 'APPROVE' | 'REJECT' | 'REISSUE';
export const RESET_STATUSES = ['PENDING', 'ISSUED', 'EXPIRED', 'REJECTED', 'COMPLETED', 'CANCELLED'] as const;

export function resetEmail(value: unknown): string {
  const data = reviewObject(value, ['email']);
  try {
    return normalizeEmail(data.email);
  } catch {
    throw new AuthError('VALIDATION_FAILED', 400);
  }
}

export function resetAction(value: unknown, action: ResetAction) {
  const keys = ['expectedVersion', 'reason', 'operationId', ...(action === 'REJECT' ? [] : ['identityConfirmed'])];
  const data = reviewObject(value, keys);
  if (action !== 'REJECT' && data.identityConfirmed !== true) throw new AuthError('VALIDATION_FAILED', 400);
  return {
    expectedVersion: reviewVersion(data.expectedVersion),
    operationId: reviewUuid(data.operationId),
    reason: rejectionReason(data.reason)
  };
}

export function passwordChangeInput(value: unknown) {
  const data = reviewObject(value, ['currentPassword', 'newPassword', 'newPasswordConfirmation']);
  if (typeof data.currentPassword !== 'string' || !data.currentPassword
    || Buffer.byteLength(data.currentPassword, 'utf8') > 1024 || data.currentPassword.includes('\0')
    || typeof data.newPasswordConfirmation !== 'string') {
    throw new AuthError('VALIDATION_FAILED', 400);
  }
  const next = newPassword(data.newPassword);
  if (next !== data.newPasswordConfirmation) throw new AuthError('PASSWORD_CONFIRMATION_MISMATCH', 400);
  if (next === data.currentPassword) throw new AuthError('PASSWORD_POLICY_FAILED', 400);
  return { currentPassword: data.currentPassword, newPassword: next };
}

export type ResetBoundary = { at: Date; id: string };

export function resetPage(
  value: unknown,
  scope: string,
  security: Pick<AuthSecurity, 'hmac'>,
  search = false
) {
  const data = reviewObject(value, search ? ['status', 'limit', 'cursor'] : ['limit', 'cursor'], []);
  const status = search ? data.status ?? 'PENDING' : undefined;
  if (search && (typeof status !== 'string' || !RESET_STATUSES.some(item => item === status))) {
    throw new AuthError('VALIDATION_FAILED', 400);
  }
  const rawLimit = data.limit;
  if (!search && rawLimit !== undefined && (typeof rawLimit !== 'string' || !/^[1-9][0-9]?$/.test(rawLimit))) {
    throw new AuthError('VALIDATION_FAILED', 400);
  }
  const limit = rawLimit === undefined ? 20 : search ? rawLimit : Number(rawLimit);
  if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw new AuthError('VALIDATION_FAILED', 400);
  }
  const cursorScope = security.hmac('password-reset-page-scope', scope + ':' + (status ?? 'history'));
  let boundary: ResetBoundary | undefined;
  if (data.cursor !== undefined) {
    if (typeof data.cursor !== 'string' || data.cursor.length > 1024) throw new AuthError('VALIDATION_FAILED', 400);
    const parts = data.cursor.split('.');
    const payload = parts[0] ?? '';
    const signature = parts[1] ?? '';
    const expected = security.hmac('password-reset-page-signature', payload);
    if (parts.length !== 2 || !payload || !/^[A-Za-z0-9_-]+$/.test(payload)
      || Buffer.from(payload, 'base64url').toString('base64url') !== payload
      || !/^[A-Za-z0-9_-]{43}$/.test(signature)
      || signature.length !== expected.length
      || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
      throw new AuthError('VALIDATION_FAILED', 400);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    } catch {
      throw new AuthError('VALIDATION_FAILED', 400);
    }
    const cursor = reviewObject(parsed, ['at', 'id', 'scope']);
    if (cursor.scope !== cursorScope || typeof cursor.at !== 'string') throw new AuthError('VALIDATION_FAILED', 400);
    const at = new Date(cursor.at);
    if (!Number.isFinite(at.getTime()) || at.toISOString() !== cursor.at) throw new AuthError('VALIDATION_FAILED', 400);
    boundary = { at, id: reviewUuid(cursor.id) };
  }
  return { status, limit, boundary, scope: cursorScope };
}

export function resetCursor(row: { id: string; createdAt: Date }, scope: string, security: Pick<AuthSecurity, 'hmac'>): string {
  const payload = Buffer.from(JSON.stringify({ at: row.createdAt.toISOString(), id: row.id, scope })).toString('base64url');
  return payload + '.' + security.hmac('password-reset-page-signature', payload);
}
