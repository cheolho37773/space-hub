import { AuthError, authMessage, authResponse } from '../auth/session.ts';
import type { AuthTransport, SessionController } from '../auth/session.ts';
import { canManage, isFresh, normalizedReason, reasonError } from '../membership/review.ts';

export type MemberStatus = 'ACTIVE' | 'PENDING' | 'REJECTED' | 'SUSPENDED' | 'WITHDRAWN';
export type MemberRole = 'MEMBER' | 'SUPER_ADMIN';
export type MemberAction = 'SUSPEND' | 'REACTIVATE';
export type SearchFilters = {
  q: string;
  status: MemberStatus | 'ALL';
  role: MemberRole | 'ALL';
};
export type MemberSummary = {
  id: string;
  email: string;
  name: string;
  department: string | null;
  status: MemberStatus;
  role: MemberRole;
  createdAt: string;
  statusVersion: number;
};
export type MemberDetail = MemberSummary & {
  allowedActions: MemberAction[];
  restrictionCode: string | null;
  suspensionOrigin: 'F09' | 'UNKNOWN' | 'NOT_SUSPENDED';
};
export type StatusEvent = {
  id: string;
  action: 'SUSPENDED' | 'REACTIVATED';
  previousStatus: MemberStatus;
  nextStatus: MemberStatus;
  previousVersion: number;
  nextVersion: number;
  reason: string;
  actor: {
    id: string;
    name: string;
  };
  createdAt: string;
};
type Page<T> = {
  items: T[];
  nextCursor: string | null;
};
export type MembersView = {
  busy: boolean;
  message: string;
  filters: SearchFilters;
  list: Page<MemberSummary> | null;
  selected: MemberDetail | null;
  history: (Page<StatusEvent> & { originKnown: boolean }) | null;
};

const prefix = '/api/admin/members';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const statuses = ['ACTIVE', 'PENDING', 'REJECTED', 'SUSPENDED', 'WITHDRAWN'];
const defaults = (): MembersView => ({
  busy: false,
  message: '',
  filters: { q: '', status: 'ALL', role: 'ALL' },
  list: null,
  selected: null,
  history: null,
});

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Invalid member administration response');
  }
  return value as Record<string, unknown>;
}

function date(value: unknown) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function positive(value: unknown) {
  return Number.isSafeInteger(value) && Number(value) > 0;
}

function member(value: unknown, detail = false): MemberSummary | MemberDetail {
  const body = record(value);
  if (typeof body.id !== 'string' || !uuid.test(body.id)
    || typeof body.email !== 'string' || typeof body.name !== 'string'
    || !(body.department === null || typeof body.department === 'string')
    || !statuses.includes(String(body.status))
    || !['MEMBER', 'SUPER_ADMIN'].includes(String(body.role))
    || !date(body.createdAt) || !positive(body.statusVersion)) {
    throw new Error('Invalid member administration response');
  }
  if (detail && (!Array.isArray(body.allowedActions)
    || !body.allowedActions.every((action) => ['SUSPEND', 'REACTIVATE'].includes(String(action)))
    || !(body.restrictionCode === null || typeof body.restrictionCode === 'string')
    || !['F09', 'UNKNOWN', 'NOT_SUSPENDED'].includes(String(body.suspensionOrigin)))) {
    throw new Error('Invalid member administration response');
  }
  return body as MemberSummary | MemberDetail;
}

function event(value: unknown): StatusEvent {
  const body = record(value);
  const actor = record(body.actor);
  if (typeof body.id !== 'string' || !uuid.test(body.id)
    || !['SUSPENDED', 'REACTIVATED'].includes(String(body.action))
    || !statuses.includes(String(body.previousStatus)) || !statuses.includes(String(body.nextStatus))
    || !positive(body.previousVersion) || !positive(body.nextVersion)
    || typeof body.reason !== 'string' || !date(body.createdAt)
    || typeof actor.id !== 'string' || !uuid.test(actor.id) || typeof actor.name !== 'string') {
    throw new Error('Invalid member status history');
  }
  return body as StatusEvent;
}

function page<T>(value: unknown, decode: (item: unknown) => T): Page<T> {
  const body = record(value);
  if (!Array.isArray(body.items)
    || !(body.nextCursor === null || typeof body.nextCursor === 'string')) {
    throw new Error('Invalid member administration response');
  }
  return {
    items: body.items.map(decode),
    nextCursor: body.nextCursor as string | null,
  };
}

export function queryError(value: string): string | null {
  const text = value.trim();
  return (text && ([...text].length < 2 || [...text].length > 254))
    || /[\u0000-\u001f\u007f-\u009f\ud800-\udfff]/u.test(value)
    ? '검색어는 2~254자로 입력하거나 비워 주세요. 제어문자는 사용할 수 없습니다.'
    : null;
}

export function statusReasonError(value: string): string | null {
  return reasonError(value) || /[\ud800-\udfff]/u.test(normalizedReason(value))
    ? '사유는 줄바꿈을 허용한 1~500자로 입력해 주세요. 올바른 문자만 사용할 수 있습니다.'
    : null;
}

export function memberMessage(error: unknown): string {
  if (error instanceof AuthError) {
    const messages: Record<string, string> = {
      MEMBER_NOT_FOUND: '회원을 찾을 수 없습니다. 목록에서 다시 확인해 주세요.',
      MEMBER_STATUS_CONFLICT: '회원 상태가 바뀌었습니다. 최신 상태를 확인한 뒤 직접 다시 결정해 주세요.',
      MEMBER_STATE_INVALID: '현재 상태에서는 정지·재활성화를 할 수 없습니다.',
      SELF_SUSPENSION_FORBIDDEN: '본인 계정은 정지할 수 없습니다.',
      LAST_ADMIN_PROTECTED: '이용 가능한 전체 운영자를 최소 1명 유지해야 합니다.',
      STATUS_ORIGIN_UNKNOWN: '정지 출처를 확인할 수 없어 재활성화할 수 없습니다.',
      MFA_FRESH_REQUIRED: '최근 5분 이내 재인증이 필요합니다. 계정 보안에서 재인증한 뒤 직접 다시 결정해 주세요.',
      MFA_REQUIRED: '운영자 추가 인증이 필요합니다.',
      MFA_RECOVERY_RESTRICTED: '복구 전용 세션에서는 회원 관리를 이용할 수 없습니다.',
      VALIDATION_FAILED: '검색 조건·사유·회원 상태 버전을 확인해 주세요.',
      CSRF_INVALID: '요청을 확인하지 못했습니다. 상태 확인 후 직접 다시 제출해 주세요.',
    };
    return messages[error.code] ?? authMessage(error);
  }
  return '결과를 확인하지 못했습니다. 자동으로 다시 제출하지 않습니다. 최신 상태를 확인한 뒤 직접 다시 결정해 주세요.';
}

export class MembersController {
  private view = defaults();
  private listeners = new Set<() => void>();
  private request: AbortController | null = null;
  private generation = 0;
  private session: SessionController;
  private transport: AuthTransport;
  private unsubscribe: () => void;

  constructor(session: SessionController, transport: AuthTransport = fetch) {
    this.session = session;
    this.transport = transport;
    this.unsubscribe = session.subscribe(() => this.clear());
  }

  getSnapshot = () => this.view;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private update(view: MembersView) {
    this.view = view;
    this.listeners.forEach((listener) => listener());
  }

  clear() {
    ++this.generation;
    this.request?.abort();
    this.request = null;
    this.update(defaults());
  }

  dispose() {
    this.clear();
    this.unsubscribe();
  }

  private available() {
    const state = this.session.getSnapshot();
    return !state.busy && !state.logoutUncertain && canManage(state.auth);
  }

  private begin() {
    this.request?.abort();
    this.request = new AbortController();
    return {
      generation: ++this.generation,
      signal: this.request.signal
    };
  }

  private async send(path: string, signal: AbortSignal, body?: unknown) {
    const transport = this.transport;
    const response = await authResponse(
      (_ignored, settings) => transport(path, settings),
      '',
      {
        signal,
        ...(body === undefined ? {} : {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-CSRF-Token': this.session.getSnapshot().auth!.csrfToken,
          },
          body: JSON.stringify(body),
        }),
      }
    );
    return response.json() as Promise<unknown>;
  }

  private async failure(error: unknown, generation: number) {
    if (generation !== this.generation) return;
    const message = memberMessage(error);
    if (error instanceof AuthError && (error.status === 401
      || ['CSRF_INVALID', 'FORBIDDEN', 'MFA_REQUIRED', 'MFA_RECOVERY_RESTRICTED'].includes(error.code))) {
      const identity = this.session.getSnapshot().auth?.user?.id;
      await this.session.refresh(true);
      if (identity === this.session.getSnapshot().auth?.user?.id && !this.view.busy) {
        this.update({ ...this.view, message });
      }
      return;
    }
    this.update({ ...this.view, busy: false, message });
  }

  async search(filters: SearchFilters = defaults().filters, more = false) {
    if (!this.available() || this.view.busy || queryError(filters.q)) return;
    const cursor = more ? this.view.list?.nextCursor : null;
    if (more && !cursor) return;
    const previous = more ? this.view.list?.items ?? [] : [];
    const run = this.begin();
    this.update({
      ...defaults(),
      filters,
      list: more ? this.view.list : null,
      busy: true,
    });
    try {
      const result = page(await this.send(`${prefix}/search`, run.signal, {
        ...(filters.q.trim() ? { q: filters.q.trim() } : {}),
        status: filters.status,
        role: filters.role,
        limit: 20,
        ...(cursor ? { cursor } : {}),
      }), (item) => member(item));
      if (run.generation !== this.generation) return;
      this.update({
        ...this.view,
        busy: false,
        list: { ...result, items: [...previous, ...result.items] },
      });
    } catch (error) {
      await this.failure(error, run.generation);
    }
  }

  async select(id: string, message = '') {
    if (!this.available() || !uuid.test(id)) return;
    const run = this.begin();
    this.update({ ...this.view, selected: null, history: null, busy: true, message });
    try {
      const [detail, history] = await Promise.all([
        this.send(`${prefix}/${id}`, run.signal),
        this.send(`${prefix}/${id}/status-history?limit=20`, run.signal),
      ]);
      const selected = member(record(detail).member, true) as MemberDetail;
      const body = record(history);
      if (typeof body.originKnown !== 'boolean') throw new Error('Invalid history origin');
      const result = page(history, event);
      if (run.generation !== this.generation) return;
      this.update({
        ...this.view,
        busy: false,
        selected,
        history: { ...result, originKnown: body.originKnown },
      });
    } catch (error) {
      await this.failure(error, run.generation);
    }
  }

  async historyMore() {
    const current = this.view.history;
    const selected = this.view.selected;
    if (!this.available() || this.view.busy || !current?.nextCursor || !selected) return;
    const run = this.begin();
    this.update({ ...this.view, busy: true });
    try {
      const query = new URLSearchParams({ limit: '20', cursor: current.nextCursor });
      const body = record(await this.send(`${prefix}/${selected.id}/status-history?${query}`, run.signal));
      if (typeof body.originKnown !== 'boolean') throw new Error('Invalid history origin');
      const result = page(body, event);
      if (run.generation !== this.generation) return;
      this.update({
        ...this.view,
        busy: false,
        history: {
          ...result,
          items: [...current.items, ...result.items],
          originKnown: body.originKnown,
        },
      });
    } catch (error) {
      await this.failure(error, run.generation);
    }
  }

  async change(action: MemberAction, reason: string): Promise<boolean> {
    const selected = this.view.selected;
    const auth = this.session.getSnapshot().auth;
    if (!this.available() || this.view.busy || !selected?.allowedActions.includes(action)
      || statusReasonError(reason)) return false;
    if (!isFresh(auth)) {
      this.update({
        ...this.view,
        message: memberMessage(new AuthError(403, 'MFA_FRESH_REQUIRED'))
      });
      return false;
    }
    const run = this.begin();
    this.update({ ...this.view, busy: true, message: '' });
    try {
      const operation = action === 'SUSPEND' ? 'suspend' : 'reactivate';
      const result = record(await this.send(`${prefix}/${selected.id}/${operation}`, run.signal, {
        expectedVersion: selected.statusVersion,
        reason: normalizedReason(reason),
      }));
      const changed = member(result.member, true) as MemberDetail;
      if (run.generation !== this.generation) return false;
      const list = this.view.list;
      this.update({
        ...this.view,
        busy: false,
        selected: changed,
        list: list
          ? {
              ...list,
              items: list.items.map((item) => item.id === changed.id ? changed : item)
                .filter((item) => this.view.filters.status === 'ALL' || item.status === this.view.filters.status),
            }
          : null,
      });
      await this.select(changed.id, action === 'SUSPEND'
        ? '이용을 정지했습니다. 기존 세션은 종료되며 새 로그인도 차단됩니다.'
        : '재활성화했습니다. 옛 세션은 복구되지 않으며 새 로그인이 필요합니다.');
      return true;
    } catch (error) {
      if (run.generation !== this.generation) return false;
      if (!(error instanceof AuthError) || error.status === 409 || error.status === 503) {
        await this.select(selected.id, memberMessage(error));
      } else {
        await this.failure(error, run.generation);
      }
      return false;
    }
  }
}
