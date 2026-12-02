import { AuthError, authResponse } from '../auth/session.ts';
import type { AuthTransport, SessionController } from '../auth/session.ts';
import { isFresh } from '../membership/review.ts';
import { canReadBuildings } from './buildings.ts';

export type OperatingWindow = { weekday: number; start: string; end: string };
export type OperatingMode = 'WEEKLY' | 'INHERIT';
export type OperatingTarget = {
  scope: 'BUILDING' | 'FLOOR' | 'SPACE';
  buildingId: string;
  targetId: string;
  floorId?: string;
};
export type OperatingPolicy = {
  scope: OperatingTarget['scope'];
  targetId: string;
  timeZone: 'Asia/Seoul';
  version: number;
  mode: OperatingMode;
  windows: OperatingWindow[];
  floorPolicy?: { version: number; mode: OperatingMode; windows: OperatingWindow[] };
  buildingPolicy: { version: number; windows: OperatingWindow[] };
};
export type Closures = { version: number; from: string; to: string; dates: string[] };
export type Availability = {
  floorVersion?: number;
  timeZone: 'Asia/Seoul';
  buildingVersion: number;
  policyVersion: number;
  days: {
    date: string;
    intervals: { start: string; end: string }[];
    reason: null | 'CLOSED' | 'OUTSIDE_HOURS' | 'NOT_OPERATING';
  }[];
};
export type OperatingDraft = { mode: OperatingMode; windows: OperatingWindow[] };
export type OperatingView = {
  policy: OperatingPolicy | null;
  closures: Closures | null;
  availability: Availability | null;
  date: string;
  draft: OperatingDraft | null;
  busy: boolean;
  blocked: boolean;
  message: string;
};

function row(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Invalid operating object');
  }
  return value as Record<string, unknown>;
}

function exact(value: Record<string, unknown>, keys: string[]) {
  if (Object.keys(value).length !== keys.length || keys.some((key) => !Object.hasOwn(value, key))) {
    throw new Error('Invalid operating fields');
  }
}

function version(value: unknown): number {
  if (!Number.isSafeInteger(value) || Number(value) < 0) {
    throw new Error('Invalid operating version');
  }
  return value as number;
}

export function validOperatingDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '0001-01-01') {
    return false;
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function koreanToday(): string {
  return new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function minutes(value: unknown, end: boolean): number {
  if (end && value === '24:00') {
    return 1440;
  }
  if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    throw new Error('Invalid operating time');
  }
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
}

export function parseOperatingWindows(value: unknown): OperatingWindow[] {
  if (!Array.isArray(value) || value.length > 28) {
    throw new Error('Invalid operating windows');
  }
  const windows = value.map((item) => {
    const itemRow = row(item);
    exact(itemRow, ['weekday', 'start', 'end']);
    if (!Number.isInteger(itemRow.weekday) || Number(itemRow.weekday) < 0 || Number(itemRow.weekday) > 6
      || minutes(itemRow.start, false) >= minutes(itemRow.end, true)) {
      throw new Error('Invalid operating interval');
    }
    return { weekday: itemRow.weekday as number, start: itemRow.start as string, end: itemRow.end as string };
  });
  for (let day = 0; day < 7; day += 1) {
    const daily = windows.filter((item) => item.weekday === day).sort((a, b) => a.start.localeCompare(b.start));
    if (daily.length > 4 || daily.some((item, index) => index > 0
      && minutes(daily[index - 1]!.end, true) > minutes(item.start, false))) {
      throw new Error('Overlapping operating windows');
    }
  }
  return windows;
}

export function operatingDraftError(draft: OperatingDraft, scope: OperatingTarget['scope']): string | null {
  try {
    if (!['WEEKLY', 'INHERIT'].includes(draft.mode) || scope === 'BUILDING' && draft.mode !== 'WEEKLY'
      || draft.mode === 'INHERIT' && draft.windows.length !== 0) {
      throw new Error('Invalid mode');
    }
    parseOperatingWindows(draft.windows);
    return null;
  } catch {
    return '요일마다 최대 4개 구간을 입력하세요. 시작은 00:00~23:59, 종료는 24:00까지이며 구간이 겹치거나 역전될 수 없습니다.';
  }
}

export function parseOperatingPolicy(value: unknown, target: OperatingTarget): OperatingPolicy {
  const policy = row(value);
  exact(policy, ['scope', 'targetId', 'timeZone', 'version', 'mode', 'windows', 'buildingPolicy', ...(target.scope === 'SPACE' ? ['floorPolicy'] : [])]);
  const building = row(policy.buildingPolicy);
  exact(building, ['version', 'windows']);
  const windows = parseOperatingWindows(policy.windows);
  const buildingWindows = parseOperatingWindows(building.windows);
  const policyVersion = version(policy.version);
  const buildingVersion = version(building.version);
  const mode = policy.mode as OperatingMode;
  let floorPolicy: OperatingPolicy['floorPolicy'];
  if (target.scope === 'SPACE') {
    const floor = row(policy.floorPolicy);
    exact(floor, ['version', 'mode', 'windows']);
    floorPolicy = { version: version(floor.version), mode: floor.mode as OperatingMode, windows: parseOperatingWindows(floor.windows) };
    if (operatingDraftError(floorPolicy, 'FLOOR') || floorPolicy.version === 0 && floorPolicy.mode !== 'INHERIT') {
      throw new Error('Invalid floor policy');
    }
  }
  if (policy.scope !== target.scope || policy.targetId !== target.targetId || policy.timeZone !== 'Asia/Seoul'
    || buildingVersion < 1 || operatingDraftError({ mode, windows }, target.scope)
    || target.scope !== 'BUILDING' && policyVersion === 0 && (mode !== 'INHERIT' || windows.length !== 0)
    || target.scope === 'BUILDING' && (policyVersion < 1 || policyVersion !== buildingVersion
      || JSON.stringify(windows) !== JSON.stringify(buildingWindows))) {
    throw new Error('Invalid operating policy');
  }
  return {
    scope: target.scope, targetId: target.targetId, timeZone: 'Asia/Seoul', version: policyVersion,
    mode, windows, ...(floorPolicy ? { floorPolicy } : {}), buildingPolicy: { version: buildingVersion, windows: buildingWindows },
  };
}

export function parseClosures(value: unknown, date: string): Closures {
  return parseClosureRange(value, date, date);
}

export function parseClosureRange(value: unknown, from: string, to: string): Closures {
  const closures = row(value);
  exact(closures, ['version', 'from', 'to', 'dates']);
  const days = (Date.parse(to) - Date.parse(from)) / 86400000 + 1;
  if (!validOperatingDate(from) || !validOperatingDate(to) || days < 1 || days > 31
    || closures.from !== from || closures.to !== to || !Array.isArray(closures.dates)
    || closures.dates.length > days || closures.dates.some((item, index, dates) => !validOperatingDate(item)
      || item < from || item > to || index > 0 && String(dates[index - 1]) >= item)) {
    throw new Error('Invalid closures');
  }
  return { version: version(closures.version), from, to, dates: closures.dates as string[] };
}

export function shiftOperatingMonth(month: string, delta: number): string {
  if (!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month) || !validOperatingDate(month + '-01') || ![-1, 1].includes(delta)) {
    throw new Error('Invalid month');
  }
  const date = new Date(month + '-01T00:00:00Z');
  date.setUTCMonth(date.getUTCMonth() + delta);
  const next = date.toISOString().slice(0, 7);
  if (!validOperatingDate(next + '-01')) throw new Error('Invalid month');
  return next;
}

export function operatingMonthRange(month: string, today = koreanToday()) {
  if (!validOperatingDate(today) || !/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month)
    || !validOperatingDate(month + '-01') || month < today.slice(0, 7)) throw new Error('Invalid month');
  const end = new Date(month + '-01T00:00:00Z');
  end.setUTCMonth(end.getUTCMonth() + 1);
  end.setUTCDate(0);
  return { from: month === today.slice(0, 7) ? today : month + '-01', to: end.toISOString().slice(0, 10) };
}

export type UpcomingClosure = { date: string; inherited: boolean; source?: OperatingTarget['scope'] };
export function operatingPath(target: OperatingTarget, admin: boolean): string {
  const base = `/api${admin ? '/admin' : ''}/buildings/${target.buildingId}`;
  if (target.scope === 'BUILDING') return base;
  if (target.scope === 'FLOOR') return `${base}/floors/${target.targetId}`;
  return `${base}/floors/${target.floorId}/spaces/${target.targetId}`;
}
export async function loadUpcomingClosures(target: OperatingTarget, admin: boolean, policy: OperatingPolicy,
  month: string, signal: AbortSignal, transport: AuthTransport = fetch): Promise<UpcomingClosure[]> {
  const { from, to } = operatingMonthRange(month);
  const base = `/api${admin ? '/admin' : ''}/buildings/${target.buildingId}`;
  const sources = [{ path: operatingPath(target, admin), version: policy.version, source: target.scope, inherited: false }];
  if (target.scope !== 'BUILDING') sources.push({ path: base, version: policy.buildingPolicy.version, source: 'BUILDING', inherited: true });
  if (target.scope === 'SPACE') {
    if (!policy.floorPolicy) throw new Error('Missing floor policy');
    sources.push({ path: `${base}/floors/${target.floorId}`, version: policy.floorPolicy.version, source: 'FLOOR', inherited: true });
  }
  const rows = await Promise.all(sources.map(async source => {
    const response = await authResponse((_path, init) => transport(`${source.path}/closures?from=${from}&to=${to}`, init), '', { method: 'GET', signal });
    if (response.status !== 200) throw new Error('Invalid closure response');
    const result = parseClosureRange(await response.json(), from, to);
    if (result.version !== source.version) throw new Error('Inconsistent closure versions');
    return result.dates.map(date => ({ date, inherited: source.inherited, source: source.source }));
  }));
  return rows.flat().sort((a, b) => a.date.localeCompare(b.date) || Number(a.inherited) - Number(b.inherited)
    || a.source.localeCompare(b.source));
}

export function parseAvailability(value: unknown, date: string): Availability {
  const availability = row(value);
  exact(availability, ['timeZone', 'buildingVersion', 'policyVersion', 'days', ...(Object.hasOwn(availability, 'floorVersion') ? ['floorVersion'] : [])]);
  if (availability.timeZone !== 'Asia/Seoul' || !Array.isArray(availability.days) || availability.days.length !== 1) {
    throw new Error('Invalid availability');
  }
  const day = row(availability.days[0]);
  exact(day, ['date', 'intervals', 'reason']);
  if (day.date !== date || !Array.isArray(day.intervals)) {
    throw new Error('Invalid availability day');
  }
  const intervals = day.intervals.map((item) => {
    const interval = row(item);
    exact(interval, ['start', 'end']);
    if (minutes(interval.start, false) >= minutes(interval.end, true)) {
      throw new Error('Invalid effective interval');
    }
    return { start: interval.start as string, end: interval.end as string };
  });
  if (intervals.some((item, index) => index > 0 && minutes(intervals[index - 1]!.end, true) > minutes(item.start, false))
    || (intervals.length ? day.reason !== null : !['CLOSED', 'OUTSIDE_HOURS', 'NOT_OPERATING'].includes(String(day.reason)))) {
    throw new Error('Invalid availability reason');
  }
  return {
    timeZone: 'Asia/Seoul', buildingVersion: version(availability.buildingVersion),
    ...(Object.hasOwn(availability, 'floorVersion') ? { floorVersion: version(availability.floorVersion) } : {}),
    policyVersion: version(availability.policyVersion),
    days: [{ date, intervals, reason: day.reason as Availability['days'][number]['reason'] }],
  };
}

function errorMessage(error: unknown): string {
  if (error instanceof AuthError) {
    if (error.code === 'OPERATING_POLICY_CONFLICT') {
      return '다른 변경과 충돌했습니다. 입력 초안은 유지됩니다. 최신 정책을 다시 확인한 뒤 저장 여부를 결정해 주세요.';
    }
    if (error.status === 400) {
      return '입력을 확인해 주세요. 시간·날짜 범위와 휴무 등록 기한을 확인한 뒤 직접 다시 저장해 주세요.';
    }
    if (error.status === 404) {
      return '운영 정보를 찾을 수 없습니다. 대상과 운영 상태를 다시 확인해 주세요.';
    }
    if (error.status === 401 || error.status === 403) {
      return '로그인과 추가 인증 상태를 확인해 주세요. 자동으로 다시 저장하지 않습니다.';
    }
  }
  return '운영 정보를 확인하지 못했습니다. 입력 초안은 유지됩니다. 최신 정보를 다시 확인해 주세요. 자동으로 다시 저장하지 않습니다.';
}

export class OperatingController {
  private view: OperatingView;
  private listeners = new Set<() => void>();
  private request: AbortController | null = null;
  private generation = 0;
  private unsubscribe: () => void;
  private disposed = false;
  private session: SessionController;
  private target: OperatingTarget;
  private admin: boolean;
  private transport: AuthTransport;
  private changed: () => void;
  readonly path: string;

  constructor(session: SessionController, target: OperatingTarget, admin: boolean,
    changed: () => void = () => {}, transport: AuthTransport = fetch) {
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuid.test(target.buildingId) || !uuid.test(target.targetId)
      || target.scope === 'BUILDING' && target.targetId !== target.buildingId
      || target.scope === 'SPACE' && (!target.floorId || !uuid.test(target.floorId))) {
      throw new Error('Invalid operating target');
    }
    this.session = session;
    this.target = target;
    this.admin = admin;
    this.changed = changed;
    this.transport = transport;
    this.path = operatingPath(target, admin);
    this.view = this.empty(koreanToday());
    this.unsubscribe = session.subscribe(() => this.clear());
  }

  private empty(date: string): OperatingView {
    return { policy: null, closures: null, availability: null, date, draft: null, busy: false, blocked: false, message: '' };
  }

  getSnapshot = () => this.view;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private update(patch: Partial<OperatingView>) {
    this.view = { ...this.view, ...patch };
    this.listeners.forEach((listener) => listener());
  }

  clear() {
    this.request?.abort();
    this.generation += 1;
    this.view = this.empty(this.view.date);
    this.update({});
  }

  dispose() {
    this.disposed = true;
    this.clear();
    this.unsubscribe();
  }

  private allowed(write = false): boolean {
    const session = this.session.getSnapshot();
    return !this.disposed && session.ready && !session.busy && !session.logoutUncertain
      && canReadBuildings(session.auth, this.admin) && (!write || this.admin && isFresh(session.auth));
  }

  private begin() {
    this.request?.abort();
    this.request = new AbortController();
    this.generation += 1;
    return { signal: this.request.signal, generation: this.generation };
  }

  private send(suffix: string, signal: AbortSignal, method = 'GET', body?: unknown) {
    const transport = this.transport;
    return authResponse((_path, init) => transport(`${this.path}/${suffix}`, init), '', {
      method, signal,
      ...(body === undefined ? {} : {
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': this.session.getSnapshot().auth!.csrfToken },
        body: JSON.stringify(body),
      }),
    });
  }

  private async fail(error: unknown, generation: number, write: boolean) {
    if (generation !== this.generation) {
      return;
    }
    this.update({ busy: false, blocked: write
      ? !(error instanceof AuthError) || error.status !== 400
      : this.view.blocked, message: errorMessage(error) });
    if (error instanceof AuthError && (error.status === 401 || error.status === 403)) {
      await this.session.refresh(true);
    }
  }

  async load(date = this.view.date): Promise<void> {
    if (!this.allowed() || this.view.busy) {
      return;
    }
    if (!validOperatingDate(date)) {
      this.update({ message: '실재하는 한국 날짜를 선택해 주세요.' });
      return;
    }
    const run = this.begin();
    const sameDate = date === this.view.date;
    this.update({ date, busy: true, message: '', closures: sameDate ? this.view.closures : null, availability: null });
    try {
      const query = `from=${date}&to=${date}`;
      const responses = await Promise.all([
        this.send('operating-policy', run.signal), this.send(`closures?${query}`, run.signal),
        this.send(`operating-availability?${query}`, run.signal),
      ]);
      if (responses.some((response) => response.status !== 200)) {
        throw new Error('Invalid operating response');
      }
      const [policyBody, closuresBody, availabilityBody] = await Promise.all(responses.map((response) => response.json()));
      const policy = parseOperatingPolicy(policyBody, this.target);
      const closures = parseClosures(closuresBody, date);
      const availability = parseAvailability(availabilityBody, date);
      if (policy.version !== closures.version || policy.version !== availability.policyVersion
        || policy.buildingPolicy.version !== availability.buildingVersion
        || this.target.scope !== 'BUILDING' && availability.floorVersion !== (this.target.scope === 'FLOOR' ? policy.version : policy.floorPolicy?.version)) {
        throw new Error('Inconsistent operating snapshot');
      }
      if (run.generation === this.generation) {
        this.update({ policy, closures, availability, busy: false, blocked: false });
      }
    } catch (error) {
      await this.fail(error, run.generation, false);
    }
  }

  edit() {
    const policy = this.view.policy;
    if (this.allowed(true) && !this.view.busy && !this.view.blocked && policy) {
      this.update({ draft: { mode: policy.mode, windows: policy.windows.map((item) => ({ ...item })) }, message: '' });
    }
  }

  draft(draft: OperatingDraft) {
    if (this.view.draft && !this.view.busy) {
      this.update({ draft });
    }
  }

  cancel() {
    if (!this.view.busy) {
      this.update({ draft: null });
    }
  }

  private async write(suffix: string, method: string, body: unknown, policyWrite: boolean): Promise<boolean> {
    if (!this.allowed(true) || this.view.busy || this.view.blocked || !this.view.policy) {
      return false;
    }
    const run = this.begin();
    this.update({ busy: true, message: '' });
    try {
      const response = await this.send(suffix, run.signal, method, body);
      if (response.status !== 200) {
        throw new Error('Invalid operating write status');
      }
      const result: unknown = await response.json();
      if (policyWrite) {
        parseOperatingPolicy(result, this.target);
      } else {
        const closure = row(result);
        exact(closure, ['version', 'date', 'closed']);
        version(closure.version);
        if (closure.date !== this.view.date || closure.closed !== (method === 'PUT')) {
          throw new Error('Invalid closure mutation');
        }
      }
      if (run.generation !== this.generation) {
        return false;
      }
      this.update({ busy: false, draft: null });
      await this.load();
      if (run.generation + 1 !== this.generation || !this.view.availability || this.view.message) {
        return false;
      }
      this.changed();
      return true;
    } catch (error) {
      await this.fail(error, run.generation, true);
      return false;
    }
  }

  async save(): Promise<boolean> {
    const draft = this.view.draft;
    if (!draft || !this.view.policy) {
      return false;
    }
    const error = operatingDraftError(draft, this.target.scope);
    if (error) {
      this.update({ message: error });
      return false;
    }
    return this.write('operating-policy', 'PUT', { expectedVersion: this.view.policy.version, ...draft }, true);
  }

  async closure(closed: boolean): Promise<boolean> {
    if (!this.view.policy || this.view.draft || !this.view.closures || !validOperatingDate(this.view.date)) {
      return false;
    }
    if (closed) {
      const today = koreanToday();
      const last = new Date(`${today}T00:00:00.000Z`);
      last.setUTCDate(last.getUTCDate() + 366);
      if (this.view.date < today || this.view.date > last.toISOString().slice(0, 10)) {
        this.update({ message: '새 휴무는 오늘부터 366일 이내의 날짜에 등록할 수 있습니다.' });
        return false;
      }
    }
    return this.write(`closures/${this.view.date}`, closed ? 'PUT' : 'DELETE', { expectedVersion: this.view.policy.version }, false);
  }

  async removeClosure(date: string): Promise<boolean> {
    if (!this.allowed(true) || this.view.busy || this.view.blocked || this.view.draft || !validOperatingDate(date)) return false;
    await this.load(date);
    if (this.view.date !== date || this.view.message || !this.view.availability || !this.view.closures?.dates.includes(date)) return false;
    return this.closure(false);
  }
}
