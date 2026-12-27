import { AuthError, type AuthTransport } from '../auth/session.ts';
import { discoveryRequest } from './discovery.ts';
import { responseObject } from './spaces.ts';

type Common = {
  id: string;
  version: number;
  status: 'CONFIRMED' | 'CANCELLED';
  startAt: string;
  endAt: string;
  title: string | null;
  space: {
    id: string;
    name: string;
    type: 'MEETING_ROOM' | 'CONSULTATION_ROOM';
    buildingId: string;
    buildingName: string;
    floorId: string;
    floorName: string;
  };
  organizer: { name: string };
};
export type DetailParticipant = { name: string; kind?: 'MEMBER'; memberId?: string } | { kind: 'GUEST'; name: string; affiliation: string | null };
export type ReservationDetail =
  | (Common & { access: 'FULL'; description: string | null; participants: DetailParticipant[]; editable: boolean; cancelledAt: string | null; cancelReason?: string | null; cancelSource?: 'SELF' | 'ADMIN' | 'BLOCK' | null; publicSummary?: boolean })
  | (Common & { access: 'SUMMARY' });
const uuid = (value: unknown): value is string => typeof value === 'string'
  && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const exact = (row: Record<string, unknown>, keys: string[]) => Object.keys(row).length === keys.length
  && Object.keys(row).every(key => keys.includes(key));
const absoluteTime = (value: unknown): value is string => typeof value === 'string'
  && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
  && Number.isFinite(Date.parse(value));
const name = (value: unknown) => typeof value === 'string' && Boolean(value.trim());
function person(value: unknown): { name: string } {
  const row = responseObject(value);
  if (!exact(row, ['name']) || !name(row.name)) throw new Error('Invalid display name');
  return { name: row.name as string };
}
function participant(value: unknown) {
  const row = responseObject(value);
  if (row.kind === 'GUEST') {
    if (!exact(row, ['kind', 'name', 'affiliation']) || !name(row.name)
      || !(row.affiliation === null || typeof row.affiliation === 'string')) throw new Error('Invalid guest participant');
    return;
  }
  if (row.kind === 'MEMBER') {
    if (!exact(row, ['kind', 'name', ...('memberId' in row ? ['memberId'] : [])]) || !name(row.name)
      || 'memberId' in row && !uuid(row.memberId)) throw new Error('Invalid display name');
    return;
  }
  person(value);
}
export function parseReservationDetail(value: unknown, reservationId: string): ReservationDetail {
  const row = responseObject(value);
  const full = row.access === 'FULL';
  const keys = ['id', 'version', 'status', 'startAt', 'endAt', 'title', 'space', 'organizer', 'access'];
  if (!['FULL', 'SUMMARY'].includes(String(row.access))
    || !exact(row, [...keys, ...(full ? ['description', 'participants', 'editable', 'cancelledAt', ...('cancelReason' in row ? ['cancelReason'] : []), ...('cancelSource' in row ? ['cancelSource'] : []), ...('publicSummary' in row ? ['publicSummary'] : [])] : [])])
    || !uuid(row.id) || row.id !== reservationId || !Number.isSafeInteger(row.version) || Number(row.version) < 1
    || !['CONFIRMED', 'CANCELLED'].includes(String(row.status))
    || !absoluteTime(row.startAt) || !absoluteTime(row.endAt)
    || Date.parse(row.startAt) >= Date.parse(row.endAt)
    || !(row.title === null || typeof row.title === 'string')
    || full && (!(row.description === null || typeof row.description === 'string') || !Array.isArray(row.participants)
      || typeof row.editable !== 'boolean' || !(row.cancelledAt === null || absoluteTime(row.cancelledAt))
      || 'publicSummary' in row && typeof row.publicSummary !== 'boolean'
      || 'cancelSource' in row && !(row.cancelSource === null || ['SELF', 'ADMIN', 'BLOCK'].includes(String(row.cancelSource)))
      || 'cancelReason' in row && !(row.cancelReason === null || typeof row.cancelReason === 'string'))) {
    throw new Error('Invalid reservation detail');
  }
  const space = responseObject(row.space);
  if (!exact(space, ['id', 'name', 'type', 'buildingId', 'buildingName', 'floorId', 'floorName'])
    || ![space.id, space.buildingId, space.floorId].every(uuid)
    || ![space.name, space.buildingName, space.floorName].every(name)
    || !['MEETING_ROOM', 'CONSULTATION_ROOM'].includes(String(space.type))
    || !full && space.type !== 'MEETING_ROOM') throw new Error('Invalid detail space');
  person(row.organizer);
  if (full) (row.participants as unknown[]).forEach(participant);
  return row as ReservationDetail;
}
export function detailMessage(error: unknown) {
  if (error instanceof AuthError) {
    if (error.status === 404) return '예약을 찾을 수 없거나 열람 권한이 없습니다.';
    if (error.status === 400) return '올바른 예약 주소가 아닙니다.';
    if ([401, 403].includes(error.status)) return '로그인 상태나 이용 권한이 변경되었습니다. 다시 확인해 주세요.';
  }
  return '예약 상세를 불러오지 못했습니다. 다시 시도해 주세요.';
}
export const detailDateTime = (value: string) => new Date(value).toLocaleString('ko-KR', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hour12: false,
});
// A superseded response is discarded even when the transport ignores AbortSignal.
export class ReservationDetailRequest {
  private request: AbortController | null = null;

  cancel() {
    this.request?.abort();
    this.request = null;
  }

  async load(id: string, transport: AuthTransport = fetch): Promise<ReservationDetail | null> {
    this.cancel();
    const request = new AbortController();
    this.request = request;
    try {
      const value = await discoveryRequest(`/api/reservations/${encodeURIComponent(id)}`, request.signal, transport);
      if (request.signal.aborted) return null;
      return parseReservationDetail(value, id);
    } catch (error) {
      if (request.signal.aborted) return null;
      throw error;
    }
  }
}
