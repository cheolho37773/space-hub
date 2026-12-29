import { AuthError } from '../auth/auth-security.js';
import type { DetailAccess } from './reservation-detail-policy.js';
import { reviewObject } from '../membership-review/review-policy.js';
import { discoveryQuery } from '../buildings/discovery-policy.js';
import { effectiveDay, operatingDate, type OperatingSnapshot } from '../buildings/operating-policy.js';

export type TimeRange = { startAt: string; endAt: string };
export type BusyRange = TimeRange & { kind: 'RESERVED' | 'BLOCKED'; detailAccess?: DetailAccess; reservationId?: string };
export type BusyRecord = { startAt: Date; endAt: Date; kind: BusyRange['kind']; detailAccess?: DetailAccess; reservationId?: string };
type Span = [number, number];
export function timetableQuery(value: unknown) {
  const data = reviewObject(value, ['date', 'floorId', 'type', 'capacity', 'amenityIds', 'limit', 'cursor', 'detailLinks'], []);
  if (data.detailLinks !== undefined && data.detailLinks !== '1') throw new AuthError('VALIDATION_FAILED', 400);
  const { detailLinks, ...query } = data;
  return { ...discoveryQuery(query), detailLinks: detailLinks === '1' };
}
export function dayBounds(value: unknown) {
  const date = operatingDate(value);
  const start = Date.parse(date + 'T00:00:00+09:00');
  return { date, start, end: start + 86400000 };
}
function merge(spans: Span[]): Span[] {
  const result: Span[] = [];
  for (const [start, end] of spans.sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
    const previous = result.at(-1);
    if (previous && start <= previous[1]) previous[1] = Math.max(previous[1], end);
    else result.push([start, end]);
  }
  return result;
}
const publicRange = ([start, end]: Span): TimeRange => ({ startAt: new Date(start).toISOString(), endAt: new Date(end).toISOString() });
export function timetableIntervals(snapshot: OperatingSnapshot, date: string, records: BusyRecord[]) {
  const day = dayBounds(date);
  const minute = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
  const operating = merge(effectiveDay(snapshot, date).intervals.map(row => [day.start + minute(row.start) * 60000, day.start + minute(row.end) * 60000]));
  const busy = records.flatMap(row => {
    const start = Math.max(day.start, row.startAt.getTime()), end = Math.min(day.end, row.endAt.getTime());
    return start < end ? [{ ...publicRange([start, end]), kind: row.kind,
      ...(row.kind === 'RESERVED' && row.detailAccess ? { detailAccess: row.detailAccess,
        ...(row.detailAccess !== 'NONE' && row.reservationId ? { reservationId: row.reservationId } : {}) } : {}) }] : [];
  }).sort((a, b) => a.startAt.localeCompare(b.startAt) || a.endAt.localeCompare(b.endAt) || a.kind.localeCompare(b.kind));
  const occupied = merge(busy.map(row => [Date.parse(row.startAt), Date.parse(row.endAt)]));
  const free: Span[] = [];
  for (const [start, end] of operating) {
    let cursor = start;
    for (const [left, right] of occupied) {
      if (right <= cursor || left >= end) continue;
      if (left > cursor) free.push([cursor, Math.min(left, end)]);
      cursor = Math.max(cursor, right);
      if (cursor >= end) break;
    }
    if (cursor < end) free.push([cursor, end]);
  }
  return { operatingIntervals: operating.map(publicRange), busyIntervals: busy, unoccupiedIntervals: free.map(publicRange) };
}
