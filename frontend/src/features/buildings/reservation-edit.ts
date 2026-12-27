import { AuthError, authResponse, type AuthTransport } from '../auth/session.ts';
import { guestsForRequest, type GuestParticipant } from './guest-participants.ts';
import type { ReservationDetail } from './reservation-detail.ts';

export const cancelReasonLimit = 200;
export const cancelNotice = '취소하면 이 시간을 다른 사람이 예약할 수 있습니다.';
const control = /[\u0000-\u001f\u007f-\u009f]/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const sortedIds = (ids: string[]) => [...new Set(ids.map(id => id.toLowerCase()))].sort();
export type EditOriginal = { spaceId: string; startAt: string; endAt: string; title: string; description: string; publicSummary: boolean; memberIds: string[]; guests: GuestParticipant[] };
export type EditCurrent = Omit<EditOriginal, 'memberIds' | 'guests' | 'publicSummary'> & {
  // Consultation rooms are forced to false by the caller.
  publicSummary: boolean;
  memberParticipantIds: string[];
  guestParticipants: GuestParticipant[];
};
export type EditBody = {
  version: number;
  spaceId?: string;
  startAt?: string;
  endAt?: string;
  title?: string;
  description?: string;
  publicSummary?: boolean;
  memberParticipantIds?: string[];
  guestParticipants?: GuestParticipant[];
};
export type EditResult = { reservationId: string; spaceId: string; startAt: string; endAt: string; status: 'CONFIRMED'; version: number; warnings: 'ORGANIZER_TIME_OVERLAP'[] };
export type CancelResult = { reservationId: string; status: 'CANCELLED'; version: number; cancelledAt: string };
export type Outcome = {
  kind: 'field' | 'time' | 'version' | 'notEditable' | 'gone' | 'auth' | 'unknown';
  field?: 'title' | 'description' | 'time' | 'participants' | 'reason';
  message: string;
};

// The organizer row is excluded: the server always keeps the organizer and the roster must not count them twice.
export function originalOf(detail: Extract<ReservationDetail, { access: 'FULL' }>, selfId?: string): EditOriginal {
  return {
    spaceId: detail.space.id, startAt: detail.startAt, endAt: detail.endAt, title: detail.title ?? '', description: detail.description ?? '',
    publicSummary: detail.publicSummary ?? false,
    memberIds: detail.participants.flatMap(person => person.kind !== 'GUEST' && person.memberId && person.memberId.toLowerCase() !== selfId?.toLowerCase() ? [person.memberId] : []),
    guests: detail.participants.flatMap(person => person.kind === 'GUEST' ? [{ name: person.name, affiliation: person.affiliation }] : []),
  };
}

// Only changed fields travel; unchanged input yields null so the caller can skip the request.
export function buildPatch(original: EditOriginal, current: EditCurrent, version: number): EditBody | null {
  const body: EditBody = { version };
  if (current.spaceId !== original.spaceId) body.spaceId = current.spaceId;
  if (current.spaceId !== original.spaceId || current.publicSummary !== original.publicSummary) body.publicSummary = current.publicSummary;
  if (Date.parse(current.startAt) !== Date.parse(original.startAt)) body.startAt = current.startAt;
  if (Date.parse(current.endAt) !== Date.parse(original.endAt)) body.endAt = current.endAt;
  if (current.title.trim() !== original.title.trim()) body.title = current.title.trim();
  if (current.description.trim() !== original.description.trim()) body.description = current.description.trim();
  // Either roster changing replaces the whole list, so both keys are sent together.
  const members = sortedIds(current.memberParticipantIds);
  const guests = guestsForRequest(current.guestParticipants);
  if (JSON.stringify(members) !== JSON.stringify(sortedIds(original.memberIds)) || JSON.stringify(guests) !== JSON.stringify(guestsForRequest(original.guests))) {
    body.memberParticipantIds = members;
    body.guestParticipants = guests;
  }
  return Object.keys(body).length === 1 ? null : body;
}

export function normalizeReason(value: string): { reason: string | null } | { error: string } {
  const trimmed = value.trim();
  if ([...trimmed].length > cancelReasonLimit) return { error: `취소 사유는 ${cancelReasonLimit}자 이하로 입력해 주세요.` };
  if (control.test(trimmed)) return { error: '취소 사유에 줄바꿈·제어 문자는 쓸 수 없습니다.' };
  return { reason: trimmed || null };
}

export function statusNote(detail: ReservationDetail, now = Date.now()): string | null {
  if (detail.access !== 'FULL' || detail.editable) return null;
  if (detail.status === 'CANCELLED') return '취소된 예약입니다.';
  if (Date.parse(detail.endAt) <= now) return '종료된 예약입니다. 변경·취소할 수 없습니다.';
  if (Date.parse(detail.startAt) <= now) return '이미 시작된 예약은 변경·취소할 수 없습니다.';
  return null;
}

export function editOutcome(error: unknown, cancel = false): Outcome {
  const status = error instanceof AuthError ? error.status : 0;
  const code = error instanceof AuthError ? error.code : '';
  if (code === 'SPACE_TIME_CONFLICT') return { kind: 'time', field: 'time', message: '선택한 시간에 예약이나 이용 제한이 있습니다. 입력은 유지했으니 다른 시간을 선택해 주세요.' };
  if (code === 'RESERVATION_VERSION_CONFLICT') return { kind: 'version', message: '다른 곳에서 변경되었습니다. 새로 불러오기를 눌러 최신 내용을 확인해 주세요.' };
  if (code === 'RESERVATION_NOT_EDITABLE') return { kind: 'notEditable', message: '시작했거나 종료·취소된 예약은 변경할 수 없습니다. 상세를 갱신합니다.' };
  if (code === 'RESERVATION_CANCEL_REASON_INVALID') return { kind: 'field', field: 'reason', message: '취소 사유를 200자 이하의 한 줄 글로 입력해 주세요.' };
  if (code === 'RESERVATION_CAPACITY_EXCEEDED') return { kind: 'field', field: 'participants', message: '참석 인원이 공간 정원을 초과했습니다. 참석자를 제거해 주세요.' };
  if (code === 'RESERVATION_PARTICIPANTS_UNAVAILABLE') return { kind: 'field', field: 'participants', message: '선택한 참석자 중 이용할 수 없는 회원이 있습니다. 명단을 확인해 주세요.' };
  if (code === 'RESERVATION_PARTICIPANTS_INVALID') return { kind: 'field', field: 'participants', message: '참석자 명단을 다시 확인해 주세요.' };
  if (code === 'RESERVATION_TITLE_INVALID') return { kind: 'field', field: 'title', message: '예약 제목을 1~100자로 입력해 주세요.' };
  if (code === 'RESERVATION_DESCRIPTION_INVALID') return { kind: 'field', field: 'description', message: '설명은 1,000자 이내로 입력해 주세요.' };
  if (status === 404 && code && code !== 'RESERVATION_NOT_FOUND') return { kind: 'field', field: 'time', message: '선택한 공간을 사용할 수 없습니다. 다른 공간을 선택해 주세요.' };
  if (status === 404) return { kind: 'gone', message: '예약을 찾을 수 없거나 변경 권한이 없습니다. 상세를 갱신합니다.' };
  if (status === 400) return { kind: 'field', field: cancel ? 'reason' : 'time', message: cancel ? '취소 요청이 올바르지 않습니다. 입력을 확인해 주세요.' : '오늘부터 30일 이내, 운영 시간 안의 미래 시간을 30분 단위·최대 2시간으로 선택해 주세요.' };
  if ([401, 403].includes(status)) return { kind: 'auth', message: '로그인 상태나 이용 권한이 변경되었습니다. 다시 확인해 주세요.' };
  return { kind: 'unknown', message: '요청 결과를 확인하지 못했습니다. 상세를 새로 불러와 결과를 확인해 주세요.' };
}

async function send(path: string, method: string, body: unknown, csrfToken: string, transport: AuthTransport): Promise<Record<string, unknown>> {
  const response = await authResponse((_ignored, init) => transport(path, init), '', {
    method, headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }, body: JSON.stringify(body),
  });
  if (response.status !== 200) throw new Error('Invalid status');
  const value: unknown = await response.json();
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid result');
  return value as Record<string, unknown>;
}
const exact = (row: Record<string, unknown>, keys: string[]) => Object.keys(row).length === keys.length && Object.keys(row).every(key => keys.includes(key));

export async function patchReservation(id: string, body: EditBody, csrfToken: string, transport: AuthTransport = fetch): Promise<EditResult> {
  const row = await send(`/api/reservations/${encodeURIComponent(id)}`, 'PATCH', body, csrfToken, transport);
  if (!exact(row, ['reservationId', 'spaceId', 'startAt', 'endAt', 'status', 'version', 'warnings'])
    || row.reservationId !== id || typeof row.spaceId !== 'string' || !uuid.test(row.spaceId)
    || row.status !== 'CONFIRMED' || !Number.isSafeInteger(row.version) || Number(row.version) < 1
    || typeof row.startAt !== 'string' || !Number.isFinite(Date.parse(row.startAt))
    || typeof row.endAt !== 'string' || !Number.isFinite(Date.parse(row.endAt))
    || !Array.isArray(row.warnings) || row.warnings.some(code => code !== 'ORGANIZER_TIME_OVERLAP')) throw new Error('Invalid edit result');
  return row as EditResult;
}

export async function cancelReservation(id: string, version: number, reason: string | null, csrfToken: string, transport: AuthTransport = fetch): Promise<CancelResult> {
  const row = await send(`/api/reservations/${encodeURIComponent(id)}/cancel`, 'POST', { version, reason }, csrfToken, transport);
  if (!exact(row, ['reservationId', 'status', 'version', 'cancelledAt']) || row.reservationId !== id || row.status !== 'CANCELLED'
    || !Number.isSafeInteger(row.version) || Number(row.version) < 1
    || typeof row.cancelledAt !== 'string' || !Number.isFinite(Date.parse(row.cancelledAt))) throw new Error('Invalid cancel result');
  return row as CancelResult;
}
