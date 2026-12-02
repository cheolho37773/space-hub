import { AuthError } from '../auth/auth-security.js';
import { reviewObject } from '../membership-review/review-policy.js';

export type OperatingMode = 'WEEKLY' | 'INHERIT';
export type OperatingWindow = { weekday: number; startMinute: number; endMinute: number };
export type OperatingInterval = { start: string; end: string };
export type OperatingSnapshot = {
  active: boolean;
  building: { windows: OperatingWindow[]; closures: string[] };
  floor?: { mode: OperatingMode; windows: OperatingWindow[]; closures: string[] } | null;
  space: { mode: OperatingMode; windows: OperatingWindow[]; closures: string[] } | null;
};
const DAY = 86400000;
const KST = 9 * 3600000;
function invalid(): never {
  throw new AuthError('VALIDATION_FAILED', 400);
}

export function operatingVersion(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > 2147483646) invalid();
  return value;
}

export function operatingDate(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000-')) invalid();
  const date = new Date(value + 'T00:00:00.000Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) invalid();
  return value;
}

export function koreaDate(now = Date.now()): string {
  if (!Number.isFinite(now)) invalid();
  return new Date(now + KST).toISOString().slice(0, 10);
}

export function dateRange(from: unknown, to: unknown): string[] {
  const start = operatingDate(from), end = operatingDate(to);
  const first = Date.parse(start + 'T00:00:00.000Z'), last = Date.parse(end + 'T00:00:00.000Z');
  const count = (last - first) / DAY + 1;
  if (count < 1 || count > 31) invalid();
  return Array.from({ length: count }, (_, index) => new Date(first + index * DAY).toISOString().slice(0, 10));
}

export function closureDate(value: unknown, now = Date.now()): string {
  const date = operatingDate(value);
  const distance = (Date.parse(date + 'T00:00:00Z') - Date.parse(koreaDate(now) + 'T00:00:00Z')) / DAY;
  if (distance < 0 || distance > 366) invalid();
  return date;
}

function minute(value: unknown, end: boolean): number {
  if (end && value === '24:00') return 1440;
  if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) invalid();
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
}

export function clock(minuteValue: number): string {
  return `${String(Math.floor(minuteValue / 60)).padStart(2, '0')}:${String(minuteValue % 60).padStart(2, '0')}`;
}

export function weeklyInput(value: unknown, building: boolean) {
  const data = reviewObject(value, ['expectedVersion', 'mode', 'windows']);
  const expectedVersion = operatingVersion(data.expectedVersion);
  if (data.mode !== 'WEEKLY' && (building || data.mode !== 'INHERIT')) invalid();
  if (!Array.isArray(data.windows) || data.windows.length > 28 || data.mode === 'INHERIT' && data.windows.length) invalid();
  const counts = Array<number>(7).fill(0);
  const sorted = data.windows.map(value => {
    const row = reviewObject(value, ['weekday', 'start', 'end']);
    if (typeof row.weekday !== 'number' || !Number.isInteger(row.weekday) || row.weekday < 0 || row.weekday > 6) invalid();
    counts[row.weekday] = counts[row.weekday]! + 1;
    if (counts[row.weekday]! > 4) invalid();
    const startMinute = minute(row.start, false), endMinute = minute(row.end, true);
    if (startMinute >= endMinute) invalid();
    return { weekday: row.weekday, startMinute, endMinute };
  }).sort((a, b) => a.weekday - b.weekday || a.startMinute - b.startMinute);
  const windows: OperatingWindow[] = [];
  for (const row of sorted) {
    const previous = windows.at(-1);
    if (previous?.weekday === row.weekday && previous.endMinute > row.startMinute) invalid();
    if (previous?.weekday === row.weekday && previous.endMinute === row.startMinute) previous.endMinute = row.endMinute;
    else windows.push({ ...row });
  }
  return { expectedVersion, mode: data.mode as OperatingMode, windows };
}

export const fullWeek = (): OperatingWindow[] => Array.from({ length: 7 }, (_, weekday) => ({ weekday, startMinute: 0, endMinute: 1440 }));
export const publicWindows = (windows: OperatingWindow[]) => windows.map(row => ({ weekday: row.weekday, start: clock(row.startMinute), end: clock(row.endMinute) }));

export function effectiveDay(snapshot: OperatingSnapshot, value: unknown) {
  const date = operatingDate(value);
  if (!snapshot.active) return { date, intervals: [] as OperatingInterval[], reason: 'NOT_OPERATING' as const };
  if (snapshot.building.closures.includes(date) || snapshot.floor?.closures.includes(date) || snapshot.space?.closures.includes(date)) {
    return { date, intervals: [] as OperatingInterval[], reason: 'CLOSED' as const };
  }
  const weekday = new Date(date + 'T00:00:00Z').getUTCDay();
  const building = snapshot.building.windows.filter(row => row.weekday === weekday);
  const space = !snapshot.space || snapshot.space.mode === 'INHERIT'
    ? [{ weekday, startMinute: 0, endMinute: 1440 }]
    : snapshot.space.windows.filter(row => row.weekday === weekday);
  const floor = !snapshot.floor || snapshot.floor.mode === 'INHERIT'
    ? [{ weekday, startMinute: 0, endMinute: 1440 }]
    : snapshot.floor.windows.filter(row => row.weekday === weekday);
  const intervals: OperatingInterval[] = [];
  for (const outer of building) {
    for (const inner of space) {
      for (const middle of floor) {
        const start = Math.max(outer.startMinute, middle.startMinute, inner.startMinute);
        const end = Math.min(outer.endMinute, middle.endMinute, inner.endMinute);
        if (start < end) intervals.push({ start: clock(start), end: clock(end) });
      }
    }
  }
  intervals.sort((a, b) => a.start.localeCompare(b.start));
  return { date, intervals, reason: intervals.length ? null : 'OUTSIDE_HOURS' as const };
}

// Single server predicate for future booking callers. End is exclusive, including KST midnight.
export function operatingIntervalAllowed(snapshot: OperatingSnapshot, start: Date, end: Date): boolean {
  const from = start.getTime(), to = end.getTime();
  if (!Number.isFinite(from) || !Number.isFinite(to) || from >= to || to - from > 31 * DAY) invalid();
  let cursor = from;
  while (cursor < to) {
    const date = koreaDate(cursor);
    const midnight = Date.parse(date + 'T00:00:00Z') - KST;
    const chunkEnd = Math.min(to, midnight + DAY);
    const day = effectiveDay(snapshot, date);
    const covered = day.intervals.some(row => minute(row.start, false) <= (cursor - midnight) / 60000
      && minute(row.end, true) >= (chunkEnd - midnight) / 60000);
    if (!covered) return false;
    cursor = chunkEnd;
  }
  return true;
}
