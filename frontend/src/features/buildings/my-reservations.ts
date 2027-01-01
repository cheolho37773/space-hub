import { AuthError, type AuthTransport } from '../auth/session.ts';
import { discoveryRequest } from './discovery.ts';
import { responseObject } from './spaces.ts';

export type MyScope = 'upcoming' | 'past' | 'cancelled';
export type MyRole = 'all' | 'organizer' | 'participant';
export type MyItem = {
  id: string;
  title: string | null;
  startAt: string;
  endAt: string;
  status: 'CONFIRMED' | 'CANCELLED';
  role: 'ORGANIZER' | 'PARTICIPANT';
  editable: boolean;
  space: { id: string; name: string; type: 'MEETING_ROOM' | 'CONSULTATION_ROOM' };
  floor: { id: string; name: string };
  building: { id: string; name: string };
};
export type MyPage = { items: MyItem[]; nextCursor: string | null };

export const scopeTabs: { value: MyScope; label: string }[] = [
  { value: 'upcoming', label: '예정' }, { value: 'past', label: '지난' }, { value: 'cancelled', label: '취소' },
];
export const roleFilters: { value: MyRole; label: string }[] = [
  { value: 'all', label: '전체' }, { value: 'organizer', label: '내가 만든' }, { value: 'participant', label: '참석' },
];
export const emptyMessages: Record<MyScope, string> = {
  upcoming: '예정된 예약이 없습니다.', past: '지난 예약이 없습니다.', cancelled: '취소된 예약이 없습니다.',
};
export const roleLabel = (role: MyItem['role']) => (role === 'ORGANIZER' ? '내가 만든' : '참석');

const scopes = scopeTabs.map(tab => tab.value as string);
const roles = roleFilters.map(filter => filter.value as string);
export function filtersFromParams(params: URLSearchParams): { scope: MyScope; role: MyRole } {
  const scope = params.get('scope') ?? '';
  const role = params.get('role') ?? '';
  return {
    scope: (scopes.includes(scope) ? scope : 'upcoming') as MyScope,
    role: (roles.includes(role) ? role : 'all') as MyRole,
  };
}
export function tabParams(scope: MyScope, role: MyRole): URLSearchParams {
  const params = new URLSearchParams();
  if (scope !== 'upcoming') params.set('scope', scope);
  if (role !== 'all') params.set('role', role);
  return params;
}
export function requestPath(scope: MyScope, role: MyRole, cursor: string | null): string {
  const params = new URLSearchParams({ scope, role });
  if (cursor) params.set('cursor', cursor);
  return `/api/me/reservations?${params.toString()}`;
}

const uuid = (value: unknown): value is string => typeof value === 'string'
  && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const exact = (row: Record<string, unknown>, keys: string[]) => Object.keys(row).length === keys.length
  && Object.keys(row).every(key => keys.includes(key));
const absoluteTime = (value: unknown): value is string => typeof value === 'string'
  && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
const text = (value: unknown) => typeof value === 'string' && Boolean(value.trim());

function parseItem(value: unknown): MyItem {
  const row = responseObject(value);
  if (!exact(row, ['id', 'title', 'startAt', 'endAt', 'status', 'role', 'editable', 'space', 'floor', 'building'])
    || !uuid(row.id) || !(row.title === null || typeof row.title === 'string')
    || !absoluteTime(row.startAt) || !absoluteTime(row.endAt) || Date.parse(row.startAt) >= Date.parse(row.endAt)
    || !['CONFIRMED', 'CANCELLED'].includes(String(row.status))
    || !['ORGANIZER', 'PARTICIPANT'].includes(String(row.role))
    || typeof row.editable !== 'boolean') throw new Error('Invalid my reservation');
  const space = responseObject(row.space);
  const floor = responseObject(row.floor);
  const building = responseObject(row.building);
  if (!exact(space, ['id', 'name', 'type']) || !uuid(space.id) || !text(space.name)
    || !['MEETING_ROOM', 'CONSULTATION_ROOM'].includes(String(space.type))
    || !exact(floor, ['id', 'name']) || !uuid(floor.id) || !text(floor.name)
    || !exact(building, ['id', 'name']) || !uuid(building.id) || !text(building.name)) throw new Error('Invalid my reservation location');
  return row as MyItem;
}
export function parseMyPage(value: unknown): MyPage {
  const body = responseObject(value);
  if (!exact(body, ['items', 'nextCursor']) || !Array.isArray(body.items) || body.items.length > 20
    || !(body.nextCursor === null || text(body.nextCursor))) throw new Error('Invalid my reservations');
  return { items: body.items.map(parseItem), nextCursor: body.nextCursor as string | null };
}
export function appendItems(current: MyItem[], next: MyItem[]): MyItem[] {
  const seen = new Set(current.map(item => item.id));
  return [...current, ...next.filter(item => !seen.has(item.id) && seen.add(item.id))];
}

export const myDateTime = (value: string) => new Date(value).toLocaleString('ko-KR', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
});
const clock = (value: string) => new Date(value).toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false });
const day = (value: string) => new Date(value).toLocaleDateString('ko-KR', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short',
});
export function myTimeRange(item: Pick<MyItem, 'startAt' | 'endAt'>): string {
  const sameDay = day(item.startAt) === day(item.endAt);
  return sameDay ? `${day(item.startAt)} ${clock(item.startAt)}~${clock(item.endAt)}`
    : `${myDateTime(item.startAt)} ~ ${myDateTime(item.endAt)}`;
}
// "오늘 · 1월 4일 월요일". The year shows only when it is not this year.
export function dayHeading(value: string, now = Date.now()): string {
  const date = new Date(value), seoul = (time: Date | number) => new Date(time).toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });
  const near = { [seoul(now)]: '오늘 · ', [seoul(now + 86_400_000)]: '내일 · ' }[seoul(date)] ?? '';
  return near + date.toLocaleDateString('ko-KR', {
    timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', weekday: 'long', ...(seoul(date).slice(0, 4) === seoul(now).slice(0, 4) ? {} : { year: 'numeric' })
  });
}
export const clockRange = (item: Pick<MyItem, 'startAt' | 'endAt'>) => `${clock(item.startAt)}~${day(item.startAt) === day(item.endAt) ? '' : '다음날 '}${clock(item.endAt)}`;
export function groupByDay(items: MyItem[], now = Date.now()): { day: string; items: MyItem[] }[] {
  const groups: { day: string; items: MyItem[] }[] = [];
  for (const item of items) {
    const name = dayHeading(item.startAt, now);
    if (groups.at(-1)?.day === name) groups.at(-1)!.items.push(item);
    else groups.push({ day: name, items: [item] });
  }
  return groups;
}
// "2시간 40분 뒤". Days are counted only from tomorrow on.
export function untilStart(startAt: string, now = Date.now()): string {
  const minutes = Math.ceil((Date.parse(startAt) - now) / 60_000);
  if (minutes < 60) return `${Math.max(1, minutes)}분 뒤`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}시간${minutes % 60 ? ` ${minutes % 60}분` : ''} 뒤`;
  return dayHeading(startAt, now);
}
export function itemStatus(item: Pick<MyItem, 'status' | 'startAt' | 'endAt'>, now = Date.now()): '취소됨' | '진행 중' | null {
  if (item.status === 'CANCELLED') return '취소됨';
  return Date.parse(item.startAt) <= now && now < Date.parse(item.endAt) ? '진행 중' : null;
}
export function myMessage(error: unknown) {
  if (error instanceof AuthError) {
    if ([401, 403].includes(error.status)) return '로그인 상태나 이용 권한이 변경되었습니다. 다시 확인해 주세요.';
    if (error.status === 400) return '조회 조건이 올바르지 않습니다. 탭을 다시 선택해 주세요.';
  }
  return '내 예약을 불러오지 못했습니다. 다시 시도해 주세요.';
}
export async function loadMyPage(scope: MyScope, role: MyRole, cursor: string | null, signal: AbortSignal,
  transport: AuthTransport = fetch): Promise<MyPage> {
  return parseMyPage(await discoveryRequest(requestPath(scope, role, cursor), signal, transport));
}
