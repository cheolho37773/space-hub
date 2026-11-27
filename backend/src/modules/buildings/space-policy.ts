import { AuthError } from '../auth/auth-security.js';
import { reviewObject, reviewUuid } from '../membership-review/review-policy.js';
import { buildingName, buildingVersion } from './building-policy.js';

export type SpaceType = 'MEETING_ROOM' | 'CONSULTATION_ROOM';
export type SpaceInput = { name: string; nameKey: string; type: SpaceType; capacity: number; guide: string | null; amenityIds: string[]; expectedVersion?: number };

export function spaceInput(value: unknown, update = false): SpaceInput {
  const data = reviewObject(value, ['name', 'type', 'capacity', 'guide', 'amenityIds', ...(update ? ['expectedVersion'] : [])]);
  if (data.type !== 'MEETING_ROOM' && data.type !== 'CONSULTATION_ROOM') throw new AuthError('VALIDATION_FAILED', 400);
  if (typeof data.capacity !== 'number' || !Number.isInteger(data.capacity) || data.capacity < 1 || data.capacity > 1000) throw new AuthError('VALIDATION_FAILED', 400);
  if (data.guide !== null && (typeof data.guide !== 'string' || [...data.guide.trim()].length > 1000
    || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(data.guide))) throw new AuthError('VALIDATION_FAILED', 400);
  if (!Array.isArray(data.amenityIds) || data.amenityIds.length > 4) throw new AuthError('VALIDATION_FAILED', 400);
  const amenityIds = data.amenityIds.map(reviewUuid).sort();
  if (new Set(amenityIds).size !== amenityIds.length) throw new AuthError('VALIDATION_FAILED', 400);
  return {
    ...buildingName(data.name),
    type: data.type,
    capacity: data.capacity,
    guide: typeof data.guide === 'string' ? data.guide.trim() || null : null,
    amenityIds,
    ...(update ? { expectedVersion: buildingVersion(data.expectedVersion) } : {})
  };
}

export function spaceQuery(value: unknown, admin: boolean) {
  const data = reviewObject(value, ['limit', 'cursor', ...(admin ? ['status'] : [])], []);
  const status = admin ? data.status ?? 'ALL' : 'ACTIVE';
  if (typeof status !== 'string' || !['ACTIVE', 'INACTIVE', 'ALL'].includes(status)) throw new AuthError('VALIDATION_FAILED', 400);
  return { status, page: { limit: data.limit, cursor: data.cursor } };
}

// Reservation metadata boundary only; meeting-room title/attendee policy is undecided.
export function reservationDetailDefault(
  type: SpaceType
): 'PRIVATE' | 'UNDECIDED' {
  return type === 'CONSULTATION_ROOM' ? 'PRIVATE' : 'UNDECIDED';
}
