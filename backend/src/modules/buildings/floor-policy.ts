import { timingSafeEqual } from 'node:crypto';
import { AuthError, type AuthSecurity } from '../auth/auth-security.js';
import { resetPage } from '../auth/password-reset-policy.js';
import { reviewObject, reviewUuid } from '../membership-review/review-policy.js';
import { buildingName, buildingVersion } from './building-policy.js';

export function floorSort(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 9999) {
    throw new AuthError('VALIDATION_FAILED', 400);
  }
  return value;
}

export function floorInput(value: unknown, update = false) {
  const data = reviewObject(value, ['name', 'sortOrder', ...(update ? ['expectedVersion'] : [])]);
  return {
    ...buildingName(data.name),
    sortOrder: floorSort(data.sortOrder),
    ...(update ? { expectedVersion: buildingVersion(data.expectedVersion) } : {})
  };
}

type Boundary = { sortOrder: number; at: Date; id: string };

export function floorPage(value: unknown, scope: string, security: Pick<AuthSecurity, 'hmac'>) {
  const data = reviewObject(value, ['limit', 'cursor'], []);
  const page = resetPage({ limit: data.limit }, scope, security);
  let boundary: Boundary | undefined;
  if (data.cursor !== undefined) {
    if (typeof data.cursor !== 'string' || data.cursor.length > 1024) throw new AuthError('VALIDATION_FAILED', 400);
    const parts = data.cursor.split('.');
    const payload = parts[0] ?? '';
    const signature = parts[1] ?? '';
    const expected = security.hmac('floor-page-signature', payload);
    if (parts.length !== 2 || !payload || !/^[A-Za-z0-9_-]+$/.test(payload)
      || Buffer.from(payload, 'base64url').toString('base64url') !== payload
      || !/^[A-Za-z0-9_-]{43}$/.test(signature) || signature.length !== expected.length
      || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
      throw new AuthError('VALIDATION_FAILED', 400);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    } catch {
      throw new AuthError('VALIDATION_FAILED', 400);
    }
    const cursor = reviewObject(parsed, ['sortOrder', 'at', 'id', 'scope']);
    if (cursor.scope !== page.scope || typeof cursor.at !== 'string') throw new AuthError('VALIDATION_FAILED', 400);
    const at = new Date(cursor.at);
    if (!Number.isFinite(at.getTime()) || at.toISOString() !== cursor.at) throw new AuthError('VALIDATION_FAILED', 400);
    boundary = { sortOrder: floorSort(cursor.sortOrder), at, id: reviewUuid(cursor.id) };
  }
  return { limit: page.limit, scope: page.scope, boundary };
}

export function floorCursor(
  row: { sortOrder: number; createdAt: Date; id: string },
  scope: string,
  security: Pick<AuthSecurity, 'hmac'>
): string {
  const payload = Buffer.from(JSON.stringify({ sortOrder: row.sortOrder, at: row.createdAt.toISOString(), id: row.id, scope })).toString('base64url');
  return payload + '.' + security.hmac('floor-page-signature', payload);
}
