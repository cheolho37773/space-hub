import { freeSlots, minuteLabel, operatingCovers } from './reservation.ts';
import { dayStart, type TimetableRow } from './timetable.ts';

export type SlotHint = { date: string; time: string; available: boolean; status: string };
export function timetableSlotHint(row: TimetableRow, date: string, minute: number, now = Date.now()): SlotHint {
  if (!Number.isInteger(minute) || minute < 0 || minute > 1410 || minute % 30) throw new RangeError('Invalid timetable slot');
  const start = dayStart(date) + minute * 60000, end = start + 1800000;
  const today = new Date(now + 9 * 3600000).toISOString().slice(0, 10);
  const overlap = (range: { startAt: string; endAt: string }) => Date.parse(range.startAt) < end && Date.parse(range.endAt) > start;
  let status: string;
  if (start < now) status = '예약 불가 · 지난 시간';
  else if (dayStart(date) > dayStart(today) + 30 * 86400000) status = '예약 불가 · 예약 가능 기간 초과';
  else if (row.busyIntervals.some(range => range.kind === 'BLOCKED' && overlap(range))) status = '예약 불가 · 이용 제한과 겹침';
  else if (row.busyIntervals.some(overlap)) status = '예약 불가 · 예약과 겹침';
  else if (!operatingCovers([row], start, end)) status = '예약 불가 · 운영 시간 외·휴무';
  else status = freeSlots(row, date, now).includes(minute) ? '예약 가능 · 조회 기준' : '예약 불가 · 조회 기준';
  return { date, time: `${minuteLabel(minute)}~${minute === 1410 ? '24:00' : minuteLabel(minute + 30)}`, available: status.startsWith('예약 가능 ·'), status };
}

export function slotHintPosition(x: number, y: number, width: number, height: number, viewportWidth: number, viewportHeight: number) {
  const left = Math.max(8, Math.min(x + 12, viewportWidth - width - 8));
  const top = Math.max(8, Math.min(y + 12 + height > viewportHeight - 8 ? y - height - 12 : y + 12, viewportHeight - height - 8));
  return { left, top };
}
