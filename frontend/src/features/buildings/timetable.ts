import { parseSpace, responseObject } from './spaces.ts';
import { discoveryParams, type DiscoveryFilters, type DiscoverySpace } from './discovery.ts';
export type TimeRange = { startAt: string; endAt: string };
export type BusyRange = TimeRange & { kind: 'RESERVED' | 'BLOCKED'; detailAccess?: 'FULL' | 'SUMMARY' | 'NONE'; reservationId?: string };
export type TimetableRow = { space: DiscoverySpace; operatingIntervals: TimeRange[]; busyIntervals: BusyRange[]; unoccupiedIntervals: TimeRange[] };
export type TimetablePage = { date: string; timeZone: 'Asia/Seoul'; asOf: string; items: TimetableRow[]; nextCursor: string | null };
const exact = (row: Record<string, unknown>, keys: string[]) => Object.keys(row).length === keys.length && Object.keys(row).every(key => keys.includes(key));
export const dayStart = (date: string) => Date.parse(date + 'T00:00:00+09:00');
const WORKDAY_START = 480;

// The first minute to show: 30 minutes before the earliest opening. A space that is already open at midnight counts from 08:00,
// so one round-the-clock space does not push the working day out of view.
export function firstVisibleMinute(page: Pick<TimetablePage, 'date' | 'items'>, now: number): number {
  const start = dayStart(page.date);
  const minute = (now - start) / 60000;
  const isToday = minute >= 0 && minute < 1440;
  const open = page.items.flatMap(row => row.operatingIntervals.map(range => ({
    from: (Date.parse(range.startAt) - start) / 60000,
    to: (Date.parse(range.endAt) - start) / 60000,
  })));

  const openings = open.map(range => (range.from === 0 && range.to > WORKDAY_START ? WORKDAY_START : range.from));
  const first = openings.length ? Math.max(0, Math.min(...openings) - 30) : 0;
  if (!isToday) return first;

  // Before the working day, keep the current time in view when a space is open right now.
  const recent = Math.max(0, minute - 120);
  const openNow = open.some(range => range.from <= minute && minute < range.to);
  return openNow && minute < first ? recent : Math.max(first, recent);
}

export function timetableParams(fields: DiscoveryFilters) { return discoveryParams({ ...fields, start: '', end: '' }); }
export function timeLabel(value: string, date: string) {
  if (Date.parse(value) === dayStart(date) + 86400000) return '24:00';
  const d = new Date(value);
  return d.toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul', hour12: false, hour: '2-digit', minute: '2-digit', ...(d.getUTCSeconds() ? { second: '2-digit' } : {}) });
}
export const intervalLabel = (row: TimeRange, date: string) => `${timeLabel(row.startAt, date)}~${timeLabel(row.endAt, date)}`;
export function parseTimetable(value: unknown, buildingId: string, detailLinks = false): TimetablePage {
  const body = responseObject(value);
  if (!exact(body, ['date', 'timeZone', 'asOf', 'items', 'nextCursor']) || typeof body.date !== 'string'
    || !/^\d{4}-\d{2}-\d{2}$/.test(body.date) || body.date.startsWith('0000-') || !Number.isFinite(Date.parse(body.date)) || new Date(body.date).toISOString().slice(0, 10) !== body.date
    || body.timeZone !== 'Asia/Seoul' || typeof body.asOf !== 'string' || !Number.isFinite(Date.parse(body.asOf))
    || !Array.isArray(body.items) || body.items.length > 50
    || !(body.nextCursor === null || typeof body.nextCursor === 'string' && body.nextCursor.length <= 1024)) throw new Error('Invalid timetable');
  const date = body.date;
  function ranges(value: unknown, busy = false) {
    if (!Array.isArray(value) || value.length > 10001) throw new Error('Invalid intervals');
    return value.map(value => {
      const row = responseObject(value);
      const linked = busy && detailLinks && row.kind === 'RESERVED';
      const readable = linked && ['FULL', 'SUMMARY'].includes(String(row.detailAccess));
      if (linked && (!['FULL', 'SUMMARY', 'NONE'].includes(String(row.detailAccess))
        || readable && (typeof row.reservationId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(row.reservationId)))) throw new Error('Invalid detail reference');
      if (!exact(row, ['startAt', 'endAt', ...(busy ? ['kind'] : []), ...(linked ? ['detailAccess'] : []), ...(readable ? ['reservationId'] : [])]) || typeof row.startAt !== 'string' || typeof row.endAt !== 'string'
        || !Number.isFinite(Date.parse(row.startAt)) || !Number.isFinite(Date.parse(row.endAt))
        || Date.parse(row.startAt) < dayStart(date) || Date.parse(row.endAt) > dayStart(date) + 86400000
        || Date.parse(row.startAt) >= Date.parse(row.endAt) || busy && !['RESERVED', 'BLOCKED'].includes(String(row.kind))) throw new Error('Invalid interval');
      return { startAt: row.startAt, endAt: row.endAt, ...(busy ? { kind: row.kind as BusyRange['kind'] } : {}),
        ...(linked ? { detailAccess: row.detailAccess as BusyRange['detailAccess'] } : {}),
        ...(readable ? { reservationId: row.reservationId as string } : {}) };
    });
  }
  const items = body.items.map(value => {
    const row = responseObject(value), raw = responseObject(row.space);
    const { buildingName, floorName, ...base } = raw;
    if (!exact(row, ['space', 'operatingIntervals', 'busyIntervals', 'unoccupiedIntervals']) || typeof buildingName !== 'string' || !buildingName
      || typeof floorName !== 'string' || !floorName || typeof base.floorId !== 'string') throw new Error('Invalid timetable row');
    return { space: { ...parseSpace(base, buildingId, base.floorId), buildingName, floorName }, operatingIntervals: ranges(row.operatingIntervals),
      busyIntervals: ranges(row.busyIntervals, true) as BusyRange[], unoccupiedIntervals: ranges(row.unoccupiedIntervals) };
  });
  if (new Set(items.map(row => row.space.id)).size !== items.length) throw new Error('Duplicate space');
  return { date, timeZone: 'Asia/Seoul', asOf: body.asOf, nextCursor: body.nextCursor as string | null, items };
}
// Independent overlap groups preserve exact interval height; adjacent cards use a new group.
export function layoutBusy(rows: BusyRange[]) {
  const sorted = rows.map((row, index) => ({ ...row, index })).sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt) || Date.parse(a.endAt) - Date.parse(b.endAt));
  const result: (BusyRange & { index: number; lane: number; lanes: number })[] = [];
  let group: typeof sorted = [], end = -Infinity;
  function flush() {
    const laneEnds: number[] = [];
    const assigned = group.map(row => {
      let lane = laneEnds.findIndex(value => value <= Date.parse(row.startAt));
      if (lane < 0) lane = laneEnds.length;
      laneEnds[lane] = Date.parse(row.endAt);
      return { ...row, lane };
    });
    result.push(...assigned.map(row => ({ ...row, lanes: laneEnds.length })));
    group = [];
  }
  for (const row of sorted) {
    if (group.length && Date.parse(row.startAt) >= end) { flush(); end = -Infinity; }
    group.push(row); end = Math.max(end, Date.parse(row.endAt));
  }
  flush(); return result;
}
export function outsideRanges(open: TimeRange[], date: string): TimeRange[] {
  const result: TimeRange[] = []; let cursor = dayStart(date);
  for (const row of open) {
    if (Date.parse(row.startAt) > cursor) result.push({ startAt: new Date(cursor).toISOString(), endAt: row.startAt });
    cursor = Math.max(cursor, Date.parse(row.endAt));
  }
  if (cursor < dayStart(date) + 86400000) result.push({ startAt: new Date(cursor).toISOString(), endAt: new Date(dayStart(date) + 86400000).toISOString() });
  return result;
}
