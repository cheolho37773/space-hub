import { AuthError, authResponse } from '../auth/session.ts';
import type { AuthState, AuthTransport, SessionController } from '../auth/session.ts';
import { canManage, isFresh } from '../membership/review.ts';

export type Building = {
  id: string;
  name: string;
  address: string | null;
  locationGuide: string | null;
  timeZone: 'Asia/Seoul';
};
export type ManagedBuilding = Building & {
  futureReservationCount?: number;
  status: 'ACTIVE' | 'INACTIVE';
  version: number;
  createdAt: string;
  updatedAt: string;
};
export type BuildingEvent = {
  id: string;
  action: 'CREATED' | 'UPDATED' | 'DEACTIVATED' | 'REACTIVATED';
  previousVersion: number | null;
  nextVersion: number;
  changedFields: string[];
  reason: string | null;
  actor: { id: string; name: string };
  createdAt: string;
};
export type BuildingFields = {
  name: string;
  address: string;
  locationGuide: string;
};
export type BuildingFilters = {
  q: string;
  status: 'ALL' | 'ACTIVE' | 'INACTIVE';
};
export type BuildingPage<T> = { items: T[]; nextCursor: string | null };
export type BuildingView = {
  filters: BuildingFilters;
  list: BuildingPage<Building | ManagedBuilding> | null;
  selected: Building | ManagedBuilding | null;
  history: BuildingPage<BuildingEvent> | null;
  historyMessage: string;
  busy: boolean;
  uncertain: boolean;
  message: string;
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const control = /[\u0000-\u001f\u007f-\u009f]/u;
const multilineControl = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u;
const baseKeys = ['id', 'name', 'address', 'locationGuide', 'timeZone'];

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Invalid building response');
  }
  return value as Record<string, unknown>;
}

function date(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function nullableText(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

export function parseBuilding(value: unknown, admin = false): Building | ManagedBuilding {
  const body = record(value);
  const allowed = admin ? [...baseKeys, 'status', 'version', 'createdAt', 'updatedAt', 'futureReservationCount'] : baseKeys;
  if (Object.keys(body).some((key) => !allowed.includes(key))
    || typeof body.id !== 'string' || !uuid.test(body.id)
    || typeof body.name !== 'string' || !body.name.trim()
    || !nullableText(body.address) || !nullableText(body.locationGuide)
    || body.timeZone !== 'Asia/Seoul') {
    throw new Error('Invalid building');
  }
  const basic: Building = {
    id: body.id, name: body.name, address: body.address,
    locationGuide: body.locationGuide, timeZone: 'Asia/Seoul',
  };
  if (!admin) {
    return basic;
  }
  if ((body.status !== 'ACTIVE' && body.status !== 'INACTIVE')
    || !Number.isSafeInteger(body.version) || Number(body.version) < 1
    || !date(body.createdAt) || !date(body.updatedAt)) {
    throw new Error('Invalid managed building');
  }
  return {
    ...basic, status: body.status, version: body.version as number,
    createdAt: body.createdAt, updatedAt: body.updatedAt,
    ...(Number.isSafeInteger(body.futureReservationCount) ? { futureReservationCount: body.futureReservationCount as number } : {}),
  };
}

function parseEvent(value: unknown): BuildingEvent {
  const event = record(value);
  const actor = record(event.actor);
  if (typeof event.id !== 'string' || !uuid.test(event.id)
    || (typeof event.action !== 'string' || !['CREATED', 'UPDATED', 'DEACTIVATED', 'REACTIVATED'].includes(event.action))
    || !(event.previousVersion === null || (Number.isSafeInteger(event.previousVersion) && Number(event.previousVersion) > 0))
    || !Number.isSafeInteger(event.nextVersion) || Number(event.nextVersion) < 1
    || !Array.isArray(event.changedFields) || event.changedFields.some((field) => typeof field !== 'string' || field.length > 100)
    || !nullableText(event.reason) || !date(event.createdAt)
    || typeof actor.id !== 'string' || !uuid.test(actor.id) || typeof actor.name !== 'string'
    || Object.keys(actor).some((key) => key !== 'id' && key !== 'name')) {
    throw new Error('Invalid building event');
  }
  return event as BuildingEvent;
}

function page<T>(value: unknown, decode: (value: unknown) => T): BuildingPage<T> {
  const body = record(value);
  if (!Array.isArray(body.items) || !(body.nextCursor === null
    || (typeof body.nextCursor === 'string' && body.nextCursor.length <= 4096))) {
    throw new Error('Invalid building page');
  }
  return { items: body.items.map(decode), nextCursor: body.nextCursor as string | null };
}

export function buildingFieldsError(fields: BuildingFields): string | null {
  const name = fields.name.trim().replace(/\s+/gu, ' ');
  if (!name || [...name].length > 100 || control.test(fields.name)) {
    return '건물명은 제어문자 없이 1~100자로 입력해 주세요.';
  }
  if ([...fields.address.trim()].length > 300 || control.test(fields.address)) {
    return '주소는 제어문자 없이 300자 이내로 입력해 주세요.';
  }
  if ([...fields.locationGuide.trim()].length > 1000 || multilineControl.test(fields.locationGuide)) {
    return '위치 안내는 줄바꿈·탭을 허용한 1000자 이내로 입력해 주세요.';
  }
  return null;
}

export function buildingReasonError(reason: string): string | null {
  const value = reason.trim();
  return !value || [...value].length > 500 || multilineControl.test(reason)
    ? '상태 변경 사유는 줄바꿈·탭을 허용한 1~500자로 입력해 주세요.' : null;
}

export function buildingQueryError(q: string): string | null {
  return [...q.trim()].length > 100 || control.test(q) ? '검색어는 제어문자 없이 100자 이내로 입력해 주세요.' : null;
}

export function canReadBuildings(auth: AuthState | null, admin = false): boolean {
  return auth?.access === 'MEMBER' && auth.user?.status === 'ACTIVE'
    && auth.assurance !== 'RECOVERY_ONLY' && (!admin || canManage(auth));
}

export function buildingMessage(error: unknown): string {
  if (error instanceof AuthError) {
    const messages: Record<string, string> = {
      BUILDING_NOT_FOUND: '건물을 찾을 수 없습니다. 목록을 새로 확인해 주세요.',
      BUILDING_NAME_CONFLICT: '같은 이름의 건물이 있습니다. 운영 중지된 건물을 포함해 다른 이름을 확인해 주세요.',
      BUILDING_VERSION_CONFLICT: '다른 작업에서 건물이 변경되었습니다. 최신 정보를 확인하고 직접 다시 결정해 주세요.',
      BUILDING_STATE_CONFLICT: '건물 상태가 바뀌었습니다. 최신 상태를 확인하고 직접 다시 결정해 주세요.',
      MFA_FRESH_REQUIRED: '계정 보안에서 현재 정책에 맞는 추가 인증 후 직접 다시 시도해 주세요.',
      MFA_REQUIRED: '운영자 추가 인증을 먼저 완료해 주세요.',
      MFA_RECOVERY_RESTRICTED: '복구 전용 세션에서는 건물을 조회하거나 변경할 수 없습니다.',
      PASSWORD_CHANGE_REQUIRED: '임시 비밀번호 최초 변경을 먼저 완료해 주세요.',
      VALIDATION_FAILED: '건물 정보·검색 조건과 필수 사유를 확인해 주세요.',
      CSRF_INVALID: '로그인 상태를 확인한 뒤 직접 다시 시도해 주세요.',
      FORBIDDEN: '현재 계정은 이 건물 작업을 수행할 수 없습니다.',
      AUTH_RATE_LIMITED: '요청이 많습니다. 잠시 후 직접 다시 시도해 주세요.',
      SERVICE_NOT_READY: '건물 서비스에 연결할 수 없습니다. 잠시 후 다시 확인해 주세요.',
    };
    return messages[error.code] ?? '건물 요청을 처리할 수 없습니다. 현재 로그인 상태를 확인해 주세요.';
  }
  return '결과를 확인하지 못했습니다. 자동으로 다시 제출하지 않습니다. 최신 상태를 조회하고 직접 다시 결정해 주세요.';
}

export class BuildingsController {
  private view: BuildingView;
  private listeners = new Set<() => void>();
  private request: AbortController | null = null;
  private generation = 0;
  private unsubscribe: () => void;
  private session: SessionController;
  private transport: AuthTransport;
  readonly admin: boolean;

  constructor(session: SessionController, admin = false, transport: AuthTransport = fetch) {
    this.session = session;
    this.transport = transport;
    this.admin = admin;
    this.view = this.empty();
    this.unsubscribe = session.subscribe(() => this.clear());
  }

  private empty(): BuildingView {
    return {
      filters: { q: '', status: this.admin ? 'ALL' : 'ACTIVE' },
      list: null, selected: null, history: null, historyMessage: '',
      busy: false, uncertain: false, message: '',
    };
  }

  getSnapshot = () => this.view;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private update(value: BuildingView) {
    this.view = value;
    this.listeners.forEach((listener) => listener());
  }

  clear() {
    ++this.generation;
    this.request?.abort();
    this.request = null;
    this.update(this.empty());
  }

  acceptRefreshed(building: Building | ManagedBuilding) {
    if (this.view.selected?.id !== building.id) {
      return;
    }
    this.update({
      ...this.view,
      selected: building,
      history: null,
      list: this.view.list ? {
        ...this.view.list,
        items: this.view.list.items.map((item) => item.id === building.id ? building : item),
      } : null,
    });
  }

  clearSelection() {
    ++this.generation;
    this.request?.abort();
    this.update({ ...this.view, selected: null, history: null, busy: false, historyMessage: '', uncertain: false, message: '' });
  }

  dispose() {
    this.clear();
    this.unsubscribe();
  }

  private available(write = false) {
    const view = this.session.getSnapshot();
    return view.ready && !view.busy && !view.logoutUncertain && canReadBuildings(view.auth, this.admin)
      && (!write || (this.admin && isFresh(view.auth)));
  }

  private begin() {
    this.request?.abort();
    this.request = new AbortController();
    return { generation: ++this.generation, signal: this.request.signal };
  }

  private prefix() {
    return this.admin ? '/api/admin/buildings' : '/api/buildings';
  }

  private query(filters: BuildingFilters, cursor?: string | null): string {
    const params = new URLSearchParams({ limit: '20' });
    if (filters.q.trim()) params.set('q', filters.q.trim());
    if (this.admin) params.set('status', filters.status);
    if (cursor) params.set('cursor', cursor);
    return `${this.prefix()}?${params}`;
  }

  private async send(path: string, signal: AbortSignal, method = 'GET', body?: unknown, status = 200): Promise<unknown> {
    const transport = this.transport;
    const response = await authResponse((_path, settings) => transport(path, settings), '', {
      signal, method,
      ...(body === undefined ? {} : {
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': this.session.getSnapshot().auth!.csrfToken },
        body: JSON.stringify(body),
      }),
    });
    if (response.status !== status) {
      throw new Error('Invalid building response status');
    }
    return response.json();
  }

  private async failure(error: unknown, generation: number, mutation = false, history = false) {
    if (generation !== this.generation) {
      return;
    }
    const message = buildingMessage(error);
    this.update({
      ...this.view, busy: false,
      uncertain: mutation && (!(error instanceof AuthError) || error.status >= 500),
      ...(history ? { historyMessage: message } : { message }),
    });
    if (error instanceof AuthError && (error.status === 401
      || ['CSRF_INVALID', 'FORBIDDEN', 'MFA_REQUIRED', 'PASSWORD_CHANGE_REQUIRED', 'MFA_RECOVERY_RESTRICTED'].includes(error.code))) {
      await this.session.refresh(true);
    }
  }

  async search(filters: BuildingFilters = this.view.filters, more = false): Promise<void> {
    if (!this.available() || this.view.busy || buildingQueryError(filters.q)) {
      return;
    }
    const nextFilters: BuildingFilters = { ...filters, status: this.admin ? filters.status : 'ACTIVE' };
    const cursor = more ? this.view.list?.nextCursor : null;
    if (more && !cursor) {
      return;
    }
    const previous = more ? this.view.list?.items ?? [] : [];
    const run = this.begin();
    this.update({ ...this.empty(), filters: nextFilters, list: more ? this.view.list : null, busy: true });
    try {
      const result = page(await this.send(this.query(nextFilters, cursor), run.signal), (value) => parseBuilding(value, this.admin));
      const items = [...new Map([...previous, ...result.items].map((item) => [item.id, item] as const)).values()];
      if (run.generation === this.generation) this.update({ ...this.view, busy: false, list: { ...result, items } });
    } catch (error) {
      await this.failure(error, run.generation);
    }
  }

  private async selection(id: string, message = '', refreshList = false, confirmed?: ManagedBuilding): Promise<void> {
    const run = this.begin();
    const filters = this.view.filters;
    this.update({
      ...this.view, selected: confirmed ?? null, list: refreshList ? null : this.view.list, history: null, historyMessage: '',
      busy: true, uncertain: false, message,
    });
    try {
      const [detail, list] = await Promise.all([
        this.send(`${this.prefix()}/${id}`, run.signal),
        refreshList ? this.send(this.query(filters), run.signal) : Promise.resolve(null),
      ]);
      const body = record(detail);
      const building = parseBuilding(body.building, this.admin);
      if (building.id !== id || (this.admin && record(body.reservationImpact).state !== 'NOT_IMPLEMENTED')) {
        throw new Error('Invalid building detail');
      }
      const result = list === null ? this.view.list : page(list, (value) => parseBuilding(value, this.admin));
      if (run.generation === this.generation) this.update({ ...this.view, selected: building, list: result, busy: false });
    } catch (error) {
      await this.failure(error, run.generation);
    }
  }

  async select(id: string): Promise<void> {
    if (!this.available() || !uuid.test(id)) {
      return;
    }
    await this.selection(id);
  }

  async history(more = false): Promise<void> {
    const selected = this.view.selected;
    if (!this.admin || !this.available() || this.view.busy || !selected) {
      return;
    }
    const cursor = more ? this.view.history?.nextCursor : null;
    if (more && !cursor) {
      return;
    }
    const previous = more ? this.view.history?.items ?? [] : [];
    const run = this.begin();
    this.update({ ...this.view, busy: true, historyMessage: '' });
    try {
      const params = new URLSearchParams({ limit: '20' });
      if (cursor) params.set('cursor', cursor);
      const result = page(await this.send(`${this.prefix()}/${selected.id}/events?${params}`, run.signal), parseEvent);
      if (run.generation === this.generation) this.update({
        ...this.view, busy: false, history: { ...result, items: [...previous, ...result.items] },
      });
    } catch (error) {
      await this.failure(error, run.generation, false, true);
    }
  }

  async save(fields: BuildingFields, create = false): Promise<boolean> {
    const selected = this.view.selected as ManagedBuilding | null;
    if (!this.available(true) || this.view.busy || this.view.uncertain || buildingFieldsError(fields)
      || (!create && !selected)) return false;
    const body = {
      name: fields.name.trim(), address: fields.address.trim() || null,
      locationGuide: fields.locationGuide.trim() ? fields.locationGuide : null,
      ...(create ? {} : { expectedVersion: selected!.version }),
    };
    return this.write(create ? this.prefix() : `${this.prefix()}/${selected!.id}`, body,
      create ? 'POST' : 'PATCH', create ? 201 : 200, create ? '건물을 등록했습니다.' : '건물 정보를 저장했습니다.');
  }

  async transition(reason: string): Promise<boolean> {
    const selected = this.view.selected as ManagedBuilding | null;
    if (!this.available(true) || this.view.busy || this.view.uncertain || !selected || buildingReasonError(reason)) {
      return false;
    }
    const inactive = selected.status === 'ACTIVE';
    return this.write(`${this.prefix()}/${selected.id}/${inactive ? 'deactivate' : 'reactivate'}`, {
      expectedVersion: selected.version, reason: reason.trim(),
    }, 'POST', 200, inactive ? '건물과 운영 중인 하위 층·공간을 중지했습니다.' : '건물만 활성화했습니다. 하위 층·공간 상태는 유지됩니다.');
  }

  private async write(path: string, body: unknown, method: string, status: number, message: string): Promise<boolean> {
    const selectedId = this.view.selected?.id;
    const run = this.begin();
    this.update({ ...this.view, busy: true, message: '' });
    try {
      const result = record(await this.send(path, run.signal, method, body, status));
      const building = parseBuilding(result.building, true) as ManagedBuilding;
      if ((path.endsWith('/deactivate') && building.status !== 'INACTIVE')
        || (path.endsWith('/reactivate') && building.status !== 'ACTIVE')
        || (method === 'POST' && path === this.prefix() && (building.status !== 'ACTIVE' || building.version !== 1))
        || (selectedId && path !== this.prefix() && building.id !== selectedId)) {
        throw new Error('Invalid building write result');
      }
      if (run.generation !== this.generation) {
        return false;
      }
      await this.selection(building.id, message, true, building);
      return true;
    } catch (error) {
      if (run.generation !== this.generation) {
        return false;
      }
      if (selectedId && error instanceof AuthError && error.status === 409) {
        await this.selection(selectedId, buildingMessage(error), true);
      } else {
        await this.failure(error, run.generation, true);
      }
      return false;
    }
  }
}
