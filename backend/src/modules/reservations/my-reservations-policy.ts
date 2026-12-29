import { AuthError } from '../auth/auth-security.js';
import { reviewUuid } from '../membership-review/review-policy.js';
import { reservationEditable } from './reservation-edit-policy.js';

export const MY_RESERVATIONS_PAGE_SIZE = 20;
const SCOPES = ['upcoming', 'past', 'cancelled'] as const;
const ROLES = ['all', 'organizer', 'participant'] as const;
export type MyScope = typeof SCOPES[number];
export type MyRole = typeof ROLES[number];
export type MyCursor = { startAt: Date; id: string };
export type MyReservationsQuery = { scope: MyScope; role: MyRole; cursor: MyCursor | null };

function invalid(): never {
  throw new AuthError('MY_RESERVATIONS_INPUT_INVALID', 400);
}
export function encodeCursor(row: { startAt: Date; id: string }): string {
  return Buffer.from(`${row.startAt.getTime()}.${row.id}`, 'utf8').toString('base64url');
}
export function decodeCursor(value: string): MyCursor {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(value)) invalid();
  const text = Buffer.from(value, 'base64url').toString('utf8');
  const match = /^(\d{1,15})\.([0-9a-f-]{36})$/.exec(text);
  if (!match) invalid();
  const startAt = new Date(Number(match[1]));
  if (Number.isNaN(startAt.getTime())) invalid();
  let id: string;
  try { id = reviewUuid(match[2]); } catch { return invalid(); }
  // Reject non-canonical encodings so every accepted cursor round-trips exactly.
  const cursor = { startAt, id };
  if (encodeCursor(cursor) !== value) invalid();
  return cursor;
}
export function myReservationsQuery(query: unknown): MyReservationsQuery {
  if (query === undefined || query === null) return { scope: 'upcoming', role: 'all', cursor: null };
  if (typeof query !== 'object' || Array.isArray(query)) invalid();
  const data = query as Record<string, unknown>;
  if (Object.keys(data).some(key => !['scope', 'role', 'cursor'].includes(key))) invalid();
  const pick = <T extends string>(key: string, allowed: readonly T[], fallback: T): T => {
    const value = data[key];
    if (value === undefined) return fallback;
    if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) invalid();
    return value as T;
  };
  const scope = pick('scope', SCOPES, 'upcoming');
  const role = pick('role', ROLES, 'all');
  const raw = data.cursor;
  if (raw !== undefined && typeof raw !== 'string') invalid();
  return { scope, role, cursor: raw === undefined ? null : decodeCursor(raw) };
}
export function myReservationsWhere(query: MyReservationsQuery, memberId: string, now: Date) {
  const mine = { kind: 'MEMBER' as const, memberId };
  const target = query.role === 'organizer' ? { organizerId: memberId }
    : query.role === 'participant' ? { organizerId: { not: memberId }, participants: { some: mine } }
      : { OR: [{ organizerId: memberId }, { participants: { some: mine } }] };
  const time = query.scope === 'upcoming' ? { status: 'CONFIRMED' as const, endAt: { gt: now } }
    : query.scope === 'past' ? { status: 'CONFIRMED' as const, endAt: { lte: now } }
      : { status: 'CANCELLED' as const };
  const op = query.scope === 'upcoming' ? 'gt' : 'lt';
  const keyset = query.cursor ? {
    OR: [{ startAt: { [op]: query.cursor.startAt } }, { startAt: query.cursor.startAt, id: { [op]: query.cursor.id } }]
  } : null;
  return { AND: [target, time, ...(keyset ? [keyset] : [])] };
}
export function myReservationsOrder(scope: MyScope) {
  const dir = scope === 'upcoming' ? 'asc' as const : 'desc' as const;
  return [{ startAt: dir }, { id: dir }];
}
type Row = {
  id: string; title: string | null; startAt: Date; endAt: Date; status: string; organizerId: string;
  space: { id: string; name: string; type: string; floor: { id: string; name: string; building: { id: string; name: string } } };
};
export function myReservationItem(row: Row, memberId: string, now: Date) {
  return {
    id: row.id, title: row.title, startAt: row.startAt.toISOString(), endAt: row.endAt.toISOString(), status: row.status,
    role: row.organizerId === memberId ? 'ORGANIZER' : 'PARTICIPANT',
    editable: reservationEditable(row, memberId, now),
    space: { id: row.space.id, name: row.space.name, type: row.space.type },
    floor: { id: row.space.floor.id, name: row.space.floor.name },
    building: { id: row.space.floor.building.id, name: row.space.floor.building.name }
  };
}
export function myReservationsPage(rows: Row[], memberId: string, now: Date) {
  const page = rows.slice(0, MY_RESERVATIONS_PAGE_SIZE);
  return {
    items: page.map(row => myReservationItem(row, memberId, now)),
    nextCursor: rows.length > MY_RESERVATIONS_PAGE_SIZE ? encodeCursor(page[page.length - 1]) : null
  };
}
