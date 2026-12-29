import { AuthError, authResponse } from '../auth/session.ts';
import type { AuthTransport, SessionController } from '../auth/session.ts';
import { canManage, isFresh, normalizedReason, reasonError } from '../membership/review.ts';
import { passwordMessage } from './passwords.ts';

export const resetStatusLabels = {
  PENDING: '승인 대기', ISSUED: '임시 비밀번호 발급', EXPIRED: '임시 비밀번호 만료',
  REJECTED: '반려', COMPLETED: '변경 완료', CANCELLED: '취소',
};
export type ResetStatus = keyof typeof resetStatusLabels;
export type ResetAction = 'APPROVE' | 'REJECT' | 'REISSUE';
export type ResetRequest = {
  id: string;
  status: ResetStatus;
  version: number;
  createdAt: string;
  decidedAt: string | null;
  issuedAt: string | null;
  expiresAt: string | null;
  target: {
    id: string;
    name: string;
    email: string;
    status: 'ACTIVE' | 'PENDING' | 'REJECTED' | 'SUSPENDED' | 'WITHDRAWN';
    role: 'MEMBER' | 'SUPER_ADMIN';
  };
  reviewer: { id: string; name: string } | null;
  reason: string | null;
  allowedActions: ResetAction[];
  restrictionCode: string | null;
};
export type ResetEvent = {
  id: string;
  action: 'REQUESTED' | 'APPROVED' | 'REJECTED' | 'REISSUED' | 'CANCELLED' | 'COMPLETED' | 'PASSWORD_CHANGED';
  actor: { id: string; name: string } | null;
  createdAt: string;
  reason: string | null;
};
type Page<T> = { items: T[]; nextCursor: string | null };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const prefix = '/api/admin/password-reset-requests';
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid password reset response');
  return value as Record<string, unknown>;
}
function text(value: unknown): value is string {
  return typeof value === 'string';
}
function date(value: unknown): boolean {
  return text(value) && Number.isFinite(Date.parse(value));
}
function actor(value: unknown) {
  const item = record(value);
  if (!text(item.id) || !uuid.test(item.id) || !text(item.name)) throw new Error('Invalid reset actor');
  return item as { id: string; name: string };
}
export function parseResetRequest(value: unknown): ResetRequest {
  const item = record(value);
  const target = record(item.target);
  actor(target);
  if (!text(item.id) || !uuid.test(item.id) || !text(item.status) || !Object.hasOwn(resetStatusLabels, item.status)
    || !Number.isSafeInteger(item.version) || Number(item.version) < 1
    || !date(item.createdAt) || ![item.decidedAt, item.issuedAt, item.expiresAt].every((time) => time === null || date(time))
    || !text(target.email) || (!text(target.status) || !['ACTIVE', 'PENDING', 'REJECTED', 'SUSPENDED', 'WITHDRAWN'].includes(target.status))
    || (!text(target.role) || !['MEMBER', 'SUPER_ADMIN'].includes(target.role))
    || !(item.reason === null || text(item.reason))
    || !(item.restrictionCode === null || text(item.restrictionCode))
    || !Array.isArray(item.allowedActions)
    || item.allowedActions.some((action) => !text(action) || !['APPROVE', 'REJECT', 'REISSUE'].includes(action))
    || new Set(item.allowedActions).size !== item.allowedActions.length) throw new Error('Invalid reset request');
  if (item.reviewer !== null) actor(item.reviewer);
  return item as ResetRequest;
}
function parseEvent(value: unknown): ResetEvent {
  const item = record(value);
  if (!text(item.id) || !uuid.test(item.id) || !date(item.createdAt)
    || (!text(item.action) || !['REQUESTED', 'APPROVED', 'REJECTED', 'REISSUED', 'CANCELLED', 'COMPLETED', 'PASSWORD_CHANGED'].includes(item.action))
    || !(item.reason === null || text(item.reason))) throw new Error('Invalid reset event');
  if (item.actor !== null) actor(item.actor);
  return item as ResetEvent;
}
function page<T>(value: unknown, decode: (value: unknown) => T): Page<T> {
  const item = record(value);
  if (!Array.isArray(item.items) || !(item.nextCursor === null || (text(item.nextCursor) && item.nextCursor.length <= 4096))) {
    throw new Error('Invalid reset page');
  }
  return { items: item.items.map(decode), nextCursor: item.nextCursor as string | null };
}
export type ResetView = {
  busy: boolean;
  status: ResetStatus;
  list: Page<ResetRequest> | null;
  selected: ResetRequest | null;
  history: Page<ResetEvent> | null;
  temporaryPassword: string | null;
  uncertain: boolean;
  message: string;
};
const empty = (): ResetView => ({
  busy: false, status: 'PENDING', list: null, selected: null, history: null,
  temporaryPassword: null, uncertain: false, message: '',
});

export class ResetController {
  private view = empty();
  private listeners = new Set<() => void>();
  private generation = 0;
  private request: AbortController | null = null;
  private unsubscribe: () => void;

  private session: SessionController;
  private transport: AuthTransport;

  constructor(session: SessionController, transport: AuthTransport = fetch) {
    this.session = session;
    this.transport = transport;
    this.unsubscribe = session.subscribe(() => this.clear());
  }

  getSnapshot = () => this.view;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private update(value: ResetView) {
    this.view = value;
    this.listeners.forEach((listener) => listener());
  }

  clearSecret() {
    this.update({ ...this.view, temporaryPassword: null });
  }

  clear() {
    ++this.generation;
    this.request?.abort();
    this.request = null;
    this.update(empty());
  }

  dispose() {
    this.clear();
    this.unsubscribe();
  }

  private available() {
    const view = this.session.getSnapshot();
    return view.ready && !view.busy && !view.logoutUncertain && canManage(view.auth);
  }

  private begin() {
    this.request?.abort();
    this.request = new AbortController();
    return { generation: ++this.generation, signal: this.request.signal };
  }

  private async send(path: string, signal: AbortSignal, body?: unknown): Promise<unknown> {
    const transport = this.transport;
    const response = await authResponse((_path, init) => transport(path, init), '', {
      signal,
      ...(body === undefined ? {} : {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': this.session.getSnapshot().auth!.csrfToken,
        },
        body: JSON.stringify(body),
      }),
    });
    return response.json();
  }

  private async failure(error: unknown, generation: number, uncertain = false) {
    if (generation !== this.generation) return;
    const message = passwordMessage(error);
    this.update({ ...this.view, busy: false, temporaryPassword: null, uncertain, message });
    if (error instanceof AuthError && (error.status === 401
      || ['CSRF_INVALID', 'FORBIDDEN', 'MFA_REQUIRED', 'PASSWORD_CHANGE_REQUIRED', 'MFA_RECOVERY_RESTRICTED'].includes(error.code))) {
      await this.session.refresh(true);
    }
  }

  async search(status: ResetStatus = 'PENDING', more = false) {
    if (!this.available() || this.view.busy) return;
    const cursor = more ? this.view.list?.nextCursor : null;
    if (more && !cursor) return;
    const previous = more ? this.view.list?.items ?? [] : [];
    const run = this.begin();
    this.update({ ...empty(), status, list: more ? this.view.list : null, busy: true });
    try {
      const result = page(await this.send(`${prefix}/search`, run.signal, {
        status, limit: 20, ...(cursor ? { cursor } : {}),
      }), parseResetRequest);
      if (run.generation === this.generation) this.update({
        ...this.view, busy: false, list: { ...result, items: [...previous, ...result.items] },
      });
    } catch (error) {
      await this.failure(error, run.generation);
    }
  }

  async select(id: string) {
    if (!this.available() || !uuid.test(id)) return;
    const run = this.begin();
    this.update({ ...this.view, busy: true, selected: null, history: null, temporaryPassword: null, uncertain: false, message: '' });
    try {
      const [detail, history] = await Promise.all([
        this.send(`${prefix}/${id}`, run.signal),
        this.send(`${prefix}/${id}/history?limit=20`, run.signal),
      ]);
      const selected = parseResetRequest(record(detail).request);
      if (selected.id !== id) throw new Error('Invalid reset selection');
      const events = page(history, parseEvent);
      if (run.generation === this.generation) this.update({
        ...this.view, busy: false, selected, history: events,
      });
    } catch (error) {
      await this.failure(error, run.generation);
    }
  }

  async historyMore() {
    const selected = this.view.selected;
    const cursor = this.view.history?.nextCursor;
    if (!this.available() || this.view.busy || !selected || !cursor) return;
    const run = this.begin();
    this.update({ ...this.view, busy: true });
    try {
      const path = `${prefix}/${selected.id}/history?limit=20&cursor=${encodeURIComponent(cursor)}`;
      const result = page(await this.send(path, run.signal), parseEvent);
      if (run.generation === this.generation) this.update({
        ...this.view, busy: false,
        history: { ...result, items: [...this.view.history!.items, ...result.items] },
      });
    } catch (error) {
      await this.failure(error, run.generation);
    }
  }

  async decide(action: ResetAction, reason: string, identityConfirmed: boolean) {
    const selected = this.view.selected;
    const auth = this.session.getSnapshot().auth;
    if (!this.available() || this.view.busy || this.view.uncertain || !selected || !isFresh(auth)
      || selected.target.id === auth?.user?.id || !selected.allowedActions.includes(action)
      || reasonError(reason) || (action !== 'REJECT' && !identityConfirmed)) return;
    const operationId = crypto.randomUUID();
    const run = this.begin();
    this.update({ ...this.view, busy: true, message: '', temporaryPassword: null });
    try {
      const body = record(await this.send(`${prefix}/${selected.id}/${action.toLowerCase()}`, run.signal, {
        expectedVersion: selected.version,
        reason: normalizedReason(reason),
        operationId,
        ...(action === 'REJECT' ? {} : { identityConfirmed: true }),
      }));
      const updated = parseResetRequest(body.request);
      if (updated.id !== selected.id || updated.version <= selected.version) throw new Error('Invalid reset result');
      if (action !== 'REJECT' && (!text(body.temporaryPassword) || !/^[A-Za-z0-9_-]{32}$/.test(body.temporaryPassword))) {
        throw new Error('Invalid temporary password');
      }
      if (run.generation !== this.generation) return;
      this.update({
        ...this.view, busy: false, selected: updated, history: null,
        list: this.view.list ? {
          ...this.view.list, items: this.view.list.items.map((item) => item.id === updated.id ? updated : item),
        } : null,
        temporaryPassword: action === 'REJECT' ? null : body.temporaryPassword as string,
        message: action === 'REJECT' ? '초기화 요청을 반려했습니다.' : '임시 비밀번호를 발급했습니다. 승인한 운영자가 본인에게 직접 전달해 주세요.',
      });
    } catch (error) {
      await this.failure(error, run.generation, true);
    }
  }
}
