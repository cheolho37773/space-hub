import { AuthError } from '../auth/auth-security.js';
import { reviewUuid } from '../membership-review/review-policy.js';
import { sortedGuests, type GuestParticipant } from './participant-policy.js';
import { reservationInput, type ReservationInput } from './reservation-policy.js';

const PATCH_KEYS = ['version', 'spaceId', 'startAt', 'endAt', 'title', 'description', 'publicSummary', 'memberParticipantIds', 'guestParticipants'];
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

export type ReservationPatch = {
  version: number;
  spaceId?: string;
  fields: Record<string, unknown>;
};
export type CurrentReservation = {
  title: string | null; description: string | null; startAt: Date; endAt: Date; visibility: string;
  memberIds: string[]; guests: GuestParticipant[];
};

function invalid(code: string): never {
  throw new AuthError(code, 400);
}
export function noQuery(request: { query?: unknown }): void {
  if (request.query && typeof request.query === 'object' && Object.keys(request.query).length) invalid('RESERVATION_INPUT_INVALID');
}
export function reservationVersion(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 2147483647) invalid('RESERVATION_INPUT_INVALID');
  return value;
}
export function reservationPatch(value: unknown): ReservationPatch {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('RESERVATION_INPUT_INVALID');
  const data = value as Record<string, unknown>;
  if (Object.keys(data).some(key => !PATCH_KEYS.includes(key))) invalid('RESERVATION_INPUT_INVALID');
  const version = reservationVersion(data.version);
  const spaceId = data.spaceId === undefined ? undefined : reviewUuid(data.spaceId);
  const fields: Record<string, unknown> = {};
  for (const key of PATCH_KEYS.slice(2)) if (data[key] !== undefined) fields[key] = data[key];
  // Description may be cleared with null; creation treats absent and empty text the same.
  if (fields.description === null) fields.description = '';
  // Either participant key replaces the whole roster; the omitted kind becomes empty.
  if (fields.memberParticipantIds !== undefined || fields.guestParticipants !== undefined) {
    fields.memberParticipantIds ??= [];
    fields.guestParticipants ??= [];
  }
  // Reject malformed fields before touching the database; placeholders only fill absent required keys.
  reservationInput({ title: 'x', startAt: '2000-01-01T00:00:00Z', endAt: '2000-01-01T00:30:00Z', ...fields });
  return { version, spaceId, fields };
}
export function mergeReservation(current: CurrentReservation, patch: ReservationPatch): ReservationInput {
  return reservationInput({
    title: current.title ?? '',
    description: current.description ?? undefined,
    startAt: current.startAt.toISOString(),
    endAt: current.endAt.toISOString(),
    publicSummary: current.visibility === 'PUBLIC',
    memberParticipantIds: current.memberIds,
    guestParticipants: current.guests,
    ...patch.fields
  });
}
export function patchReplacesMembers(patch: ReservationPatch): boolean {
  return patch.fields.memberParticipantIds !== undefined;
}
export function patchReplacesGuests(patch: ReservationPatch): boolean {
  return patch.fields.guestParticipants !== undefined;
}
function sameGuests(left: GuestParticipant[], right: GuestParticipant[]): boolean {
  const a = sortedGuests(left), b = sortedGuests(right);
  return a.length === b.length && a.every((guest, index) => guest.name === b[index].name && guest.affiliation === b[index].affiliation);
}
export function sameReservation(
  current: CurrentReservation & { spaceId: string },
  next: ReservationInput & { spaceId: string; visibility: string }
): boolean {
  const members = [...current.memberIds].sort();
  const nextMembers = [...(next.memberParticipantIds ?? [])].sort();
  return current.spaceId === next.spaceId
    && current.startAt.getTime() === next.startAt.getTime()
    && current.endAt.getTime() === next.endAt.getTime()
    && (current.title ?? '') === next.title
    && current.description === next.description
    && current.visibility === next.visibility
    && members.length === nextMembers.length && members.every((id, index) => id === nextMembers[index])
    && sameGuests(current.guests, next.guestParticipants ?? []);
}
export function cancelInput(value: unknown): { version: number; reason: string | null } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('RESERVATION_INPUT_INVALID');
  const data = value as Record<string, unknown>;
  if (Object.keys(data).some(key => key !== 'version' && key !== 'reason')) invalid('RESERVATION_INPUT_INVALID');
  const version = reservationVersion(data.version);
  if (data.reason === undefined || data.reason === null) return { version, reason: null };
  if (typeof data.reason !== 'string') invalid('RESERVATION_CANCEL_REASON_INVALID');
  const text = data.reason.trim();
  if ([...text].length > 200 || CONTROL.test(text)) invalid('RESERVATION_CANCEL_REASON_INVALID');
  return { version, reason: text || null };
}
// Only the organizer may change or cancel, and only a confirmed reservation that has not started.
export function reservationEditable(row: { organizerId: string; status: string; startAt: Date }, actorId: string, now: Date): boolean {
  return row.organizerId === actorId && row.status === 'CONFIRMED' && row.startAt.getTime() > now.getTime();
}
