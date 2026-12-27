import { AuthError, authResponse } from '../auth/session.ts';
import type { AuthTransport, SessionController } from '../auth/session.ts';
import { isFresh } from '../membership/review.ts';
import { buildingReasonError, canReadBuildings, parseBuilding } from './buildings.ts';
import type { Building, ManagedBuilding } from './buildings.ts';
import { parseFloor, parseFloorPage } from './floors.ts';
import type { Floor, FloorPage } from './floors.ts';

export const spaceTypes = { MEETING_ROOM: '회의실', CONSULTATION_ROOM: '상담실' } as const;
export const amenityNames = {
  MONITOR: '모니터', PROJECTOR: '프로젝터', WHITEBOARD: '화이트보드', VIDEO_CONFERENCE: '화상회의',
} as const;
export type Amenity = { id: string; code: keyof typeof amenityNames; name: string };
export type Space = {
  id: string;
  buildingId: string;
  floorId: string;
  name: string;
  type: keyof typeof spaceTypes;
  capacity: number;
  guide: string | null;
  amenities: Amenity[];
};
export type ManagedSpace = Space & {
  futureReservationCount?: number;
  status: 'ACTIVE' | 'INACTIVE';
  version: number;
  createdAt: string;
  updatedAt: string;
};
export type SpaceFields = {
  name: string;
  type: keyof typeof spaceTypes;
  capacity: string;
  guide: string;
  amenityIds: string[];
};
export type SpaceStatus = 'ALL' | 'ACTIVE' | 'INACTIVE';
export type SpaceView = {
  building: Building | ManagedBuilding | null;
  floors: FloorPage | null;
  floor: Floor | null;
  items: Space[] | null;
  nextCursor: string | null;
  selected: Space | null;
  amenities: Amenity[] | null;
  status: SpaceStatus;
  busy: boolean;
  blocked: boolean;
  parentChanged: boolean;
  message: string;
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function responseObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Invalid response');
  }
  return value as Record<string, unknown>;
}

function exact(value: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(value).length === keys.length && Object.keys(value).every((key) => keys.includes(key));
}

function amenity(value: unknown, full = false): Amenity {
  const row = responseObject(value);
  if (!exact(row, ['id', 'code', 'name', ...(full ? ['sortOrder'] : [])])
    || typeof row.id !== 'string' || !uuid.test(row.id)
    || typeof row.code !== 'string' || !Object.hasOwn(amenityNames, row.code)
    || row.name !== amenityNames[row.code as keyof typeof amenityNames]
    || (full && (!Number.isSafeInteger(row.sortOrder) || Number(row.sortOrder) < 0))) {
    throw new Error('Invalid amenity');
  }
  return { id: row.id, code: row.code as keyof typeof amenityNames, name: row.name as string };
}

export function parseAmenities(value: unknown): Amenity[] {
  const body = responseObject(value);
  if (!Array.isArray(body.items) || body.items.length !== 4) {
    throw new Error('Invalid amenities');
  }
  const items = body.items.map((item) => amenity(item, true));
  if (new Set(items.map((item) => item.id)).size !== 4 || new Set(items.map((item) => item.code)).size !== 4) {
    throw new Error('Duplicate amenities');
  }
  return items;
}

export function spaceFieldsError(fields: SpaceFields): string | null {
  if (!fields.name.trim() || [...fields.name.trim().replace(/\s+/gu, ' ')].length > 100
    || /[\u0000-\u001f\u007f-\u009f]/u.test(fields.name)) {
    return '공간 이름은 제어문자 없이 1~100자로 입력해 주세요.';
  }
  if (!Object.hasOwn(spaceTypes, fields.type) || !fields.capacity.trim()
    || !Number.isInteger(Number(fields.capacity)) || Number(fields.capacity) < 1 || Number(fields.capacity) > 1000) {
    return '공간 유형과 1~1000명 정원을 확인해 주세요.';
  }
  if ([...fields.guide.trim()].length > 1000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(fields.guide)) {
    return '이용 안내는 줄바꿈·탭을 허용한 1000자 이내로 입력해 주세요.';
  }
  if (fields.amenityIds.length > 4 || new Set(fields.amenityIds).size !== fields.amenityIds.length
    || fields.amenityIds.some((id) => !uuid.test(id))) {
    return '제공된 설비 중에서 중복 없이 선택해 주세요.';
  }
  return null;
}

export function parseSpace(value: unknown, buildingId: string, floorId: string, admin = false): Space | ManagedSpace {
  const row = responseObject(value);
  if (!exact(row, ['id', 'buildingId', 'floorId', 'name', 'type', 'capacity', 'guide', 'amenities',
    ...(admin ? ['status', 'version', 'createdAt', 'updatedAt'] : []),
    ...('futureReservationCount' in row && admin ? ['futureReservationCount'] : [])])
    || typeof row.id !== 'string' || !uuid.test(row.id)
    || row.buildingId !== buildingId || row.floorId !== floorId
    || typeof row.name !== 'string' || typeof row.type !== 'string' || !Object.hasOwn(spaceTypes, row.type)
    || typeof row.capacity !== 'number' || !(row.guide === null || typeof row.guide === 'string')
    || !Array.isArray(row.amenities) || row.amenities.length > 4) {
    throw new Error('Invalid space');
  }
  const amenities = row.amenities.map((value) => amenity(value));
  const base: Space = {
    id: row.id, buildingId, floorId, name: row.name, type: row.type as Space['type'],
    capacity: row.capacity, guide: row.guide, amenities,
  };
  if (spaceFieldsError({ ...base, capacity: String(base.capacity), guide: base.guide ?? '', amenityIds: amenities.map((item) => item.id) })
    || new Set(amenities.map((item) => item.code)).size !== amenities.length) {
    throw new Error('Invalid space fields');
  }
  if (!admin) {
    return base;
  }
  if (!['ACTIVE', 'INACTIVE'].includes(String(row.status)) || !Number.isSafeInteger(row.version) || Number(row.version) < 1
    || typeof row.createdAt !== 'string' || !Number.isFinite(Date.parse(row.createdAt))
    || typeof row.updatedAt !== 'string' || !Number.isFinite(Date.parse(row.updatedAt))) {
    throw new Error('Invalid managed space');
  }
  return { ...base, status: row.status as ManagedSpace['status'], version: row.version as number,
    createdAt: row.createdAt, updatedAt: row.updatedAt,
    ...(Number.isSafeInteger(row.futureReservationCount) ? { futureReservationCount: row.futureReservationCount as number } : {}) };
}

export function spaceMessage(error: unknown): string {
  if (error instanceof AuthError) {
    const messages: Record<string, string> = {
      SPACE_NOT_FOUND: '공간을 찾을 수 없습니다. 목록을 새로 확인해 주세요.',
      SPACE_NAME_CONFLICT: '이 층에 같은 이름의 회의실 또는 상담실이 있습니다.',
      SPACE_VERSION_CONFLICT: '다른 작업에서 공간이 변경되었습니다. 목록을 새로 확인하고 다시 결정해 주세요.',
      SPACE_STATE_CONFLICT: '공간 상태가 바뀌었습니다. 목록을 새로 확인해 주세요.',
      FLOOR_STATE_CONFLICT: '층이 운영 중이 아닙니다. 공통 새로고침으로 현재 상태를 확인해 주세요.',
      BUILDING_STATE_CONFLICT: '건물 상태가 바뀌었습니다. 건물 목록에서 다시 선택해 주세요.',
      FLOOR_NOT_FOUND: '층을 찾을 수 없습니다. 층 목록을 새로 확인해 주세요.',
      BUILDING_NOT_FOUND: '건물을 찾을 수 없습니다. 건물 목록을 새로 확인해 주세요.',
      MFA_FRESH_REQUIRED: '계정 보안에서 현재 정책에 맞는 추가 인증을 완료해 주세요.',
      VALIDATION_FAILED: '공간 입력과 조회 조건을 확인해 주세요.',
    };
    return messages[error.code] ?? '현재 계정에서 공간 요청을 처리할 수 없습니다. 로그인·인증 상태를 확인해 주세요.';
  }
  return '결과를 확인하지 못했습니다. 자동으로 다시 제출하지 않습니다. 목록을 새로 확인해 주세요.';
}

export class SpacesController {
  private session: SessionController;
  private building: Building | ManagedBuilding;
  private floor: Floor | null;
  private requestedFloorId: string | null;
  private onParent?: (building: Building | ManagedBuilding) => void;
  private onParentMissing?: () => void;
  private admin: boolean;
  private transport: AuthTransport;
  private listeners = new Set<() => void>();
  private request: AbortController | null = null;
  private generation = 0;
  private selecting = false;
  private unsubscribe: () => void;
  private view: SpaceView;

  constructor(
    session: SessionController,
    building: Building | ManagedBuilding,
    floor: Floor | null,
    admin = false,
    transport: AuthTransport = fetch,
    onParent?: (building: Building | ManagedBuilding) => void,
    onParentMissing?: () => void
  ) {
    this.session = session;
    this.building = building;
    this.floor = floor;
    this.requestedFloorId = floor?.id ?? null;
    this.onParent = onParent;
    this.onParentMissing = onParentMissing;
    this.admin = admin;
    this.transport = transport;
    this.view = this.empty();
    this.unsubscribe = session.subscribe(() => this.clear());
  }

  private empty(): SpaceView {
    return { building: this.building, floor: this.floor, floors: null, items: null, nextCursor: null, selected: null, amenities: null, status: this.admin ? 'ALL' : 'ACTIVE',
      busy: false, blocked: false, parentChanged: false, message: '' };
  }

  getSnapshot = () => this.view;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  private update(value: SpaceView) {
    this.view = value;
    this.listeners.forEach((listener) => listener());
  }

  clear() {
    this.selecting = false;
    ++this.generation;
    this.request?.abort();
    this.floor = null;
    this.requestedFloorId = null;
    this.update({ ...this.empty(), building: null });
  }

  dispose() {
    this.clear();
    this.unsubscribe();
  }

  private allowed(write = false): boolean {
    const auth = this.session.getSnapshot();
    return auth.ready && !auth.busy && !auth.logoutUncertain && canReadBuildings(auth.auth, this.admin)
      && (!this.floor || this.floor.buildingId === this.building.id)
      && (!write || (this.admin && !!this.floor && 'status' in this.floor && this.floor.status === 'ACTIVE'
        && 'status' in this.building && this.building.status === 'ACTIVE' && isFresh(auth.auth)));
  }

  private begin() {
    this.selecting = false;
    this.request?.abort();
    this.request = new AbortController();
    return { signal: this.request.signal, generation: ++this.generation };
  }

  private prefix(): string {
    if (!this.floor) {
      throw new Error('Floor selection required');
    }
    return `/api/${this.admin ? 'admin/' : ''}buildings/${this.building.id}/floors/${this.floor.id}/spaces`;
  }

  private async send(path: string, signal: AbortSignal, method = 'GET', body?: unknown, status = 200) {
    const transport = this.transport;
    const response = await authResponse((_path, init) => transport(path, init), '', {
      signal, method,
      ...(body === undefined ? {} : {
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': this.session.getSnapshot().auth!.csrfToken },
        body: JSON.stringify(body),
      }),
    });
    if (response.status !== status) {
      throw new Error('Invalid space response status');
    }
    return response.json() as Promise<unknown>;
  }

  private async fail(error: unknown, generation: number, write = false, message = '') {
    if (generation !== this.generation) {
      return;
    }
    this.update({ ...this.view, busy: false, blocked: this.view.blocked || write,
      parentChanged: this.view.parentChanged || (error instanceof AuthError && ['BUILDING_STATE_CONFLICT', 'FLOOR_STATE_CONFLICT'].includes(error.code)),
      message: `${message ? `${message} ` : ''}${spaceMessage(error)}` });
    if (error instanceof AuthError && (error.status === 401
      || ['CSRF_INVALID', 'FORBIDDEN', 'MFA_REQUIRED', 'MFA_RECOVERY_RESTRICTED', 'PASSWORD_CHANGE_REQUIRED'].includes(error.code))) {
      await this.session.refresh(true);
    }
  }

  async refresh(floorId: string | null = this.requestedFloorId, status: SpaceStatus = this.view.status): Promise<void> {
    if (!this.allowed() || this.view.busy || (floorId !== null && !uuid.test(floorId))) {
      return;
    }
    this.requestedFloorId = floorId;
    const run = this.begin();
    const parentPath = `/api/${this.admin ? 'admin/' : ''}buildings/${this.building.id}`;
    const scope = this.admin ? status : 'ACTIVE';
    this.update({ ...this.view, items: null, nextCursor: null, selected: null,
      floor: null, floors: null, busy: true, blocked: true, status: scope, message: '' });
    try {
      const [parent, floors, selected, amenities] = await Promise.allSettled([
        this.send(parentPath, run.signal),
        this.send(`${parentPath}/floors?limit=20`, run.signal),
        floorId ? this.send(`${parentPath}/floors/${floorId}`, run.signal) : Promise.resolve(null),
        this.admin && !this.view.amenities ? this.send('/api/amenities', run.signal) : Promise.resolve(null),
      ]);
      if (run.generation !== this.generation) {
        return;
      }
      if (parent.status === 'rejected') {
        if (parent.reason instanceof AuthError && parent.reason.status === 404) {
          this.clear();
          this.onParentMissing?.();
          return;
        }
        throw parent.reason;
      }
      if (floors.status === 'rejected') {
        throw floors.reason;
      }
      if (amenities.status === 'rejected') {
        throw amenities.reason;
      }
      const missing = selected.status === 'rejected' && selected.reason instanceof AuthError && selected.reason.status === 404;
      if (selected.status === 'rejected' && !missing) {
        throw selected.reason;
      }
      const building = parseBuilding(responseObject(parent.value).building, this.admin);
      if (building.id !== this.building.id) {
        throw new Error('Invalid refreshed parent');
      }
      const floorPage = parseFloorPage(floors.value, building.id, this.admin);
      const floor = selected.status === 'fulfilled' && selected.value !== null
        ? parseFloor(responseObject(selected.value).floor, building.id, this.admin) : null;
      if (floor && floor.id !== floorId) {
        throw new Error('Invalid refreshed floor');
      }
      let items: Space[] | null = null;
      let nextCursor: string | null = null;
      if (floor) {
        const params = new URLSearchParams({ limit: '20' });
        if (this.admin) params.set('status', scope);
        const result = responseObject(await this.send(`${parentPath}/floors/${floor.id}/spaces?${params}`, run.signal));
        if (!Array.isArray(result.items) || !(result.nextCursor === null || (typeof result.nextCursor === 'string' && result.nextCursor.length > 0 && result.nextCursor.length <= 4096))) {
          throw new Error('Invalid refreshed space page');
        }
        items = result.items.map((item) => parseSpace(item, building.id, floor.id, this.admin));
        nextCursor = result.nextCursor as string | null;
      }
      const options = amenities.value === null ? this.view.amenities : parseAmenities(amenities.value);
      if (run.generation === this.generation) {
        this.building = building;
        this.floor = floor;
        this.requestedFloorId = floor?.id ?? null;
        this.update({ ...this.view, building, floor, floors: floorPage, items, nextCursor, amenities: options,
          busy: false, blocked: false, parentChanged: false,
          message: missing ? '선택한 층이 없거나 공개되지 않습니다. 선택과 공간 목록을 비웠습니다.' : '' });
        this.onParent?.(building);
      }
    } catch (error) {
      if (run.generation === this.generation) {
        this.floor = null;
        await this.fail(error, run.generation, false, '일부 정보를 확인하지 못했습니다. 전체 새로고침이 완료되지 않았습니다.');
      }
    }
  }

  async moreFloors(): Promise<void> {
    const cursor = this.view.floors?.nextCursor;
    if (!cursor || !this.allowed() || this.view.busy) {
      return;
    }
    const run = this.begin();
    this.update({ ...this.view, busy: true, message: '' });
    try {
      const params = new URLSearchParams({ limit: '20', cursor });
      const path = `/api/${this.admin ? 'admin/' : ''}buildings/${this.building.id}/floors?${params}`;
      const page = parseFloorPage(await this.send(path, run.signal), this.building.id, this.admin);
      if (run.generation === this.generation) {
        const items = [...new Map([...(this.view.floors?.items ?? []), ...page.items].map((item) => [item.id, item] as const)).values()];
        this.update({ ...this.view, floors: { ...page, items }, busy: false });
      }
    } catch (error) {
      await this.fail(error, run.generation);
    }
  }

  async load(status: SpaceStatus = this.view.status, more = false): Promise<void> {
    if (!this.floor || !this.allowed() || this.view.busy) {
      return;
    }
    await this.read(this.admin ? status : 'ACTIVE', more);
  }

  private async read(status: SpaceStatus, more = false, message = '') {
    const floor = this.floor;
    if (!floor) {
      return;
    }
    const cursor = more ? this.view.nextCursor : null;
    if (more && (!cursor || status !== this.view.status)) {
      return;
    }
    const previous = more ? this.view.items ?? [] : [];
    const run = this.begin();
    this.update({ ...this.view, items: more ? this.view.items : null, nextCursor: null, selected: null, status, busy: true, message });
    try {
      const params = new URLSearchParams({ limit: '20' });
      if (this.admin) params.set('status', status);
      if (cursor) params.set('cursor', cursor);
      const [value, amenities] = await Promise.all([
        this.send(`${this.prefix()}?${params}`, run.signal),
        this.admin && !this.view.amenities ? this.send('/api/amenities', run.signal) : Promise.resolve(null),
      ]);
      const body = responseObject(value);
      if (!Array.isArray(body.items) || !(body.nextCursor === null
        || (typeof body.nextCursor === 'string' && body.nextCursor.length > 0 && body.nextCursor.length <= 4096))) {
        throw new Error('Invalid space page');
      }
      const items = body.items.map((item) => parseSpace(item, this.building.id, floor.id, this.admin));
      const options = amenities === null ? this.view.amenities : parseAmenities(amenities);
      if (run.generation === this.generation) {
        this.update({ ...this.view, items: [...new Map([...previous, ...items].map((item) => [item.id, item] as const)).values()],
          nextCursor: body.nextCursor as string | null, amenities: options, busy: false, blocked: false, message });
      }
    } catch (error) {
      await this.fail(error, run.generation, false, message);
    }
  }

  acceptPhotoSpace(space: Space) {
    if (space.id !== this.view.selected?.id || space.buildingId !== this.building.id || space.floorId !== this.floor?.id) return;
    this.update({ ...this.view, selected: space,
      items: this.view.items?.map((item) => item.id === space.id ? space : item) ?? null });
  }

  async select(id: string): Promise<void> {
    if (!this.floor || !this.allowed() || this.view.busy || !uuid.test(id)) {
      return;
    }
    const floor = this.floor;
    const run = this.begin();
    this.selecting = true;
    this.update({ ...this.view, selected: null, busy: true, message: '' });
    try {
      const body = responseObject(await this.send(`${this.prefix()}/${id}`, run.signal));
      const space = parseSpace(body.space, this.building.id, floor.id, this.admin);
      if (space.id !== id) {
        throw new Error('Invalid selected space');
      }
      if (run.generation === this.generation) {
        this.update({
          ...this.view,
          items: this.view.items?.map((item) => item.id === space.id ? space : item) ?? null,
          selected: space,
          busy: false,
        });
      }
    } catch (error) {
      await this.fail(error, run.generation);
    } finally {
      if (run.generation === this.generation) {
        this.selecting = false;
      }
    }
  }

  deselect() {
    if (!this.allowed() || (this.view.busy && !this.selecting)) {
      return;
    }
    ++this.generation;
    this.request?.abort();
    this.selecting = false;
    this.update({ ...this.view, selected: null, busy: false });
  }

  async save(fields: SpaceFields, selected?: ManagedSpace): Promise<boolean> {
    if (!this.floor || !this.allowed(true) || this.view.busy || this.view.blocked || this.view.parentChanged || !this.view.amenities
      || spaceFieldsError(fields) || fields.amenityIds.some((id) => !this.view.amenities!.some((item) => item.id === id))
      || (selected && (selected.id !== this.view.selected?.id || selected.floorId !== this.floor.id
        || selected.buildingId !== this.building.id))) {
      return false;
    }
    return this.write(selected ? `/${selected.id}` : '', {
      name: fields.name.trim(), type: fields.type, capacity: Number(fields.capacity), guide: fields.guide.trim() || null,
      amenityIds: fields.amenityIds, ...(selected ? { expectedVersion: selected.version } : {}),
    }, selected ? 'PATCH' : 'POST', selected ? 200 : 201, selected ? '공간 정보를 저장했습니다.' : '공간을 등록했습니다.');
  }

  async transition(reason: string): Promise<boolean> {
    const selected = this.view.selected as ManagedSpace | null;
    if (!selected || !this.allowed(true) || this.view.busy || this.view.blocked || this.view.parentChanged || buildingReasonError(reason)) {
      return false;
    }
    const inactive = selected.status === 'ACTIVE';
    return this.write(`/${selected.id}/${inactive ? 'deactivate' : 'reactivate'}`, {
      expectedVersion: selected.version, reason: reason.trim(),
    }, 'POST', 200, inactive ? '공간 운영을 중지했습니다.' : '공간을 재활성화했습니다.');
  }

  private async write(path: string, body: unknown, method: string, status: number, message: string): Promise<boolean> {
    const floor = this.floor;
    if (!floor) {
      return false;
    }
    const run = this.begin();
    const selectedId = this.view.selected?.id;
    this.update({ ...this.view, busy: true, message: '' });
    try {
      const result = responseObject(await this.send(`${this.prefix()}${path}`, run.signal, method, body, status));
      const space = parseSpace(result.space, this.building.id, floor.id, true) as ManagedSpace;
      if ((path && space.id !== selectedId) || (!path && (space.version !== 1 || space.status !== 'ACTIVE'))
        || (path.endsWith('/deactivate') && space.status !== 'INACTIVE')
        || (path.endsWith('/reactivate') && space.status !== 'ACTIVE')) {
        throw new Error('Invalid space write');
      }
      if (run.generation !== this.generation) {
        return false;
      }
      const refresh = this.read(this.view.status, false, message);
      const generation = this.generation;
      await refresh;
      return generation === this.generation;
    } catch (error) {
      await this.fail(error, run.generation, true);
      return false;
    }
  }
}
