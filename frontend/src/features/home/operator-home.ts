import { minuteOf } from '../booking/booking.ts';
import { todaySeoul, type DiscoverySpace } from '../buildings/discovery.ts';
import type { BusyRange, TimetableRow, TimeRange } from '../buildings/timetable.ts';

export type Entry = { space: DiscoverySpace; range: BusyRange };
export type Usage = { space: DiscoverySpace; booked: number; open: number };
export type Today = { blocks: Entry[]; coming: Entry[]; usage: Usage[] };

const minutes = (ranges: TimeRange[], date: string) => ranges.reduce((sum, range) => sum + minuteOf(range.endAt, date) - minuteOf(range.startAt, date), 0);

// Only times and spaces: titles and names stay on the pages that are allowed to show them.
export function operatorToday(rows: TimetableRow[], now: number): Today {
  const date = todaySeoul(now);
  const entries = rows.flatMap(row => row.busyIntervals.map(range => ({ space: row.space, range })))
    .sort((a, b) => Date.parse(a.range.startAt) - Date.parse(b.range.startAt));

  return {
    blocks: entries.filter(item => item.range.kind === 'BLOCKED' && Date.parse(item.range.endAt) > now),
    coming: entries.filter(item => item.range.kind === 'RESERVED' && Date.parse(item.range.startAt) > now),
    usage: rows.map(row => ({
      space: row.space,
      booked: minutes(row.busyIntervals.filter(range => range.kind === 'RESERVED'), date),
      open: minutes(row.operatingIntervals, date)
    })).filter(item => item.booked > 0).sort((a, b) => b.booked - a.booked)
  };
}

export function hoursLabel(total: number): string {
  const hours = Math.floor(total / 60), rest = total % 60;
  return [hours ? `${hours}시간` : '', rest ? `${rest}분` : ''].filter(Boolean).join(' ') || '0분';
}

export function waitingLabel(count: number, more: boolean): string {
  return `가입 신청 ${count}건${more ? ' 이상' : ''}이 기다립니다`;
}
