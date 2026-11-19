import { AuthError } from '../auth/auth-security.js';
import { reviewObject, reviewUuid } from '../membership-review/review-policy.js';

export type MemberBoundary = { at: Date; id: string };

export function memberPage(limitValue: unknown, cursorValue: unknown, scope: string) {
  const limit = limitValue === undefined ? 20 : limitValue;
  if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw new AuthError('VALIDATION_FAILED', 400);
  }

  let boundary: MemberBoundary | undefined;
  if (cursorValue !== undefined) {
    if (typeof cursorValue !== 'string' || !cursorValue || cursorValue.length > 512
      || !/^[A-Za-z0-9_-]+$/.test(cursorValue)
      || Buffer.from(cursorValue, 'base64url').toString('base64url') !== cursorValue) {
      throw new AuthError('VALIDATION_FAILED', 400);
    }
    let decoded: unknown;
    try {
      decoded = JSON.parse(Buffer.from(cursorValue, 'base64url').toString('utf8'));
    } catch {
      throw new AuthError('VALIDATION_FAILED', 400);
    }
    const cursor = reviewObject(decoded, ['at', 'id', 'scope']);
    if (cursor.scope !== scope || typeof cursor.at !== 'string') {
      throw new AuthError('VALIDATION_FAILED', 400);
    }
    const at = new Date(cursor.at);
    if (!Number.isFinite(at.getTime()) || at.toISOString() !== cursor.at) {
      throw new AuthError('VALIDATION_FAILED', 400);
    }
    boundary = { at, id: reviewUuid(cursor.id) };
  }
  return { limit, boundary, scope };
}

export function memberCursor(row: { createdAt: Date; id: string }, scope: string): string {
  return Buffer.from(JSON.stringify({ at: row.createdAt.toISOString(), id: row.id, scope })).toString('base64url');
}

export function memberSearch(value: unknown) {
  const data = reviewObject(value, ['q', 'status', 'role', 'limit', 'cursor'], []);
  if (data.q !== undefined && typeof data.q !== 'string') {
    throw new AuthError('VALIDATION_FAILED', 400);
  }
  const raw = data.q as string | undefined ?? '';
  if (/[\u0000-\u001F\u007F-\u009F]/u.test(raw) || [...raw].some(point => {
    const code = point.codePointAt(0)!;
    return code >= 0xD800 && code <= 0xDFFF;
  })) {
    throw new AuthError('VALIDATION_FAILED', 400);
  }
  const q = raw.trim();
  if (q && ([...q].length < 2 || [...q].length > 254)) {
    throw new AuthError('VALIDATION_FAILED', 400);
  }
  const status = data.status ?? 'ALL';
  const role = data.role ?? 'ALL';
  if (typeof status !== 'string' || !['ALL', 'ACTIVE', 'PENDING', 'REJECTED', 'SUSPENDED', 'WITHDRAWN'].includes(status)
    || typeof role !== 'string' || !['ALL', 'MEMBER', 'SUPER_ADMIN'].includes(role)) {
    throw new AuthError('VALIDATION_FAILED', 400);
  }
  return { q, status, role, limit: data.limit, cursor: data.cursor };
}

export function literalMemberPattern(q: string): string {
  return '%' + q.replace(/[\\%_]/g, value => '\\' + value) + '%';
}

export function memberHistoryPage(value: unknown, scope: string) {
  const data = reviewObject(value, ['limit', 'cursor'], []);
  if (Object.values(data).some(item => typeof item !== 'string')
    || data.limit !== undefined && !/^[1-9][0-9]?$/.test(data.limit as string)) {
    throw new AuthError('VALIDATION_FAILED', 400);
  }
  return memberPage(data.limit === undefined ? undefined : Number(data.limit), data.cursor, scope);
}
