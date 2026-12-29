import { AuthError } from '../auth/auth-security.js';
import { pendingMemberInput } from '../members/member-policy.js';

export function reviewUuid(value: unknown): string {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)) {
    throw new AuthError('VALIDATION_FAILED', 400);
  }
  return value.toLowerCase();
}

export function reviewObject(value: unknown, allowed: string[], required = allowed): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new AuthError('VALIDATION_FAILED', 400);
  }
  const data = value as Record<string, unknown>;
  if (Object.keys(data).some(key => !allowed.includes(key)) || required.some(key => !Object.hasOwn(data, key))) {
    throw new AuthError('VALIDATION_FAILED', 400);
  }
  return data;
}

export function reviewVersion(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 || value > 2147483647) {
    throw new AuthError('VALIDATION_FAILED', 400);
  }
  return value;
}

export function rejectionReason(value: unknown): string {
  if (typeof value !== 'string') throw new AuthError('VALIDATION_FAILED', 400);
  const normalized = value.replace(/\r\n/g, '\n');
  if (/[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/u.test(normalized)) {
    throw new AuthError('VALIDATION_FAILED', 400);
  }
  const reason = normalized.trim();
  const points = [...reason];
  if (points.length < 1 || points.length > 500 || points.some(point => {
    const code = point.codePointAt(0)!;
    return code >= 0xD800 && code <= 0xDFFF;
  })) {
    throw new AuthError('VALIDATION_FAILED', 400);
  }
  return reason;
}

export function resubmissionInput(value: unknown, email: string) {
  const data = reviewObject(
    value,
    ['applicationId', 'expectedVersion', 'name', 'department'],
    ['applicationId', 'expectedVersion', 'name']
  );
  let department = data.department;
  if (typeof department === 'string' && !department.trim() && !/[\u0000-\u001F\u007F]/.test(department)) {
    department = undefined;
  }
  let profile;
  try {
    profile = pendingMemberInput({
      email,
      name: data.name,
      ...(department === undefined ? {} : { department })
    });
  } catch {
    throw new AuthError('VALIDATION_FAILED', 400);
  }
  return {
    applicationId: reviewUuid(data.applicationId),
    expectedVersion: reviewVersion(data.expectedVersion),
    name: profile.name,
    department: profile.department ?? null
  };
}

export type ReviewBoundary = { at: Date; id: string };

export function reviewPage(query: unknown, scope: string, statusFilter = false) {
  const allowed = statusFilter ? ['status', 'limit', 'cursor'] : ['limit', 'cursor'];
  const data = reviewObject(query, allowed, []);
  if (Object.values(data).some(value => typeof value !== 'string')) {
    throw new AuthError('VALIDATION_FAILED', 400);
  }
  const status = data.status ?? 'PENDING';
  if (statusFilter && !['PENDING', 'APPROVED', 'REJECTED'].includes(status as string)) {
    throw new AuthError('VALIDATION_FAILED', 400);
  }
  const limit = data.limit === undefined ? 20 : Number(data.limit);
  if (data.limit !== undefined && !/^[1-9][0-9]?$/.test(data.limit as string) || limit < 1 || limit > 50) {
    throw new AuthError('VALIDATION_FAILED', 400);
  }
  const cursorScope = statusFilter ? scope + ':' + status : scope;
  let boundary: ReviewBoundary | undefined;
  if (data.cursor !== undefined) {
    const raw = data.cursor as string;
    if (!raw || raw.length > 512 || !/^[A-Za-z0-9_-]+$/.test(raw) || Buffer.from(raw, 'base64url').toString('base64url') !== raw) {
      throw new AuthError('VALIDATION_FAILED', 400);
    }
    let decoded;
    try {
      decoded = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as unknown;
    } catch {
      throw new AuthError('VALIDATION_FAILED', 400);
    }
    const cursor = reviewObject(decoded, ['at', 'id', 'scope']);
    if (cursor.scope !== cursorScope || typeof cursor.at !== 'string') {
      throw new AuthError('VALIDATION_FAILED', 400);
    }
    const at = new Date(cursor.at);
    if (!Number.isFinite(at.getTime()) || at.toISOString() !== cursor.at) {
      throw new AuthError('VALIDATION_FAILED', 400);
    }
    boundary = { at, id: reviewUuid(cursor.id) };
  }
  return { status: status as string, limit, scope: cursorScope, boundary };
}

export function reviewCursor(row: { sortAt: Date; id: string }, scope: string): string {
  return Buffer.from(JSON.stringify({ at: row.sortAt.toISOString(), id: row.id, scope })).toString('base64url');
}
