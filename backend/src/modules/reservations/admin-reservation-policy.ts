import { AuthError } from '../auth/auth-security.js';
import { reviewUuid } from '../membership-review/review-policy.js';
import { koreaDate } from '../buildings/operating-policy.js';
import { reservationVersion } from './reservation-edit-policy.js';

export const ADMIN_PAGE_SIZE = 30;
export const ADMIN_MAX_RANGE_DAYS = 92;
export const BLOCK_MAX_CONFLICTS = 500;
export const BLOCK_MAX_SPACES = 200;
export const BLOCK_MAX_MS = 30 * 86400000;
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
const DAY = 86400000;
const STATUSES = ['confirmed', 'cancelled', 'all'] as const;
const BLOCK_STATUSES = ['active', 'released', 'all'] as const;

export type AdminCursor = { startAt: Date; id: string };
export type AdminListQuery = {
  buildingId: string; spaceId: string | null; from: Date; to: Date; status: typeof STATUSES[number];
  organizer: string | null; organizerSuspended: boolean; cursor: AdminCursor | null;
};
export const BLOCK_GROUP_MAX = 200;
export type BlockListQuery = {
  buildingId: string; from: Date; to: Date; status: typeof BLOCK_STATUSES[number]; cursor: AdminCursor | null; groupId: string | null;
};

function invalid(code = 'ADMIN_RESERVATIONS_INPUT_INVALID'): never {
  throw new AuthError(code, 400);
}
export function adminCursorEncode(row: { startAt: Date; id: string }): string {
  return Buffer.from(`${row.startAt.getTime()}.${row.id}`, 'utf8').toString('base64url');
}
export function adminCursorDecode(value: string): AdminCursor {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(value)) invalid();
  const match = /^(\d{1,15})\.([0-9a-f-]{36})$/.exec(Buffer.from(value, 'base64url').toString('utf8'));
  if (!match) invalid();
  const startAt = new Date(Number(match[1]));
  if (Number.isNaN(startAt.getTime())) invalid();
  let id: string;
  try { id = reviewUuid(match[2]); } catch { return invalid(); }
  const cursor = { startAt, id };
  if (adminCursorEncode(cursor) !== value) invalid();
  return cursor;
}
function strictQuery(query: unknown, allowed: string[]): Record<string, string> {
  if (query === undefined || query === null) return {};
  if (typeof query !== 'object' || Array.isArray(query)) invalid();
  const data = query as Record<string, unknown>;
  for (const [key, value] of Object.entries(data)) {
    if (!allowed.includes(key) || typeof value !== 'string') invalid();
  }
  return data as Record<string, string>;
}
function uuid(value: string): string {
  try { return reviewUuid(value); } catch { return invalid(); }
}
function seoulDate(value: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) invalid();
  const at = Date.parse(`${value}T00:00:00+09:00`);
  if (!Number.isFinite(at) || new Date(at + 9 * 3600000).toISOString().slice(0, 10) !== value) invalid();
  return at;
}
// Inclusive Seoul dates become a half-open instant range [from, to + 1 day).
export function seoulRange(from: string | undefined, to: string | undefined, now: number): { from: Date; to: Date } {
  const start = from === undefined ? seoulDate(koreaDate(now)) : seoulDate(from);
  const lastDay = to === undefined ? (from === undefined ? seoulDate(koreaDate(now + 30 * DAY)) : start + 30 * DAY) : seoulDate(to);
  if (lastDay < start || (lastDay - start) / DAY + 1 > ADMIN_MAX_RANGE_DAYS) invalid();
  return { from: new Date(start), to: new Date(lastDay + DAY) };
}
export function adminListQuery(query: unknown, now: number): AdminListQuery {
  const data = strictQuery(query, ['buildingId', 'spaceId', 'from', 'to', 'status', 'organizer', 'organizerSuspended', 'cursor']);
  if (data.buildingId === undefined) invalid();
  const status = data.status === undefined ? 'confirmed' : data.status;
  if (!(STATUSES as readonly string[]).includes(status)) invalid();
  if (data.organizerSuspended !== undefined && data.organizerSuspended !== 'true') invalid();
  let organizer: string | null = null;
  if (data.organizer !== undefined) {
    organizer = data.organizer.trim();
    if (!organizer || [...organizer].length > 50 || CONTROL.test(organizer)) invalid();
  }
  const range = seoulRange(data.from, data.to, now);
  return {
    buildingId: uuid(data.buildingId), spaceId: data.spaceId === undefined ? null : uuid(data.spaceId), ...range,
    status: status as AdminListQuery['status'], organizer, organizerSuspended: data.organizerSuspended === 'true',
    cursor: data.cursor === undefined ? null : adminCursorDecode(data.cursor)
  };
}
export function blockListQuery(query: unknown, now: number): BlockListQuery {
  const data = strictQuery(query, ['buildingId', 'groupId', 'from', 'to', 'status', 'cursor']);
  if (data.buildingId === undefined) invalid();
  if (data.groupId !== undefined) {
    // Group mode returns every member (any status, any period) and accepts no other filter.
    if (Object.keys(data).some(key => key !== 'buildingId' && key !== 'groupId')) invalid();
    const epoch = new Date(0);
    return { buildingId: uuid(data.buildingId), groupId: uuid(data.groupId), from: epoch, to: epoch, status: 'all', cursor: null };
  }
  const status = data.status === undefined ? 'active' : data.status;
  if (!(BLOCK_STATUSES as readonly string[]).includes(status)) invalid();
  return {
    buildingId: uuid(data.buildingId), ...seoulRange(data.from, data.to, now), status: status as BlockListQuery['status'],
    cursor: data.cursor === undefined ? null : adminCursorDecode(data.cursor), groupId: null
  };
}
export function upcomingCountQuery(query: unknown): { buildingId: string; floorId: string | null; spaceId: string | null } {
  const data = strictQuery(query, ['buildingId', 'floorId', 'spaceId']);
  if (data.buildingId === undefined || (data.floorId !== undefined && data.spaceId !== undefined)) invalid();
  return {
    buildingId: uuid(data.buildingId), floorId: data.floorId === undefined ? null : uuid(data.floorId),
    spaceId: data.spaceId === undefined ? null : uuid(data.spaceId)
  };
}
// Reasons are required, shown to participants, and never logged.
export function adminReason(value: unknown, code: string): string {
  if (typeof value !== 'string') invalid(code);
  const text = value.trim();
  if (!text || [...text].length > 200 || CONTROL.test(text)) invalid(code);
  return text;
}
function body(value: unknown, keys: string[], code: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(code);
  const data = value as Record<string, unknown>;
  if (Object.keys(data).some(key => !keys.includes(key))) invalid(code);
  return data;
}
export function adminCancelInput(value: unknown): { version: number; reason: string } {
  const data = body(value, ['version', 'reason'], 'RESERVATION_INPUT_INVALID');
  return { version: reservationVersion(data.version), reason: adminReason(data.reason, 'RESERVATION_CANCEL_REASON_INVALID') };
}
export function blockReleaseInput(value: unknown): { version: number } {
  const data = body(value, ['version'], 'BLOCK_INPUT_INVALID');
  try { return { version: reservationVersion(data.version) }; } catch { return invalid('BLOCK_INPUT_INVALID'); }
}
function blockInstant(value: unknown): Date {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) invalid('BLOCK_TIME_INVALID');
  const at = new Date(value);
  const date = value.slice(0, 10);
  if (!Number.isFinite(at.getTime()) || new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) !== date || Number(value.slice(11, 13)) > 23) invalid('BLOCK_TIME_INVALID');
  return at;
}
function idList(value: unknown, min: number, max: number, code: string): string[] {
  if (!Array.isArray(value) || value.length < min || value.length > max) invalid(code);
  const ids = value.map(item => {
    try { return reviewUuid(item); } catch { return invalid(code); }
  });
  if (new Set(ids).size !== ids.length) invalid(code);
  return ids.sort();
}
export type BlockInput = { buildingId: string; spaceIds: string[]; startAt: Date; endAt: Date; reason?: string; cancelReservationIds?: string[] };
// Static checks only; "not in the past" needs the database clock and runs inside the transaction.
export function blockInput(value: unknown, create: boolean): BlockInput {
  const keys = ['buildingId', 'spaceIds', 'startAt', 'endAt', ...(create ? ['reason', 'cancelReservationIds'] : [])];
  const data = body(value, keys, 'BLOCK_INPUT_INVALID');
  let buildingId: string;
  try { buildingId = reviewUuid(data.buildingId); } catch { return invalid('BLOCK_INPUT_INVALID'); }
  const spaceIds = idList(data.spaceIds, 1, BLOCK_MAX_SPACES, 'BLOCK_INPUT_INVALID');
  const startAt = blockInstant(data.startAt), endAt = blockInstant(data.endAt);
  const start = startAt.getTime(), end = endAt.getTime();
  if (start % 1800000 || end % 1800000 || end <= start || end - start > BLOCK_MAX_MS) invalid('BLOCK_TIME_INVALID');
  if (!create) return { buildingId, spaceIds, startAt, endAt };
  return {
    buildingId, spaceIds, startAt, endAt, reason: adminReason(data.reason, 'BLOCK_REASON_INVALID'),
    cancelReservationIds: idList(data.cancelReservationIds, 0, BLOCK_MAX_CONFLICTS, 'BLOCK_INPUT_INVALID')
  };
}
export function blockStartAllowed(startAt: Date, now: Date): boolean {
  return startAt.getTime() >= now.getTime();
}
// The confirmed set must match the operator's reviewed ids exactly (both sorted unique).
export function sameIdSet(current: string[], reviewed: string[]): boolean {
  const left = [...current].sort(), right = [...reviewed].sort();
  return left.length === right.length && left.every((id, index) => id === right[index]);
}
export function adminCanCancel(row: { status: string; endAt: Date }, now: Date): boolean {
  return row.status === 'CONFIRMED' && row.endAt.getTime() > now.getTime();
}
type ItemRow = {
  id: string; version: number; startAt: Date; endAt: Date; status: string; visibility: string; title: string | null;
  cancelledAt: Date | null; cancelSource: string | null;
  organizer: { name: string; status: string };
  space: { id: string; name: string; type: string; floor: { id: string; name: string } };
};
// Minimum operator view: only PUBLIC meeting-room titles; no description, roster or guest data is ever selected.
export function adminReservationItem(row: ItemRow, now: Date) {
  return {
    id: row.id, version: row.version, startAt: row.startAt.toISOString(), endAt: row.endAt.toISOString(),
    status: row.status, visibility: row.visibility,
    title: row.visibility === 'PUBLIC' && row.space.type === 'MEETING_ROOM' ? row.title : null,
    cancelledAt: row.cancelledAt?.toISOString() ?? null, cancelSource: row.cancelSource,
    space: { id: row.space.id, name: row.space.name, type: row.space.type },
    floor: { id: row.space.floor.id, name: row.space.floor.name },
    organizer: { name: row.organizer.name, suspended: row.organizer.status === 'SUSPENDED' },
    editableByAdmin: adminCanCancel(row, now)
  };
}
export const ADMIN_ITEM_SELECT = {
  id: true, version: true, startAt: true, endAt: true, status: true, visibility: true, title: true, cancelledAt: true, cancelSource: true,
  organizer: { select: { name: true, status: true } },
  space: { select: { id: true, name: true, type: true, floor: { select: { id: true, name: true } } } }
} as const;
// Cancel-reason visibility for detail views: admin/block reasons reach every full-access party; self reasons only the organizer.
export function cancelReasonVisible(source: string | null, isOrganizer: boolean): boolean {
  return isOrganizer || source === 'ADMIN' || source === 'BLOCK';
}
