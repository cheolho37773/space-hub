import { AuthError, type AuthTransport } from '../auth/session.ts';
import { todaySeoul } from '../buildings/discovery.ts';
import { parseBuilding, type ManagedBuilding } from '../buildings/buildings.ts';
import { parseFloorPage, type ManagedFloor } from '../buildings/floors.ts';
import { parseSpace, type ManagedSpace } from '../buildings/spaces.ts';
import {
  addDays, adminRequest, commonMessage, dayDiff, exact, isDate, isText, isTime, isUuid, isVersion, normalizeRequiredReason, record,
} from './common.ts';

export type AdminReservation = {
  id: string;
  version: number;
  startAt: string;
  endAt: string;
  status: 'CONFIRMED' | 'CANCELLED';
  visibility: 'PUBLIC' | 'PRIVATE';
  title: string | null;
  cancelledAt: string | null;
  cancelSource: 'SELF' | 'ADMIN' | 'BLOCK' | null;
  space: { id: string; name: string; type: 'MEETING_ROOM' | 'CONSULTATION_ROOM' };
  floor: { id: string; name: string };
  organizer: { name: string; suspended: boolean };
  editableByAdmin: boolean;
};
export type AdminReservationPage = { items: AdminReservation[]; nextCursor: string | null };
export type StatusFilter = 'confirmed' | 'cancelled' | 'all';
export type ReservationFilters = {
  buildingId: string; spaceId: string; from: string; to: string; status: StatusFilter; organizer: string; suspendedOnly: boolean;
};

export const pageSize = 30;
export const maxRangeDays = 92;
export const statusOptions: { value: StatusFilter; label: string }[] = [
  { value: 'confirmed', label: '확정' }, { value: 'cancelled', label: '취소' }, { value: 'all', label: '전체' },
];
export const privateLabel = '비공개 예약';
export const cancelNotice = '예약자와 참석 회원에게 사유가 표시됩니다.';
export const itemTitle = (item: Pick<AdminReservation, 'visibility' | 'title'>) => item.visibility === 'PRIVATE' ? privateLabel : item.title || '제목 없음';
export const sourceLabel = (source: AdminReservation['cancelSource']) => source === 'ADMIN' ? '운영자 취소'
  : source === 'BLOCK' ? '점검·공사로 취소' : source === 'SELF' ? '예약자 취소' : '취소됨';

export function defaultFilters(now = todaySeoul()): ReservationFilters {
  return { buildingId: '', spaceId: '', from: now, to: addDays(now, 30), status: 'confirmed', organizer: '', suspendedOnly: false };
}
export function filtersFromParams(params: URLSearchParams, now = todaySeoul()): ReservationFilters {
  const base = defaultFilters(now);
  const status = params.get('status') ?? '';
  return {
    buildingId: params.get('buildingId') ?? '', spaceId: params.get('spaceId') ?? '',
    from: params.get('from') ?? base.from, to: params.get('to') ?? base.to,
    status: (['confirmed', 'cancelled', 'all'].includes(status) ? status : 'confirmed') as StatusFilter,
    organizer: params.get('organizer') ?? '', suspendedOnly: params.get('organizerSuspended') === 'true',
  };
}
export function paramsFromFilters(filters: ReservationFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.buildingId) params.set('buildingId', filters.buildingId);
  if (filters.spaceId) params.set('spaceId', filters.spaceId);
  params.set('from', filters.from);
  params.set('to', filters.to);
  if (filters.status !== 'confirmed') params.set('status', filters.status);
  if (filters.organizer.trim()) params.set('organizer', filters.organizer.trim());
  if (filters.suspendedOnly) params.set('organizerSuspended', 'true');
  return params;
}
export function filtersError(filters: ReservationFilters): string | null {
  if (!isUuid(filters.buildingId)) return '건물을 선택해 주세요.';
  if (filters.spaceId && !isUuid(filters.spaceId)) return '공간 선택이 올바르지 않습니다.';
  if (!isDate(filters.from) || !isDate(filters.to)) return '올바른 기간을 입력해 주세요.';
  if (filters.to < filters.from) return '종료일은 시작일보다 빠를 수 없습니다.';
  if (dayDiff(filters.from, filters.to) + 1 > maxRangeDays) return `기간은 최대 ${maxRangeDays}일까지 조회할 수 있습니다.`;
  const organizer = filters.organizer.trim();
  if (organizer && [...organizer].length > 50) return '예약자 이름은 50자 이하로 입력해 주세요.';
  return null;
}
export function requestPath(filters: ReservationFilters, cursor: string | null): string {
  const params = new URLSearchParams({ buildingId: filters.buildingId, from: filters.from, to: filters.to, status: filters.status });
  if (filters.spaceId) params.set('spaceId', filters.spaceId);
  if (filters.organizer.trim()) params.set('organizer', filters.organizer.trim());
  if (filters.suspendedOnly) params.set('organizerSuspended', 'true');
  if (cursor) params.set('cursor', cursor);
  return `/api/admin/reservations?${params.toString()}`;
}
/** Link used by deactivation dialogs and the member suspension screen. */
export function reservationsLink(filters: Partial<ReservationFilters>): string {
  const params = paramsFromFilters({ ...defaultFilters(), ...filters });
  return `/admin/reservations?${params.toString()}`;
}

export function parseAdminReservation(value: unknown): AdminReservation {
  const row = record(value);
  if (!exact(row, ['id', 'version', 'startAt', 'endAt', 'status', 'visibility', 'title', 'cancelledAt', 'cancelSource', 'space', 'floor', 'organizer', 'editableByAdmin'])
    || !isUuid(row.id) || !isVersion(row.version) || !isTime(row.startAt) || !isTime(row.endAt) || Date.parse(row.startAt) >= Date.parse(row.endAt)
    || !['CONFIRMED', 'CANCELLED'].includes(String(row.status)) || !['PUBLIC', 'PRIVATE'].includes(String(row.visibility))
    || !(row.title === null || typeof row.title === 'string')
    || row.visibility === 'PRIVATE' && row.title !== null
    || !(row.cancelledAt === null || isTime(row.cancelledAt))
    || !(row.cancelSource === null || ['SELF', 'ADMIN', 'BLOCK'].includes(String(row.cancelSource)))
    || typeof row.editableByAdmin !== 'boolean') throw new Error('Invalid admin reservation');
  const space = record(row.space);
  const floor = record(row.floor);
  const organizer = record(row.organizer);
  if (!exact(space, ['id', 'name', 'type']) || !isUuid(space.id) || !isText(space.name) || !['MEETING_ROOM', 'CONSULTATION_ROOM'].includes(String(space.type))
    || !exact(floor, ['id', 'name']) || !isUuid(floor.id) || !isText(floor.name)
    || !exact(organizer, ['name', 'suspended']) || !isText(organizer.name) || typeof organizer.suspended !== 'boolean') {
    throw new Error('Invalid admin reservation location');
  }
  return row as AdminReservation;
}
export function parseAdminReservationPage(value: unknown): AdminReservationPage {
  const body = record(value);
  if (!exact(body, ['items', 'nextCursor']) || !Array.isArray(body.items) || body.items.length > pageSize
    || !(body.nextCursor === null || isText(body.nextCursor))) throw new Error('Invalid admin reservations');
  return { items: body.items.map(parseAdminReservation), nextCursor: body.nextCursor as string | null };
}
export function appendUnique(current: AdminReservation[], next: AdminReservation[]): AdminReservation[] {
  const seen = new Set(current.map(item => item.id));
  return [...current, ...next.filter(item => !seen.has(item.id) && seen.add(item.id))];
}
export async function loadAdminReservations(filters: ReservationFilters, cursor: string | null, signal: AbortSignal,
  transport: AuthTransport = fetch): Promise<AdminReservationPage> {
  return parseAdminReservationPage(await adminRequest(requestPath(filters, cursor), { signal }, transport));
}

export function listMessage(error: unknown): string {
  const common = commonMessage(error);
  if (common) return common;
  if (error instanceof AuthError && error.status === 400) return '조회 조건이 올바르지 않습니다. 건물·기간(최대 92일)을 확인해 주세요.';
  if (error instanceof AuthError && error.status === 404) return '선택한 건물이나 공간을 찾을 수 없습니다. 조건을 다시 선택해 주세요.';
  return '예약 목록을 불러오지 못했습니다. 다시 시도해 주세요.';
}

export type CancelOutcome = { kind: 'reason' | 'stale' | 'gone' | 'mfa' | 'auth' | 'unknown'; message: string; keepReason?: boolean };
/** After a version conflict the refreshed list may still hold a cancellable copy of the same reservation. */
export function reopenCandidate(items: AdminReservation[], id: string): AdminReservation | null {
  return items.find(item => item.id === id && item.status === 'CONFIRMED' && item.editableByAdmin) ?? null;
}
export const reopenMissingNotice = '최신 목록 첫 페이지에서 예약을 찾지 못했습니다. 더 보기로 찾아 다시 열면 입력한 사유가 복원됩니다.';
export const reopenGoneNotice = '예약이 이미 변경되어 취소할 수 없는 상태입니다. 최신 목록을 확인해 주세요.';
export type SavedReason = { id: string; reason: string } | null;
/** Reason kept after a version conflict: restored only for the same reservation id, otherwise empty. */
export const savedReasonFor = (saved: SavedReason, id: string) => saved && saved.id === id ? saved.reason : '';
/** Decides what to show after the refreshed first page: reopen, report it gone, or say it is just not on the first page. */
export function reopenResult(items: AdminReservation[], id: string): { kind: 'reopen'; item: AdminReservation } | { kind: 'gone' } | { kind: 'missing' } {
  const found = items.find(item => item.id === id);
  if (!found) return { kind: 'missing' };
  const open = reopenCandidate(items, id);
  return open ? { kind: 'reopen', item: open } : { kind: 'gone' };
}
export function cancelOutcome(error: unknown): CancelOutcome {
  const code = error instanceof AuthError ? error.code : '';
  const status = error instanceof AuthError ? error.status : 0;
  if (code === 'RESERVATION_VERSION_CONFLICT') return { kind: 'stale', message: '다른 곳에서 예약이 변경되었습니다. 새로 불러온 뒤 다시 확인해 주세요. 입력한 사유는 유지됩니다.', keepReason: true };
  if (code === 'RESERVATION_NOT_EDITABLE') return { kind: 'stale', message: '이미 종료되었거나 취소된 예약입니다. 목록을 새로 불러옵니다.' };
  if (code === 'RESERVATION_NOT_FOUND' || status === 404) return { kind: 'gone', message: '예약을 찾을 수 없습니다. 목록을 새로 불러와 주세요.' };
  if (['MFA_FRESH_REQUIRED', 'MFA_REQUIRED', 'MFA_RECOVERY_RESTRICTED'].includes(code)) return { kind: 'mfa', message: commonMessage(error)! };
  if (status === 400) return { kind: 'reason', message: '사유를 1~200자의 한 줄 글로 입력해 주세요.' };
  const common = commonMessage(error);
  if (common) return { kind: 'auth', message: common };
  return { kind: 'unknown', message: '취소 결과를 확인하지 못했습니다. 목록을 새로 불러와 결과를 확인해 주세요.' };
}
export const normalizeCancelReason = normalizeRequiredReason;
export async function cancelAdminReservation(id: string, version: number, reason: string, csrfToken: string,
  transport: AuthTransport = fetch): Promise<void> {
  const body = record(await adminRequest(`/api/admin/reservations/${encodeURIComponent(id)}/cancel`,
    { method: 'POST', body: { version, reason }, csrfToken }, transport));
  if (body.status !== undefined && body.status !== 'CANCELLED') throw new Error('Invalid cancel result');
}

export type FutureCount = { count: number; href: string };
export function futureReservationNote(count: unknown, filters: Partial<ReservationFilters>): FutureCount | null {
  if (!Number.isSafeInteger(count) || Number(count) < 0) return null;
  return { count: Number(count), href: reservationsLink(filters) };
}

export type UpcomingScope = { buildingId: string; floorId?: string; spaceId?: string };
export function upcomingCountPath(scope: UpcomingScope): string {
  const params = new URLSearchParams({ buildingId: scope.buildingId });
  if (scope.floorId) params.set('floorId', scope.floorId);
  if (scope.spaceId) params.set('spaceId', scope.spaceId);
  return `/api/admin/reservations/upcoming-count?${params}`;
}
export function parseUpcomingCount(value: unknown): number {
  const body = record(value);
  if (!exact(body, ['upcomingConfirmed']) || !Number.isSafeInteger(body.upcomingConfirmed) || Number(body.upcomingConfirmed) < 0) throw new Error('Invalid upcoming count');
  return body.upcomingConfirmed as number;
}
export async function loadUpcomingCount(scope: UpcomingScope, signal: AbortSignal, transport: AuthTransport = fetch): Promise<number> {
  return parseUpcomingCount(await adminRequest(upcomingCountPath(scope), { signal }, transport));
}

// Shared lookup data for both admin screens. Uses operator APIs so inactive buildings stay reachable.
export type AdminBuilding = ManagedBuilding;
export type AdminSpaceOption = { id: string; name: string; floorId: string; floorName: string };
export const inactiveSuffix = ' (비활성)';
export const buildingLabel = (building: Pick<ManagedBuilding, 'name' | 'status'>) => building.status === 'INACTIVE' ? `${building.name}${inactiveSuffix}` : building.name;
const maxPages = 100;

async function allPages<T>(path: (cursor: string | null) => string, signal: AbortSignal, transport: AuthTransport,
  parse: (body: unknown) => { items: T[]; nextCursor: string | null }): Promise<T[]> {
  const rows: T[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < maxPages; page += 1) {
    const result = parse(await adminRequest(path(cursor), { signal }, transport));
    rows.push(...result.items);
    cursor = result.nextCursor;
    if (!cursor) return rows;
  }
  throw new Error('Too many pages');
}
const pageQuery = (cursor: string | null, extra: Record<string, string> = {}) => {
  const query = new URLSearchParams({ limit: '50', ...extra });
  if (cursor) query.set('cursor', cursor);
  return query.toString();
};
export async function loadAllBuildings(signal: AbortSignal, transport: AuthTransport = fetch): Promise<ManagedBuilding[]> {
  return allPages(cursor => `/api/admin/buildings?${pageQuery(cursor, { status: 'ALL' })}`, signal, transport, body => {
    const result = record(body);
    if (!Array.isArray(result.items) || !(result.nextCursor === null || typeof result.nextCursor === 'string')) throw new Error('Invalid building list');
    return { items: result.items.map(item => parseBuilding(item, true) as ManagedBuilding), nextCursor: result.nextCursor as string | null };
  });
}
export async function loadAllFloors(buildingId: string, signal: AbortSignal, transport: AuthTransport = fetch): Promise<ManagedFloor[]> {
  return allPages(cursor => `/api/admin/buildings/${buildingId}/floors?${pageQuery(cursor)}`, signal, transport,
    body => parseFloorPage(body, buildingId, true) as { items: ManagedFloor[]; nextCursor: string | null });
}
/** Spaces of every floor through the operator API. activeOnly keeps active floors and active spaces only. */
export async function loadAllSpaces(buildingId: string, signal: AbortSignal, activeOnly: boolean,
  transport: AuthTransport = fetch): Promise<{ floors: { id: string; name: string }[]; spaces: AdminSpaceOption[] }> {
  const all = await loadAllFloors(buildingId, signal, transport);
  const floors = activeOnly ? all.filter(floor => floor.status === 'ACTIVE') : all;
  const spaces: AdminSpaceOption[] = [];
  for (const floor of floors) {
    const rows = await allPages(cursor => `/api/admin/buildings/${buildingId}/floors/${floor.id}/spaces?${pageQuery(cursor, { status: activeOnly ? 'ACTIVE' : 'ALL' })}`,
      signal, transport, body => {
        const result = record(body);
        if (!Array.isArray(result.items) || !(result.nextCursor === null || typeof result.nextCursor === 'string')) throw new Error('Invalid space page');
        return { items: result.items.map(item => parseSpace(item, buildingId, floor.id, true) as ManagedSpace), nextCursor: result.nextCursor as string | null };
      });
    for (const space of rows) {
      if (!activeOnly || space.status === 'ACTIVE') {
        spaces.push({ id: space.id, name: space.status === 'INACTIVE' ? `${space.name}${inactiveSuffix}` : space.name, floorId: floor.id, floorName: floor.name });
      }
    }
  }
  return { floors: floors.map(floor => ({ id: floor.id, name: floor.name })), spaces };
}
