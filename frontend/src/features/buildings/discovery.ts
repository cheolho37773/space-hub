import { authResponse, AuthError, type AuthTransport } from '../auth/session.ts';
import { parseSpace, responseObject, type Space } from './spaces.ts';

export type DiscoverySpace = Space & { buildingName: string; floorName: string };
export type DiscoveryPage = { items: DiscoverySpace[]; nextCursor: string | null; date: string; availabilityScope: 'OPERATING_POLICY_ONLY' };
export type DiscoveryFilters = { floorId: string; type: string; capacity: string; amenityIds: string[]; date: string; start: string; end: string };
export const todaySeoul = (now = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));
export function filtersFrom(params: URLSearchParams): DiscoveryFilters {
  return { floorId: params.get('floorId') ?? '', type: params.get('type') ?? '', capacity: params.get('capacity') ?? '',
    amenityIds: params.getAll('amenityIds'), date: params.get('date') ?? todaySeoul(), start: params.get('start') ?? '', end: params.get('end') ?? '' };
}
export function discoveryParams(fields: DiscoveryFilters): URLSearchParams {
  const params = new URLSearchParams();
  for (const key of ['floorId', 'type', 'capacity', 'date', 'start', 'end'] as const) if (fields[key]) params.set(key, fields[key]);
  for (const id of [...new Set(fields.amenityIds)].sort()) params.append('amenityIds', id);
  return params;
}
export function discoveryError(fields: DiscoveryFilters): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fields.date) || !Number.isFinite(Date.parse(fields.date))
    || new Date(fields.date).toISOString().slice(0, 10) !== fields.date) return '올바른 날짜를 선택해 주세요.';
  if (fields.capacity && (!/^[1-9]\d{0,3}$/.test(fields.capacity) || Number(fields.capacity) > 1000)) return '인원은 1~1000명으로 입력해 주세요.';
  if (Boolean(fields.start) !== Boolean(fields.end)) return '시작과 종료 시간을 함께 입력해 주세요.';
  if (fields.start && (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(fields.start)
    || !/^(?:(?:[01]\d|2[0-3]):[0-5]\d|24:00)$/.test(fields.end) || fields.start >= fields.end)) return '같은 날짜에서 시작보다 늦은 종료 시간을 입력해 주세요.';
  return null;
}
export function parseDiscovery(value: unknown, buildingId: string): DiscoveryPage {
  const body = responseObject(value);
  if (!Array.isArray(body.items) || body.items.length > 50 || body.availabilityScope !== 'OPERATING_POLICY_ONLY'
    || typeof body.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.date)
    || !(body.nextCursor === null || typeof body.nextCursor === 'string' && body.nextCursor.length <= 1024)) throw new Error('Invalid search response');
  const items = body.items.map(value => {
    const { buildingName, floorName, ...row } = responseObject(value);
    if (typeof buildingName !== 'string' || !buildingName || typeof floorName !== 'string' || !floorName || typeof row.floorId !== 'string') throw new Error('Invalid location');
    return { ...parseSpace(row, buildingId, row.floorId), buildingName, floorName };
  });
  if (new Set(items.map(row => row.id)).size !== items.length) throw new Error('Duplicate spaces');
  return { items, date: body.date, nextCursor: body.nextCursor as string | null, availabilityScope: 'OPERATING_POLICY_ONLY' };
}
export async function discoveryRequest(path: string, signal: AbortSignal, transport: AuthTransport = fetch): Promise<unknown> {
  const response = await authResponse((_ignored, settings) => transport(path, settings), '', { signal });
  if (response.status !== 200) throw new Error('Invalid status');
  return response.json();
}
export function discoveryMessage(error: unknown): string {
  if (error instanceof AuthError) {
    if (error.status === 401 || error.status === 403) return '이용 권한이나 로그인 상태가 변경되었습니다. 다시 확인해 주세요.';
    if (error.status === 404) return '선택한 건물이나 층을 이용할 수 없습니다. 목록을 새로고침해 주세요.';
    if (error.status === 429) return '요청이 많습니다. 잠시 후 검색 버튼을 눌러 주세요.';
    if (error.status === 400) return '검색 조건이나 다음 페이지가 유효하지 않습니다. 조건을 확인하고 처음부터 검색해 주세요.';
  }
  return '공간 정보를 불러오지 못했습니다. 연결을 확인하고 다시 시도해 주세요.';
}
