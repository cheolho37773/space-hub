import { AuthError, authResponse, type AuthTransport } from '../auth/session.ts';
import { dayStart, type TimetableRow, type TimeRange } from './timetable.ts';
import { guestsForRequest, type GuestParticipant } from './guest-participants.ts';

export type ReservationInput = { title: string; description?: string; startAt: string; endAt: string; publicSummary?: boolean; memberParticipantIds?: string[]; guestParticipants?: GuestParticipant[] };
export type ReservationResult = TimeRange & { reservationId: string; spaceId: string; status: 'CONFIRMED'; version: number; warnings: 'ORGANIZER_TIME_OVERLAP'[]; replayed: boolean };
export const addDays = (date: string, count: number) => new Date(Date.parse(date + 'T00:00:00Z') + count * 86400000).toISOString().slice(0, 10);
export const atMinute = (date: string, minute: number) => new Date(dayStart(date) + minute * 60000).toISOString();
export const minuteLabel = (minute: number) => `${String(Math.floor(minute % 1440 / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
export function freeSlots(row: TimetableRow, date: string, now = Date.now()): number[] {
  const today = new Date(now + 9 * 3600000).toISOString().slice(0, 10);
  if (dayStart(date) < dayStart(today) || dayStart(date) > dayStart(today) + 30 * 86400000) return [];
  return Array.from({ length: 48 }, (_, index) => index * 30).filter(minute => {
    const start = dayStart(date) + minute * 60000;
    return start >= now && row.unoccupiedIntervals.some(range => Date.parse(range.startAt) <= start && Date.parse(range.endAt) >= start + 1800000);
  });
}
// True when the ranges leave no gap between start and end.
export function covers(ranges: TimeRange[], start: number, end: number): boolean {
  let cursor = start;
  for (const range of [...ranges].sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt))) {
    if (Date.parse(range.startAt) > cursor) break;
    cursor = Math.max(cursor, Date.parse(range.endAt));
    if (cursor >= end) return true;
  }
  return false;
}
export function operatingCovers(rows: (TimetableRow | null)[], start: number, end: number) {
  return covers(rows.flatMap(row => row?.operatingIntervals ?? []), start, end);
}
export function reservationMessage(error: unknown): { field?: 'title' | 'description' | 'time' | 'participants'; message: string } {
  const code = error instanceof AuthError ? error.code : '';
  if (code === 'RESERVATION_CAPACITY_EXCEEDED') return { field: 'participants', message: '참석 인원이 공간 정원을 초과했습니다. 참석자를 제거해 주세요.' };
  if (code === 'RESERVATION_PARTICIPANTS_UNAVAILABLE') return { field: 'participants', message: '선택한 참석자 중 이용할 수 없는 회원이 있습니다. 명단을 확인하고 다시 선택해 주세요.' };
  if (code === 'RESERVATION_PARTICIPANTS_INVALID') return { field: 'participants', message: '참석자 명단을 다시 확인해 주세요.' };
  if (code === 'RESERVATION_TITLE_INVALID') return { field: 'title', message: '예약 제목을 1~100자로 입력해 주세요.' };
  if (code === 'RESERVATION_DESCRIPTION_INVALID') return { field: 'description', message: '설명은 1,000자 이내로 입력해 주세요.' };
  if (code === 'SPACE_TIME_CONFLICT') return { field: 'time', message: '선택한 시간에 예약이나 이용 제한이 있습니다. 최신 현황에서 다른 시간을 선택해 주세요.' };
  if (code === 'IDEMPOTENCY_MISMATCH') return { message: '이 요청 키의 내용이 다릅니다. 입력을 수정한 뒤 다시 요청해 주세요.' };
  if (code === 'IDEMPOTENCY_RESULT_REMOVED') return { message: '이전 예약 결과가 삭제되었습니다. 공간 목록을 다시 확인해 주세요.' };
  if (error instanceof AuthError && error.status === 400) return { field: 'time', message: '오늘부터 30일 이내, 운영 시간 안의 미래 시간을 30분 단위·최대 2시간으로 선택해 주세요.' };
  if (error instanceof AuthError && [401, 403, 404].includes(error.status)) return { message: '로그인 상태나 공간 이용 권한이 변경되었습니다. 다시 확인해 주세요.' };
  return { message: '예약 결과를 확인하지 못했습니다. 같은 입력으로 다시 누르면 같은 요청 키로 결과를 확인합니다. 입력을 바꾸면 새 예약이므로 중복 생성에 주의해 주세요.' };
}
function reservationBody(input: ReservationInput): string {
  const { memberParticipantIds, guestParticipants, ...fields } = input;
  const ids = [...new Set((memberParticipantIds ?? []).map(id => id.toLowerCase()))].sort();
  const guests = guestsForRequest(guestParticipants ?? []);
  return JSON.stringify({ ...fields, title: input.title.trim(), ...(ids.length ? { memberParticipantIds: ids } : {}), ...(guests.length ? { guestParticipants: guests } : {}) });
}

// Kept only in this dialog's memory; identical retries reuse the original key and body.
export class ReservationRequest {
  private previous: { fingerprint: string; key: string; body: string } | null = null;

  matches(spaceId: string, input: ReservationInput): boolean {
    const body = reservationBody(input);
    return this.previous?.fingerprint === JSON.stringify([spaceId, body]);
  }

  async send(spaceId: string, input: ReservationInput, csrfToken: string, transport: AuthTransport = fetch): Promise<ReservationResult> {
    const body = reservationBody(input);
    const fingerprint = JSON.stringify([spaceId, body]);
    if (this.previous?.fingerprint !== fingerprint) this.previous = { fingerprint, key: crypto.randomUUID(), body };
    const request = this.previous;
    const response = await authResponse((_ignored, init) => transport(`/api/spaces/${spaceId}/reservations`, init), '', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken, 'Idempotency-Key': request.key }, body: request.body,
    });
    if (![200, 201].includes(response.status)) throw new Error('Invalid reservation status');
    const value: unknown = await response.json();
    if (!value || typeof value !== 'object') throw new Error('Invalid reservation result');
    const row = value as Record<string, unknown>;
    const keys = ['reservationId', 'spaceId', 'startAt', 'endAt', 'status', 'version', 'warnings', 'replayed'];
    if (Object.keys(row).length !== keys.length || Object.keys(row).some(key => !keys.includes(key))
      || typeof row.reservationId !== 'string' || !/^[0-9a-f-]{36}$/i.test(row.reservationId) || row.spaceId !== spaceId
      || row.status !== 'CONFIRMED' || row.version !== 1 || typeof row.replayed !== 'boolean'
      || row.replayed !== (response.status === 200) || !Array.isArray(row.warnings)
      || row.warnings.some(code => code !== 'ORGANIZER_TIME_OVERLAP')
      || typeof row.startAt !== 'string' || Date.parse(row.startAt) !== Date.parse(input.startAt)
      || typeof row.endAt !== 'string' || Date.parse(row.endAt) !== Date.parse(input.endAt)) throw new Error('Invalid reservation result');
    return row as ReservationResult;
  }
}
