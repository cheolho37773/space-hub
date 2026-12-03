import { AuthError } from '../auth/auth-security.js';
import { reviewObject, reviewUuid } from '../membership-review/review-policy.js';
import { effectiveDay, koreaDate, operatingDate, type OperatingSnapshot } from './operating-policy.js';

const invalid = (): never => { throw new AuthError('VALIDATION_FAILED', 400); };
function time(value: unknown, end = false): string {
  if (end && value === '24:00') return value;
  if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) invalid();
  return value as string;
}
export function discoveryQuery(value: unknown) {
  const data = reviewObject(value, ['floorId', 'type', 'capacity', 'amenityIds', 'date', 'start', 'end', 'limit', 'cursor'], []);
  const floorId = data.floorId === undefined ? undefined : reviewUuid(data.floorId);
  if (data.type !== undefined && data.type !== 'MEETING_ROOM' && data.type !== 'CONSULTATION_ROOM') invalid();
  let capacity: number | undefined;
  if (data.capacity !== undefined) {
    if (typeof data.capacity !== 'string' || !/^[1-9]\d{0,3}$/.test(data.capacity) || Number(data.capacity) > 1000) invalid();
    capacity = Number(data.capacity);
  }
  const raw = data.amenityIds === undefined ? [] : Array.isArray(data.amenityIds) ? data.amenityIds : [data.amenityIds];
  // Current catalogue/space editor allows at most four amenities.
  if (raw.length > 4) invalid();
  const amenityIds = [...new Set(raw.map(reviewUuid))].sort();
  const date = data.date === undefined ? koreaDate(Date.now()) : operatingDate(data.date);
  if ((data.start === undefined) !== (data.end === undefined)) invalid();
  const start = data.start === undefined ? undefined : time(data.start);
  const end = data.end === undefined ? undefined : time(data.end, true);
  if (start !== undefined && end !== undefined && start >= end) invalid();
  return { floorId, type: data.type as 'MEETING_ROOM' | 'CONSULTATION_ROOM' | undefined, capacity, amenityIds, date, start, end, page: { limit: data.limit, cursor: data.cursor } };
}
export function matchesOperating(snapshot: OperatingSnapshot, input: Pick<ReturnType<typeof discoveryQuery>, 'date' | 'start' | 'end'>): boolean {
  return effectiveDay(snapshot, input.date).intervals.some(row => input.start === undefined
    || row.start <= input.start && row.end >= input.end!);
}
