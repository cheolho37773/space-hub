import { AuthError, authResponse } from '../auth/session.ts';
import type { AuthTransport, SessionController } from '../auth/session.ts';
import { isFresh } from '../membership/review.ts';
import { buildingReasonError, canReadBuildings } from './buildings.ts';
import type { Building, ManagedBuilding } from './buildings.ts';

export type Floor = {
  id: string;
  buildingId: string;
  name: string;
  sortOrder: number;
};
export type ManagedFloor = Floor & {
  futureReservationCount?: number;
  status: 'ACTIVE' | 'INACTIVE';
  version: number;
  createdAt: string;
  updatedAt: string;
};
export type FloorPage = {
  items: (Floor | ManagedFloor)[];
  nextCursor: string | null;
};
export type FloorView = {
  page: FloorPage | null;
  selected: Floor | ManagedFloor | null;
  busy: boolean;
  needsReload: boolean;
  parentChanged: boolean;
  message: string;
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const controls = /[\u0000-\u001f\u007f-\u009f]/u;

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Invalid floor response');
  }
  return value as Record<string, unknown>;
}

export function floorFieldsError(name: string, order: string): string | null {
  const normalized = name.trim().replace(/\s+/gu, ' ');
  if (!normalized || [...normalized].length > 100 || controls.test(name)) {
    return '층 이름은 제어문자 없이 1~100자로 입력해 주세요.';
  }
  const sortOrder = Number(order);
  if (!order.trim() || !Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 9999) {
    return '표시 순서는 0~9999의 정수로 입력해 주세요.';
  }
  return null;
}

export function parseFloor(value: unknown, buildingId: string, admin = false): Floor | ManagedFloor {
  const row = object(value);
  const keys = ['id', 'buildingId', 'name', 'sortOrder', ...(admin ? ['status', 'version', 'createdAt', 'updatedAt', 'futureReservationCount'] : [])];
  if (Object.keys(row).some((key) => !keys.includes(key))
    || typeof row.id !== 'string' || !uuid.test(row.id)
    || row.buildingId !== buildingId || !uuid.test(buildingId)
    || typeof row.name !== 'string' || floorFieldsError(row.name, String(row.sortOrder))
    || typeof row.sortOrder !== 'number') {
    throw new Error('Invalid floor');
  }
  const base: Floor = { id: row.id, buildingId, name: row.name, sortOrder: row.sortOrder };
  if (!admin) {
    return base;
  }
  if ((row.status !== 'ACTIVE' && row.status !== 'INACTIVE') || !Number.isSafeInteger(row.version) || Number(row.version) < 1
    || typeof row.createdAt !== 'string' || !Number.isFinite(Date.parse(row.createdAt))
    || typeof row.updatedAt !== 'string' || !Number.isFinite(Date.parse(row.updatedAt))) {
    throw new Error('Invalid managed floor');
  }
  return { ...base, status: row.status, version: row.version as number, createdAt: row.createdAt, updatedAt: row.updatedAt,
    ...(Number.isSafeInteger(row.futureReservationCount) ? { futureReservationCount: row.futureReservationCount as number } : {}) };
}

export function parseFloorPage(value: unknown, buildingId: string, admin: boolean): FloorPage {
  const result = object(value);
  if (!Array.isArray(result.items) || !(result.nextCursor === null
    || (typeof result.nextCursor === 'string' && result.nextCursor.length > 0 && result.nextCursor.length <= 4096))) {
    throw new Error('Invalid floor page');
  }
  const items = result.items.map((item) => parseFloor(item, buildingId, admin));
  if (new Set(items.map((item) => item.id)).size !== items.length) {
    throw new Error('Duplicate floor');
  }
  return { items, nextCursor: result.nextCursor as string | null };
}

export function floorMessage(error: unknown): string {
  if (error instanceof AuthError) {
    const messages: Record<string, string> = {
      FLOOR_NAME_CONFLICT: '이 건물에 같은 이름의 층이 있습니다. 목록을 새로 확인하고 다른 이름을 입력해 주세요.',
      FLOOR_VERSION_CONFLICT: '다른 작업에서 층이 변경되었습니다. 목록을 새로 확인한 뒤 다시 수정해 주세요.',
      FLOOR_STATE_CONFLICT: '층 상태가 바뀌었습니다. 최신 목록을 다시 확인해 주세요.',
      FLOOR_NOT_FOUND: '층을 찾을 수 없습니다. 목록을 새로 확인해 주세요.',
      BUILDING_NOT_FOUND: '건물을 찾을 수 없습니다. 건물 목록에서 다시 확인해 주세요.',
      BUILDING_STATE_CONFLICT: '건물이 운영 중이 아닙니다. 건물 목록에서 현재 상태를 다시 확인해 주세요.',
      MFA_FRESH_REQUIRED: '계정 보안에서 현재 정책에 맞는 추가 인증 후 직접 다시 시도해 주세요.',
      VALIDATION_FAILED: '층 이름·표시 순서 또는 조회 조건을 확인해 주세요.',
      SERVICE_NOT_READY: '층 정보를 확인할 수 없습니다. 잠시 후 직접 다시 조회해 주세요.',
      AUTH_RATE_LIMITED: '요청이 많습니다. 잠시 후 직접 다시 시도해 주세요.',
    };
    return messages[error.code] ?? '현재 계정에서 층 요청을 처리할 수 없습니다. 로그인·추가 인증 상태를 확인해 주세요.';
  }
  return '결과를 확인하지 못했습니다. 자동으로 다시 제출하지 않습니다. 층 목록을 새로 확인해 주세요.';
}

export class FloorsController {
  private view: FloorView = {
    page: null,
    selected: null,
    busy: false,
    needsReload: false,
    parentChanged: false,
    message: '',
  };
  private listeners = new Set<() => void>();
  private request: AbortController | null = null;
  private generation = 0;
  private unsubscribe: () => void;
  private session: SessionController;
  private building: Building | ManagedBuilding;
  private admin: boolean;
  private transport: AuthTransport;

  constructor(
    session: SessionController,
    building: Building | ManagedBuilding,
    admin = false,
    transport: AuthTransport = fetch
  ) {
    this.session = session;
    this.building = building;
    this.admin = admin;
    this.transport = transport;
    this.unsubscribe = session.subscribe(() => this.clear());
  }

  getSnapshot = () => this.view;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private update(value: FloorView) {
    this.view = value;
    this.listeners.forEach((listener) => listener());
  }

  clear() {
    ++this.generation;
    this.request?.abort();
    this.request = null;
    this.update({ page: null, selected: null, busy: false, needsReload: false, parentChanged: false, message: '' });
  }

  dispose() {
    this.clear();
    this.unsubscribe();
  }

  private available(write = false): boolean {
    const session = this.session.getSnapshot();
    return session.ready && !session.busy && !session.logoutUncertain
      && canReadBuildings(session.auth, this.admin)
      && (!write || (this.admin && 'status' in this.building
        && this.building.status === 'ACTIVE' && isFresh(session.auth)));
  }

  private prefix(): string {
    return `/api/${this.admin ? 'admin/' : ''}buildings/${this.building.id}/floors`;
  }

  private begin() {
    this.request?.abort();
    this.request = new AbortController();
    return { signal: this.request.signal, generation: ++this.generation };
  }

  private async send(path: string, signal: AbortSignal, method = 'GET', body?: unknown, status = 200): Promise<unknown> {
    const transport = this.transport;
    const response = await authResponse((_path, init) => transport(path, init), '', {
      signal,
      method,
      ...(body === undefined ? {} : {
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': this.session.getSnapshot().auth!.csrfToken },
        body: JSON.stringify(body),
      }),
    });
    if (response.status !== status) {
      throw new Error('Invalid floor response status');
    }
    return response.json();
  }

  private async failure(error: unknown, generation: number, message = '', write = false) {
    if (generation !== this.generation) {
      return;
    }
    this.update({
      ...this.view,
      busy: false,
      needsReload: this.view.needsReload || write,
      parentChanged: this.view.parentChanged || (error instanceof AuthError && error.code === 'BUILDING_STATE_CONFLICT'),
      message: `${message ? `${message} ` : ''}${floorMessage(error)}`,
    });
    if (error instanceof AuthError && (error.status === 401
      || ['CSRF_INVALID', 'FORBIDDEN', 'MFA_REQUIRED', 'MFA_RECOVERY_RESTRICTED', 'PASSWORD_CHANGE_REQUIRED'].includes(error.code))) {
      await this.session.refresh(true);
    }
  }

  async load(more = false): Promise<void> {
    if (!this.available() || this.view.busy) {
      return;
    }
    await this.read(more);
  }

  private async read(more = false, message = ''): Promise<void> {
    const cursor = more ? this.view.page?.nextCursor : null;
    if (more && !cursor) {
      return;
    }
    const previous = more ? this.view.page?.items ?? [] : [];
    const run = this.begin();
    this.update({ ...this.view, selected: null, page: more ? this.view.page : null, busy: true, message });
    try {
      const params = new URLSearchParams({ limit: '20' });
      if (cursor) {
        params.set('cursor', cursor);
      }
      const result = parseFloorPage(await this.send(`${this.prefix()}?${params}`, run.signal), this.building.id, this.admin);
      if (run.generation === this.generation) {
        const items = [...new Map([...previous, ...result.items].map((item) => [item.id, item] as const)).values()];
        this.update({ ...this.view, page: { ...result, items }, busy: false, needsReload: false, message });
      }
    } catch (error) {
      await this.failure(error, run.generation, message);
    }
  }

  deselect() {
    ++this.generation;
    this.request?.abort();
    this.update({ ...this.view, selected: null, busy: false, message: '' });
  }

  async select(id: string): Promise<void> {
    if (!this.available() || this.view.busy || !uuid.test(id)) {
      return;
    }
    const run = this.begin();
    this.update({ ...this.view, selected: null, busy: true, message: '' });
    try {
      const response = object(await this.send(`${this.prefix()}/${id}`, run.signal));
      const floor = parseFloor(response.floor, this.building.id, this.admin);
      if (floor.id !== id) {
        throw new Error('Invalid selected floor');
      }
      if (run.generation === this.generation) {
        this.update({
          ...this.view,
          selected: floor,
          busy: false,
          page: this.view.page ? {
            ...this.view.page,
            items: this.view.page.items.map((item) => item.id === floor.id ? floor : item),
          } : null,
        });
      }
    } catch (error) {
      await this.failure(error, run.generation);
    }
  }

  async transition(reason: string): Promise<boolean> {
    const selected = this.view.selected;
    if (!selected || !('status' in selected) || !this.available(true) || this.view.busy || this.view.needsReload
      || this.view.parentChanged || buildingReasonError(reason)) {
      return false;
    }
    const inactive = selected.status === 'ACTIVE';
    const run = this.begin();
    this.update({ ...this.view, busy: true, message: '' });
    try {
      const body = object(await this.send(`${this.prefix()}/${selected.id}/${inactive ? 'deactivate' : 'reactivate'}`,
        run.signal, 'POST', { expectedVersion: selected.version, reason: reason.trim() }));
      const floor = parseFloor(body.floor, this.building.id, true) as ManagedFloor;
      if (floor.id !== selected.id || floor.status !== (inactive ? 'INACTIVE' : 'ACTIVE')) {
        throw new Error('Invalid floor transition');
      }
      if (run.generation !== this.generation) {
        return false;
      }
      const refresh = this.read(false, inactive ? '층과 운영 중인 하위 공간을 중지했습니다.' : '층만 활성화했습니다. 하위 공간 상태는 유지됩니다.');
      const generation = this.generation;
      await refresh;
      return generation === this.generation;
    } catch (error) {
      await this.failure(error, run.generation, '', true);
      return false;
    }
  }

  async save(name: string, order: string, selected?: ManagedFloor): Promise<boolean> {
    if (!this.available(true) || this.view.busy || this.view.needsReload || this.view.parentChanged || floorFieldsError(name, order)) {
      return false;
    }
    const current = selected ? this.view.selected ?? this.view.page?.items.find((item) => item.id === selected.id) : null;
    if (selected && (!current || selected.buildingId !== this.building.id || current.id !== selected.id
      || !('version' in current) || current.version !== selected.version)) {
      return false;
    }
    const run = this.begin();
    this.update({ ...this.view, busy: true, message: '' });
    try {
      const body = {
        name: name.trim(), sortOrder: Number(order),
        ...(selected ? { expectedVersion: selected.version } : {}),
      };
      const response = object(await this.send(
        `${this.prefix()}${selected ? `/${selected.id}` : ''}`, run.signal,
        selected ? 'PATCH' : 'POST', body, selected ? 200 : 201
      ));
      const floor = parseFloor(response.floor, this.building.id, true) as ManagedFloor;
      if ((selected && floor.id !== selected.id) || (!selected && floor.version !== 1)) {
        throw new Error('Invalid floor write');
      }
      if (run.generation !== this.generation) {
        return false;
      }
      const refresh = this.read(false, selected ? '층 정보를 저장했습니다.' : '층을 등록했습니다.');
      const generation = this.generation;
      await refresh;
      return generation === this.generation;
    } catch (error) {
      await this.failure(error, run.generation, '', true);
      return false;
    }
  }
}
