import { AuthError, type AuthTransport } from '../auth/session.ts';
import { addDays, dayDiff, adminRequest, commonMessage, dateInSeoul, exact, isDate, isText, isTime, isUuid, isVersion, normalizeRequiredReason, record } from './common.ts';
import { parseAdminReservation, type AdminReservation } from './reservations.ts';

export const blockMaxDays = 30;
export const maxSpaces = 200;
export const maxConflicts = 500;
export type BlockSpace = { id: string; name: string; floorId: string; floorName: string };
export type BlockFloor = { id: string; name: string; spaces: BlockSpace[] };
export type BlockInput = { startDate: string; startTime: string; endDate: string; endTime: string; reason: string; spaceIds: string[] };
export type BlockPreview = { conflicts: AdminReservation[]; blockedAlready: { spaceId: string; startAt: string; endAt: string }[] };
export type BlockCreated = { groupId: string; blocks: { id: string; spaceId: string; version: number }[]; cancelledReservationIds: string[] };
export type BlockItem = {
  id: string; groupId: string; version: number; space: { id: string; name: string }; floor: { id: string; name: string };
  startAt: string; endAt: string; status: 'ACTIVE' | 'RELEASED'; reason: string; createdAt: string;
  createdBy: { name: string }; releasedAt: string | null; releasedBy: { name: string } | null;
};
export type BlockListFilters = { buildingId: string; status: 'active' | 'released' | 'all'; from: string; to: string };

export function groupByFloor(floors: { id: string; name: string }[], spaces: BlockSpace[]): BlockFloor[] {
  const known = new Set(floors.map(floor => floor.id));
  const result = floors.map(floor => ({ id: floor.id, name: floor.name, spaces: spaces.filter(space => space.floorId === floor.id) }));
  const rest = spaces.filter(space => !known.has(space.floorId));
  if (rest.length) result.push({ id: 'other', name: '기타', spaces: rest });
  return result.filter(floor => floor.spaces.length > 0);
}
export function toggleSpace(selected: string[], id: string): string[] {
  return selected.includes(id) ? selected.filter(value => value !== id) : [...selected, id];
}
export function toggleGroup(selected: string[], ids: string[]): string[] {
  const all = ids.every(id => selected.includes(id));
  return all ? selected.filter(id => !ids.includes(id)) : [...new Set([...selected, ...ids])];
}

export const halfHour = (time: string) => /^(?:[01]\d|2[0-3]):(?:00|30)$/.test(time);
/** KST has no DST, so a fixed +09:00 offset is exact. 24:00 is expressed as next day 00:00. */
export function toIso(date: string, time: string): string | null {
  if (!isDate(date)) return null;
  if (time === '24:00') return `${addDays(date, 1)}T00:00:00+09:00`;
  return halfHour(time) ? `${date}T${time}:00+09:00` : null;
}
export function nowBoundary(now = Date.now()): number {
  const slot = 30 * 60_000;
  return Math.floor(now / slot) * slot;
}
export function inputError(input: BlockInput, now = Date.now()): string | null {
  if (input.spaceIds.length === 0) return '차단할 공간을 하나 이상 선택해 주세요.';
  if (input.spaceIds.length > maxSpaces) return `공간은 최대 ${maxSpaces}개까지 선택할 수 있습니다.`;
  const startAt = toIso(input.startDate, input.startTime);
  const endAt = toIso(input.endDate, input.endTime);
  if (!startAt || !endAt) return '날짜와 시간(30분 단위)을 입력해 주세요.';
  if (Date.parse(startAt) < now) return '시작은 현재 시각 이후여야 합니다.';
  if (Date.parse(endAt) <= Date.parse(startAt)) return '종료는 시작보다 늦어야 합니다.';
  if (Date.parse(endAt) - Date.parse(startAt) > blockMaxDays * 86_400_000) return `차단 기간은 최대 ${blockMaxDays}일입니다.`;
  return null;
}
export const reasonError = (reason: string) => {
  const result = normalizeRequiredReason(reason);
  return 'error' in result ? result.error : null;
};
export const previewKey = (buildingId: string, input: BlockInput) => JSON.stringify([
  buildingId, [...input.spaceIds].sort(), input.startDate, input.startTime, input.endDate, input.endTime,
]);
export function previewBody(buildingId: string, input: BlockInput) {
  return { buildingId, spaceIds: [...input.spaceIds].sort(), startAt: toIso(input.startDate, input.startTime)!, endAt: toIso(input.endDate, input.endTime)! };
}
export function createBody(buildingId: string, input: BlockInput, preview: BlockPreview) {
  return {
    ...previewBody(buildingId, input), reason: input.reason.trim(),
    cancelReservationIds: preview.conflicts.map(item => item.id).sort(),
  };
}
/** Create is allowed only for the exact preview, no existing block, and (when conflicts exist) the explicit checkbox. */
export function canCreate(args: {
  input: BlockInput; now?: number; preview: BlockPreview | null; previewFor: string; currentKey: string; confirmed: boolean; busy: boolean;
}): boolean {
  const { input, preview, previewFor, currentKey, confirmed, busy, now } = args;
  if (busy || !preview || previewFor !== currentKey || inputError(input, now) || reasonError(input.reason)) return false;
  if (preview.blockedAlready.length > 0) return false;
  return preview.conflicts.length === 0 || confirmed;
}

export function parsePreview(value: unknown): BlockPreview {
  const body = record(value);
  if (!exact(body, ['conflicts', 'blockedAlready']) || !Array.isArray(body.conflicts) || body.conflicts.length > maxConflicts
    || !Array.isArray(body.blockedAlready)) throw new Error('Invalid block preview');
  const conflicts = body.conflicts.map(parseAdminReservation);
  const blockedAlready = body.blockedAlready.map(item => {
    const row = record(item);
    if (!exact(row, ['spaceId', 'startAt', 'endAt']) || !isUuid(row.spaceId) || !isTime(row.startAt) || !isTime(row.endAt)) throw new Error('Invalid blocked range');
    return row as BlockPreview['blockedAlready'][number];
  });
  return { conflicts, blockedAlready };
}
export function parseCreated(value: unknown): BlockCreated {
  const body = record(value);
  if (!exact(body, ['groupId', 'blocks', 'cancelledReservationIds']) || !isUuid(body.groupId) || !Array.isArray(body.blocks)
    || !Array.isArray(body.cancelledReservationIds) || !body.cancelledReservationIds.every(isUuid)
    || !body.blocks.every(item => { const row = record(item); return exact(row, ['id', 'spaceId', 'version']) && isUuid(row.id) && isUuid(row.spaceId) && isVersion(row.version); })) {
    throw new Error('Invalid block result');
  }
  return body as BlockCreated;
}
export function parseBlockItem(value: unknown): BlockItem {
  const row = record(value);
  if (!exact(row, ['id', 'groupId', 'version', 'space', 'floor', 'startAt', 'endAt', 'status', 'reason', 'createdAt', 'createdBy', 'releasedAt', 'releasedBy'])
    || !isUuid(row.id) || !isUuid(row.groupId) || !isVersion(row.version) || !isTime(row.startAt) || !isTime(row.endAt)
    || !['ACTIVE', 'RELEASED'].includes(String(row.status)) || typeof row.reason !== 'string' || !isTime(row.createdAt)
    || !(row.releasedAt === null || isTime(row.releasedAt))) throw new Error('Invalid block');
  const space = record(row.space);
  const floor = record(row.floor);
  const createdBy = record(row.createdBy);
  if (!exact(space, ['id', 'name']) || !isUuid(space.id) || !isText(space.name) || !exact(floor, ['id', 'name']) || !isUuid(floor.id) || !isText(floor.name)
    || !exact(createdBy, ['name']) || !isText(createdBy.name)) throw new Error('Invalid block location');
  if (row.releasedBy !== null) {
    const releasedBy = record(row.releasedBy);
    if (!exact(releasedBy, ['name']) || !isText(releasedBy.name)) throw new Error('Invalid block releaser');
  }
  return row as BlockItem;
}
export function parseBlockPage(value: unknown): { items: BlockItem[]; nextCursor: string | null } {
  const body = record(value);
  if (!exact(body, ['items', 'nextCursor']) || !Array.isArray(body.items) || !(body.nextCursor === null || isText(body.nextCursor))) throw new Error('Invalid blocks');
  return { items: body.items.map(parseBlockItem), nextCursor: body.nextCursor as string | null };
}
export function defaultListFilters(buildingId = '', now = Date.now()): BlockListFilters {
  const today = dateInSeoul(now);
  return { buildingId, status: 'active', from: today, to: addDays(today, 91) };
}
export function listRangeError(filters: Pick<BlockListFilters, 'from' | 'to'>): string | null {
  if (filters.to < filters.from) return '종료일은 시작일보다 빠를 수 없습니다.';
  if (dayDiff(filters.from, filters.to) + 1 > 92) return '기간은 최대 92일까지 조회할 수 있습니다.';
  return null;
}
export function blockListPath(filters: BlockListFilters, cursor: string | null): string {
  const params = new URLSearchParams({ buildingId: filters.buildingId, status: filters.status, from: filters.from, to: filters.to });
  if (cursor) params.set('cursor', cursor);
  return `/api/admin/space-blocks?${params}`;
}

export async function requestPreview(buildingId: string, input: BlockInput, csrfToken: string, signal: AbortSignal, transport: AuthTransport = fetch) {
  return parsePreview(await adminRequest('/api/admin/space-blocks/preview', { method: 'POST', body: previewBody(buildingId, input), csrfToken, signal }, transport));
}
export async function createBlock(buildingId: string, input: BlockInput, preview: BlockPreview, csrfToken: string, transport: AuthTransport = fetch) {
  return parseCreated(await adminRequest('/api/admin/space-blocks',
    { method: 'POST', body: createBody(buildingId, input, preview), csrfToken, statuses: [200, 201] }, transport));
}
export async function loadBlocks(filters: BlockListFilters, cursor: string | null, signal: AbortSignal, transport: AuthTransport = fetch) {
  return parseBlockPage(await adminRequest(blockListPath(filters, cursor), { signal }, transport));
}
export const groupMembersPath = (buildingId: string, groupId: string, cursor: string | null) => {
  const params = new URLSearchParams({ buildingId, groupId });
  if (cursor) params.set('cursor', cursor);
  return `/api/admin/space-blocks?${params}`;
};
/** All members of one block group (no period filter), following every page. */
export async function loadGroupMembers(buildingId: string, groupId: string, signal: AbortSignal, transport: AuthTransport = fetch): Promise<BlockItem[]> {
  const rows: BlockItem[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 20; page += 1) {
    const result = parseBlockPage(await adminRequest(groupMembersPath(buildingId, groupId, cursor), { signal }, transport));
    rows.push(...result.items.filter(item => item.groupId === groupId));
    cursor = result.nextCursor;
    if (!cursor) return rows;
  }
  throw new Error('Too many group members');
}
export async function releaseBlock(id: string, version: number, csrfToken: string, transport: AuthTransport = fetch): Promise<void> {
  record(await adminRequest(`/api/admin/space-blocks/${encodeURIComponent(id)}/release`, { method: 'POST', body: { version }, csrfToken }, transport));
}

export type ReleaseResult = { id: string; spaceName: string; ok: boolean; message: string };
export type GroupRelease = { results: ReleaseResult[]; skipped: number; stopped: boolean };
/** Releases a group one block at a time. A version/state conflict is recorded and the loop goes on; auth or server failures stop it. */
export async function releaseGroup(blocks: BlockItem[], release: (block: BlockItem) => Promise<void>): Promise<GroupRelease> {
  const targets = blocks.filter(block => block.status === 'ACTIVE');
  const results: ReleaseResult[] = [];
  let stopped = false;
  for (const block of targets) {
    try {
      await release(block);
      results.push({ id: block.id, spaceName: block.space.name, ok: true, message: '해제했습니다.' });
    } catch (error) {
      results.push({ id: block.id, spaceName: block.space.name, ok: false, message: releaseMessage(error) });
      const continuable = error instanceof AuthError && error.status === 409;
      if (!continuable) { stopped = true; break; }
    }
  }
  return { results, skipped: targets.length - results.length, stopped };
}

export type BlockOutcome = { kind: 'reload' | 'overlap' | 'time' | 'tooMany' | 'mfa' | 'field' | 'auth' | 'unknown'; message: string };
export function blockOutcome(error: unknown): BlockOutcome {
  const code = error instanceof AuthError ? error.code : '';
  const status = error instanceof AuthError ? error.status : 0;
  if (code === 'BLOCK_CONFLICTS_CHANGED') return { kind: 'reload', message: '그 사이 겹치는 예약이 바뀌었습니다. 아무것도 변경되지 않았습니다. 미리보기를 다시 불러왔으니 목록을 확인하고 다시 체크해 주세요.' };
  if (code === 'BLOCK_OVERLAP') return { kind: 'overlap', message: '이미 같은 시간에 활성 차단이 있는 공간이 있습니다. 시간이나 공간을 바꿔 주세요. 입력은 유지됩니다.' };
  if (code === 'SPACE_TIME_CONFLICT') return { kind: 'time', message: '동시에 들어온 예약·차단과 겹쳤습니다. 아무것도 변경되지 않았습니다. 미리보기를 다시 해 주세요.' };
  if (code === 'BLOCK_TOO_MANY_CONFLICTS') return { kind: 'tooMany', message: `겹치는 예약이 ${maxConflicts}건을 넘습니다. 기간이나 공간을 줄여 주세요.` };
  if (['MFA_FRESH_REQUIRED', 'MFA_REQUIRED', 'MFA_RECOVERY_RESTRICTED'].includes(code)) return { kind: 'mfa', message: commonMessage(error)! };
  if (status === 404) return { kind: 'field', message: '선택한 건물이나 공간을 사용할 수 없습니다. 공간 목록을 새로 불러와 주세요.' };
  if (status === 400) return { kind: 'field', message: '입력을 확인해 주세요. 시작은 현재 이후, 30분 단위, 최대 30일, 사유 1~200자입니다.' };
  const common = commonMessage(error);
  if (common) return { kind: 'auth', message: common };
  return { kind: 'unknown', message: '결과를 확인하지 못했습니다. 차단 목록을 새로 불러와 결과를 확인한 뒤 직접 다시 시도해 주세요.' };
}
export function releaseMessage(error: unknown): string {
  const code = error instanceof AuthError ? error.code : '';
  if (code === 'BLOCK_NOT_RELEASABLE') return '이미 종료된 차단은 해제할 수 없습니다. 이력으로만 남습니다.';
  if (code === 'BLOCK_VERSION_CONFLICT') return '다른 곳에서 이미 변경된 차단입니다. 차단 목록을 다시 조회한 뒤 확인해 주세요.';
  if (error instanceof AuthError && error.status === 409) return '다른 곳에서 변경되었습니다. 목록을 새로 불러와 주세요.';
  if (error instanceof AuthError && error.status === 404) return '차단을 찾을 수 없습니다.';
  return commonMessage(error) ?? '해제 결과를 확인하지 못했습니다. 목록을 새로 불러와 확인해 주세요.';
}
export function listBlockMessage(error: unknown): string {
  const common = commonMessage(error);
  if (common) return common;
  if (error instanceof AuthError && error.status === 400) return '조회 조건이 올바르지 않습니다. 기간을 확인해 주세요.';
  return '차단 목록을 불러오지 못했습니다. 다시 시도해 주세요.';
}
export function groupBlocks(items: BlockItem[]): { groupId: string; blocks: BlockItem[] }[] {
  const map = new Map<string, BlockItem[]>();
  for (const item of items) map.set(item.groupId, [...(map.get(item.groupId) ?? []), item]);
  return [...map].map(([groupId, blocks]) => ({ groupId, blocks }));
}
