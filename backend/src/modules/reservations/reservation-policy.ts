import { guestParticipants, sortedGuests, type GuestParticipant, memberParticipantIds } from './participant-policy.js';
import { createHash } from 'node:crypto';
import { AuthError } from '../auth/auth-security.js';
import { koreaDate, operatingIntervalAllowed, type OperatingSnapshot } from '../buildings/operating-policy.js';

const DAY = 86400000;
export type ReservationInput = { title: string; description: string | null; startAt: Date; endAt: Date; publicSummary?: boolean; memberParticipantIds?: string[]; guestParticipants?: GuestParticipant[] };
function invalid(code: string): never {
  throw new AuthError(code, 400);
}
export function reservationKey(value: unknown): string {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) invalid('IDEMPOTENCY_KEY_INVALID');
  return value.toLowerCase();
}
function instant(value: unknown): Date {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) invalid('RESERVATION_TIME_INVALID');
  const at = new Date(value);
  if (!Number.isFinite(at.getTime())) invalid('RESERVATION_TIME_INVALID');
  // Date.parse normalizes impossible dates; validate the supplied calendar separately.
  const date = value.slice(0, 10);
  if (new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) !== date || Number(value.slice(11, 13)) > 23) invalid('RESERVATION_TIME_INVALID');
  return at;
}
export function reservationInput(value: unknown): ReservationInput {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('RESERVATION_INPUT_INVALID');
  const data = value as Record<string, unknown>;
  if (Object.keys(data).some(key => !['title', 'description', 'startAt', 'endAt', 'publicSummary', 'memberParticipantIds', 'guestParticipants'].includes(key))) invalid('RESERVATION_INPUT_INVALID');
  if (typeof data.title !== 'string' || !data.title.trim() || data.title.trim().length > 100) invalid('RESERVATION_TITLE_INVALID');
  if (data.description !== undefined && (typeof data.description !== 'string' || data.description.length > 1000)) invalid('RESERVATION_DESCRIPTION_INVALID');
  if (data.publicSummary !== undefined && typeof data.publicSummary !== 'boolean') invalid('RESERVATION_INPUT_INVALID');
  return {
    publicSummary: data.publicSummary === true,
    memberParticipantIds: memberParticipantIds(data.memberParticipantIds),
    guestParticipants: sortedGuests(guestParticipants(data.guestParticipants)),
    title: data.title.trim(),
    description: typeof data.description === 'string' ? data.description.trim() || null : null,
    startAt: instant(data.startAt),
    endAt: instant(data.endAt)
  };
}
export function reservationDates(input: ReservationInput): string[] {
  return [...new Set([koreaDate(input.startAt.getTime()), koreaDate(input.endAt.getTime() - 1)])];
}
export function validateReservation(input: ReservationInput, snapshot: OperatingSnapshot, capacity: number, now = Date.now()): void {
  const start = input.startAt.getTime(), end = input.endAt.getTime();
  if (start % 1800000 || end % 1800000) invalid('RESERVATION_TIME_ALIGNMENT');
  if (end - start < 1800000 || end - start > 7200000) invalid('RESERVATION_DURATION_INVALID');
  if (start < now) invalid('RESERVATION_START_PAST');
  const today = Date.parse(koreaDate(now) + 'T00:00:00Z');
  const delta = Date.parse(koreaDate(start) + 'T00:00:00Z') - today;
  if (delta < 0 || delta > 30 * DAY) invalid('RESERVATION_DATE_OUT_OF_RANGE');
  if (capacity < 1 + (input.memberParticipantIds?.length ?? 0) + (input.guestParticipants?.length ?? 0)) invalid('RESERVATION_CAPACITY_EXCEEDED');
  if (!operatingIntervalAllowed(snapshot, input.startAt, input.endAt)) invalid('RESERVATION_OUTSIDE_OPERATING_HOURS');
}

export function reservationFingerprint(spaceId: string, input: ReservationInput): string {
  const fields: unknown[] = [spaceId, input.title, input.description, input.startAt.toISOString(), input.endAt.toISOString()];
  // Preserve stored F25 fingerprints for legacy/private retries; false and omitted normalize identically.
  if (input.publicSummary === true) fields.push(true);
  if (input.memberParticipantIds?.length) fields.push({ memberParticipantIds: input.memberParticipantIds });
  if (input.guestParticipants?.length) fields.push({ guestParticipants: input.guestParticipants.map(guest => [guest.name, guest.affiliation]) });
  return createHash('sha256').update(JSON.stringify(fields)).digest('hex');
}

export function reservationVisibility(publicSummary: boolean | undefined, type: string): 'PUBLIC' | 'PRIVATE' {
  return publicSummary === true && type === 'MEETING_ROOM' ? 'PUBLIC' : 'PRIVATE';
}
