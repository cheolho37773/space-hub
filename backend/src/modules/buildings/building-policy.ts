import { AuthError } from '../auth/auth-security.js';
import { reviewObject } from '../membership-review/review-policy.js';

const CONTROLS = /[\u0000-\u001f\u007f-\u009f]/u;
const MULTILINE_CONTROLS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u;

export type BuildingInput = {
  name: string;
  nameKey: string;
  address: string | null;
  locationGuide: string | null;
};

function text(
  value: unknown,
  maximum: number,
  multiline: boolean,
  required: boolean
): string | null {
  if (value === null && !required) return null;
  if (typeof value !== 'string' || (multiline ? MULTILINE_CONTROLS : CONTROLS).test(value)) {
    throw new AuthError('VALIDATION_FAILED', 400);
  }
  const trimmed = value.trim();
  if ([...trimmed].length > maximum || required && !trimmed) {
    throw new AuthError('VALIDATION_FAILED', 400);
  }
  return trimmed || null;
}

export function buildingName(value: unknown): { name: string; nameKey: string } {
  const raw = text(value, Number.MAX_SAFE_INTEGER, false, true)!;
  const name = raw.replace(/\s+/gu, ' ');
  if ([...name].length > 100) throw new AuthError('VALIDATION_FAILED', 400);
  return { name, nameKey: name.replace(/[A-Z]/g, letter => letter.toLowerCase()) };
}

export function buildingInput(value: unknown, update = false): BuildingInput {
  const allowed = ['name', 'address', 'locationGuide', ...(update ? ['expectedVersion'] : [])];
  const data = reviewObject(value, allowed, update ? allowed : ['name']);
  return {
    ...buildingName(data.name),
    address: text(data.address === undefined ? null : data.address, 300, false, false),
    locationGuide: text(data.locationGuide === undefined ? null : data.locationGuide, 1000, true, false)
  };
}

export function buildingVersion(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new AuthError('VALIDATION_FAILED', 400);
  }
  return value;
}

export function buildingTransition(value: unknown): { expectedVersion: number; reason: string } {
  const data = reviewObject(value, ['expectedVersion', 'reason']);
  return {
    expectedVersion: buildingVersion(data.expectedVersion),
    reason: text(data.reason, 500, true, true)!
  };
}

export function buildingQuery(value: unknown, admin: boolean) {
  const data = reviewObject(value, ['q', 'limit', 'cursor', ...(admin ? ['status'] : [])], []);
  const q = data.q === undefined ? '' : text(data.q, 100, false, false) ?? '';
  const status = admin ? data.status ?? 'ALL' : 'ACTIVE';
  if (typeof status !== 'string' || !['ACTIVE', 'INACTIVE', 'ALL'].includes(status)) {
    throw new AuthError('VALIDATION_FAILED', 400);
  }
  return {
    q,
    status,
    page: {
      ...(data.limit === undefined ? {} : { limit: data.limit }),
      ...(data.cursor === undefined ? {} : { cursor: data.cursor })
    }
  };
}

export function buildingLiteralPattern(q: string): string {
  return '%' + q.replace(/[\\%_]/g, value => '\\' + value) + '%';
}
