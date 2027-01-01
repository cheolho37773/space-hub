import { todaySeoul } from '../buildings/discovery.ts';
import { addDays, covers, freeSlots, minuteLabel } from '../buildings/reservation.ts';
import { dayStart, type BusyRange, type TimetableRow } from '../buildings/timetable.ts';

export const DURATIONS = [30, 60, 90, 120] as const;
export const MAX_DAYS_AHEAD = 30;
const DAY = 1440;

export const minuteOf = (time: string, date: string) => (Date.parse(time) - dayStart(date)) / 60_000;
export const durationLabel = (minutes: number) => ({ 30: '30분', 60: '1시간', 90: '1시간 반', 120: '2시간' })[minutes] ?? `${minutes}분`;

export function validDate(value: string | null): string | null {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString().slice(0, 10) === value ? value : null;
}

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
export const weekday = (date: string) => WEEKDAYS[new Date(date).getUTCDay()]!;
export function dateLabel(date: string): string {
  const [, month, day] = date.split('-').map(Number);
  return `${month}월 ${day}일 ${weekday(date)}요일`;
}

export type Axis = { start: number; end: number };

// Whole hours that hold every opening and every entry of the day.
export function dayAxis(rows: TimetableRow[], date: string): Axis {
  const ranges = rows.flatMap(row => [...row.operatingIntervals, ...row.busyIntervals]);
  if (!ranges.length) return { start: 480, end: 1320 };
  return {
    start: Math.floor(Math.min(...ranges.map(range => minuteOf(range.startAt, date))) / 60) * 60,
    end: Math.ceil(Math.max(...ranges.map(range => minuteOf(range.endAt, date))) / 60) * 60
  };
}
export const axisPercent = (minute: number, axis: Axis) => `${(Math.min(Math.max(minute, axis.start), axis.end) - axis.start) / (axis.end - axis.start) * 100}%`;

// Basement floors come first, so the list climbs the building.
function floorRank(name: string): number {
  const level = Number(/\d+/.exec(name)?.[0] ?? Number.NaN);
  if (Number.isNaN(level)) return 1_000;
  return /지하|^B/i.test(name) ? -level : level;
}
export function sortRows(rows: TimetableRow[]): TimetableRow[] {
  return [...rows].sort((a, b) => a.space.buildingName.localeCompare(b.space.buildingName, 'ko')
    || floorRank(a.space.floorName) - floorRank(b.space.floorName)
    || a.space.floorName.localeCompare(b.space.floorName, 'ko')
    || a.space.name.localeCompare(b.space.name, 'ko', { numeric: true }));
}

// A start is free when the whole stay is open and empty. `next` is the following day, for stays over midnight.
export function isFree(row: TimetableRow, date: string, minute: number, duration: number, now: number, next: TimetableRow | null = null): boolean {
  const start = dayStart(date) + minute * 60_000;
  if (start < now || date > addDays(todaySeoul(now), MAX_DAYS_AHEAD)) return false;
  return covers([...row.unoccupiedIntervals, ...(next?.unoccupiedIntervals ?? [])], start, start + duration * 60_000);
}

export function nearestStart(row: TimetableRow, date: string, minute: number, duration: number, now: number): number | null {
  const free = freeSlots(row, date, now).filter(start => isFree(row, date, start, duration, now));
  return free.reduce<number | null>((best, start) => best === null || Math.abs(start - minute) <= Math.abs(best - minute) ? start : best, null);
}

// How long the space stays empty from `minute`. null when it is not empty then.
export function freeUntil(row: TimetableRow, date: string, minute: number): { minute: number; booked: boolean } | null {
  const range = row.unoccupiedIntervals.find(item => minuteOf(item.startAt, date) <= minute && minute < minuteOf(item.endAt, date));
  if (!range) return null;
  return { minute: minuteOf(range.endAt, date), booked: row.busyIntervals.some(item => item.startAt === range.endAt) };
}

export type SpaceStatus = { free: boolean; text: string };
// What a visitor at the door needs: is it empty now, and until when.
export function statusNow(row: TimetableRow, now: number): SpaceStatus {
  const date = todaySeoul(now), minute = (now - dayStart(date)) / 60_000;
  const time = (value: number) => value === DAY ? '24:00' : minuteLabel(value);
  const until = freeUntil(row, date, minute);
  if (until) return { free: true, text: until.booked ? `지금 비어 있음 · ${time(until.minute)}까지` : '지금 비어 있음' };

  const entry = (at: number) => row.busyIntervals.find(range => minuteOf(range.startAt, date) <= at && at < minuteOf(range.endAt, date));
  const current = entry(minute);
  if (current) {
    // Back-to-back entries count as one stay.
    let end = minuteOf(current.endAt, date);
    for (let next = entry(end); next; next = entry(end)) end = minuteOf(next.endAt, date);
    return { free: false, text: `${current.kind === 'BLOCKED' ? '점검 중' : '사용 중'} · ${time(end)}에 끝남` };
  }

  const opening = row.operatingIntervals.map(range => minuteOf(range.startAt, date)).filter(start => start > minute).sort((a, b) => a - b)[0];
  if (opening !== undefined) return { free: false, text: `운영 시간 아님 · ${time(opening)} 시작` };
  return { free: false, text: row.operatingIntervals.length ? '오늘 운영 끝남' : '오늘 운영하지 않음' };
}

export const bookingLink = (space: { id: string; buildingId: string }) => `/timetable?${new URLSearchParams({ buildingId: space.buildingId, space: space.id })}`;

export type FindQuery = { start: number; duration: number; capacity: number; type: string; amenities: string[] };
export type FindResult = { open: TimetableRow[]; near: { row: TimetableRow; start: number }[] };
export function findSpaces(rows: TimetableRow[], date: string, query: FindQuery, now: number): FindResult {
  const fits = rows.filter(row => row.space.capacity >= query.capacity && (!query.type || row.space.type === query.type)
    && query.amenities.every(code => row.space.amenities.some(item => item.code === code)));
  const open = fits.filter(row => isFree(row, date, query.start, query.duration, now));
  const near = fits.filter(row => !open.includes(row)).flatMap(row => {
    const start = nearestStart(row, date, query.start, query.duration, now);
    return start === null ? [] : [{ row, start }];
  });
  return { open, near: near.sort((a, b) => Math.abs(a.start - query.start) - Math.abs(b.start - query.start)) };
}

// Starts that fit before midnight and are still ahead.
export function searchStarts(date: string, duration: number, now: number): number[] {
  return Array.from({ length: 48 }, (_, index) => index * 30)
    .filter(minute => minute + duration <= DAY && dayStart(date) + minute * 60_000 >= now);
}

export type PhoneItem = { kind: 'slot'; minute: number } | { kind: 'busy'; minute: number; range: BusyRange };
export function phoneItems(row: TimetableRow, date: string, now: number): PhoneItem[] {
  const busy = row.busyIntervals.filter(range => Date.parse(range.endAt) > now)
    .map(range => ({ kind: 'busy' as const, minute: minuteOf(range.startAt, date), range }));
  const slots = freeSlots(row, date, now).map(minute => ({ kind: 'slot' as const, minute }));
  return [...busy, ...slots].sort((a, b) => a.minute - b.minute);
}

export const busyLabel = (range: BusyRange) => range.kind === 'BLOCKED' ? '점검·공사' : range.detailAccess === 'FULL' ? '내 예약' : '예약됨';
export const readable = (range: BusyRange) => range.kind === 'RESERVED' && Boolean(range.reservationId) && range.detailAccess !== 'NONE';
