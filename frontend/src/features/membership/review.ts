import { AuthError, authMessage, authResponse } from '../auth/session.ts';
import type { AuthState, AuthTransport, SessionController } from '../auth/session.ts';

export type ReviewStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export type Application = {
  id: string;
  round: number;
  version: number;
  status: ReviewStatus;
  source: 'GOOGLE_SIGNUP' | 'DIRECT_SIGNUP' | 'RESUBMISSION' | 'LEGACY_IMPORT';
  snapshot: {
    name: string;
    department: string | null
  };
  submittedAt: string | null;
  importedAt: string | null;
  sortAt: string;
  reviewedAt: string | null;
  rejectionReason: string | null;
  legacyDecisionUnknown: boolean;
};

export type AdminApplication = Application & {
  applicant: {
    id: string;
    email: string;
    memberStatus: string
  };
  reviewer: {
    id: string;
    name: string
  } | null;
  canReview: boolean;
};

export type Page<T> = {
  items: T[];
  nextCursor: string | null
};

export type SelfState = {
  memberStatus: string;
  current: Application | null;
  canResubmit: boolean;
};

export type ReviewView = {
  busy: boolean;
  message: string;
  status: ReviewStatus;
  list: Page<AdminApplication> | null;
  selected: AdminApplication | null;
  history: Page<AdminApplication> | null;
  self: SelfState | null;
  selfHistory: Page<Application> | null;
};
const empty = (): ReviewView => ({
  busy: false,
  message: '',
  status: 'PENDING',
  list: null,
  selected: null,
  history: null,
  self: null,
  selfHistory: null,
});
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const adminPath = '/api/admin/membership-applications';
const selfPath = '/api/membership/application';

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Invalid membership response');
  }
  return value as Record<string, unknown>;
}

function validDate(value: unknown): boolean {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function application(value: unknown, admin = false): Application | AdminApplication {
  const body = record(value);
  const snapshot = record(body.snapshot);
  if (typeof body.id !== 'string' || !uuid.test(body.id)
    || !Number.isInteger(body.round) || Number(body.round) < 1
    || !Number.isInteger(body.version) || Number(body.version) < 1
    || !['PENDING', 'APPROVED', 'REJECTED'].includes(String(body.status))
    || !['DIRECT_SIGNUP', 'GOOGLE_SIGNUP', 'RESUBMISSION', 'LEGACY_IMPORT'].includes(String(body.source))
    || typeof snapshot.name !== 'string'
    || !(snapshot.department === null || typeof snapshot.department === 'string')
    || typeof body.legacyDecisionUnknown !== 'boolean'
    || !(body.rejectionReason === null || typeof body.rejectionReason === 'string')
    || !validDate(body.sortAt)
    || ![body.submittedAt, body.importedAt, body.reviewedAt].every(
      (date) => date === null || validDate(date)
    )) {
    throw new Error('Invalid membership response');
  }
  if (admin) {
    const applicant = record(body.applicant);
    if (typeof applicant.id !== 'string' || !uuid.test(applicant.id)
      || typeof applicant.email !== 'string' || typeof applicant.memberStatus !== 'string'
      || typeof body.canReview !== 'boolean') {
      throw new Error('Invalid membership response');
    }
    if (body.reviewer !== null) {
      const reviewer = record(body.reviewer);
      if (typeof reviewer.id !== 'string' || typeof reviewer.name !== 'string') {
        throw new Error('Invalid membership response');
      }
    }
  }
  return body as Application | AdminApplication;
}

function page<T extends Application>(value: unknown, admin = false): Page<T> {
  const body = record(value);
  if (!Array.isArray(body.items)
    || !(body.nextCursor === null || typeof body.nextCursor === 'string')) {
    throw new Error('Invalid membership response');
  }
  return {
    items: body.items.map((item) => application(item, admin) as T),
    nextCursor: body.nextCursor as string | null,
  };
}

export function canManage(auth: AuthState | null): boolean {
  return auth?.access !== 'PASSWORD_CHANGE_ONLY' && auth?.user?.status === 'ACTIVE'
    && auth.user.role === 'SUPER_ADMIN'
    && ['PASSWORD_TOTP', 'GOOGLE_TOTP'].includes(auth.assurance)
    && auth.mfa.verified;
}

export function isFresh(auth: AuthState | null, now = Date.now()): boolean {
  return canManage(auth) && !!auth?.mfa.freshUntil
    && Date.parse(auth.mfa.freshUntil) > now;
}

export function normalizedReason(value: string): string {
  return value.replace(/\r\n/g, '\n').trim();
}

export function reasonError(value: string): string | null {
  const reason = normalizedReason(value);
  const length = [...reason].length;
  return length < 1 || length > 500 || /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/u.test(reason)
    ? '반려 사유는 줄바꿈을 허용한 1~500자로 입력해 주세요.'
    : null;
}

export function profileError(name: string, department: string): string | null {
  const invalid = (text: string) => text.trim().length > 100
    || /[\u0000-\u001f\u007f]/u.test(text);
  return !name.trim() || invalid(name) || (department.trim() && invalid(department))
    ? '이름은 1~100자, 선택 부서는 100자 이내로 입력해 주세요.'
    : null;
}

export function reviewMessage(error: unknown): string {
  if (error instanceof AuthError) {
    const messages: Record<string, string> = {
      APPLICATION_NOT_FOUND: '신청을 찾을 수 없습니다. 목록에서 다시 확인해 주세요.',
      APPLICATION_CONFLICT: '이미 처리되었거나 신청 차수가 바뀌었습니다. 최신 결과를 확인한 뒤 직접 다시 결정해 주세요.',
      APPLICATION_STATE_INVALID: '현재 신청 상태에서는 이 작업을 할 수 없습니다. 최신 상태를 확인해 주세요.',
      MFA_FRESH_REQUIRED: '추가 인증의 유효 상태를 확인해야 합니다. 계정 보안에서 확인한 뒤 직접 다시 결정해 주세요.',
      MFA_REQUIRED: '운영자 추가 인증 후 신청을 확인해 주세요.',
      MFA_RECOVERY_RESTRICTED: '복구 전용 세션에서는 가입 심사를 할 수 없습니다.',
      VALIDATION_FAILED: '이름·부서 또는 반려 사유와 신청 버전을 확인해 주세요.',
      CSRF_INVALID: '요청을 확인하지 못했습니다. 상태를 다시 준비한 뒤 직접 제출해 주세요.',
    };
    if (error.code === 'AUTH_RATE_LIMITED') {
      return error.retryAfter
        ? `요청이 많습니다. ${error.retryAfter}초 후 직접 다시 시도해 주세요.`
        : '요청이 많습니다. 잠시 후 직접 다시 시도해 주세요.';
    }
    return messages[error.code] ?? authMessage(error);
  }
  return '처리 결과를 확인하지 못했습니다. 자동으로 다시 제출하지 않습니다. 최신 상태를 확인한 뒤 직접 다시 시도해 주세요.';
}

// First page only: the home screen needs "how many are waiting", not the whole list.
export async function loadWaiting(signal: AbortSignal, transport: AuthTransport = fetch): Promise<Page<AdminApplication>> {
  const response = await authResponse((_path, init) => transport(`${adminPath}?status=PENDING&limit=20`, init), '', { signal });
  return page<AdminApplication>(await response.json(), true);
}

export class ReviewController {
  private view = empty();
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

  private update(view: ReviewView) {
    this.view = view;
    this.listeners.forEach((listener) => listener());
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

  private begin() {
    this.request?.abort();
    this.request = new AbortController();
    return {
      generation: ++this.generation,
      signal: this.request.signal
    };
  }

  private available(admin = false) {
    const state = this.session.getSnapshot();
    return !state.busy && !state.logoutUncertain && !!state.auth?.user
      && (!admin || canManage(state.auth));
  }

  private async get(path: string, signal: AbortSignal, init: RequestInit = {}) {
    const transport = this.transport;
    const response = await authResponse(
      (_ignored, settings) => transport(path, settings),
      '',
      { ...init, signal }
    );
    return response.json() as Promise<unknown>;
  }

  private async failure(error: unknown, generation: number) {
    if (generation !== this.generation) return;
    const message = reviewMessage(error);
    if (error instanceof AuthError && (error.status === 401
      || [
        'CSRF_INVALID',
        'FORBIDDEN',
        'MFA_REQUIRED',
        'MFA_FRESH_REQUIRED',
        'MFA_RECOVERY_RESTRICTED'
      ].includes(error.code))) {
      await this.session.refresh(true);
      this.update({ ...this.view, busy: false, message });
      return;
    }
    this.update({ ...this.view, busy: false, message });
  }

  async list(status: ReviewStatus = 'PENDING', more = false) {
    if (!this.available(true)) return;
    const cursor = more ? this.view.list?.nextCursor : null;
    if (more && !cursor) return;
    const previous = more ? this.view.list?.items ?? [] : [];
    const run = this.begin();
    this.update({
      ...empty(),
      status,
      list: more ? this.view.list : null,
      busy: true,
    });
    try {
      const query = new URLSearchParams({ status, limit: '20' });
      if (cursor) query.set('cursor', cursor);
      const result = page<AdminApplication>(
        await this.get(`${adminPath}?${query}`, run.signal),
        true
      );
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
    if (!this.available(true) || !uuid.test(id)) return;
    const run = this.begin();
    this.update({ ...this.view, selected: null, history: null, busy: true, message });
    try {
      const [detail, history] = await Promise.all([
        this.get(`${adminPath}/${id}`, run.signal),
        this.get(`${adminPath}/${id}/history?limit=20`, run.signal),
      ]);
      const selected = application(record(detail).application, true) as AdminApplication;
      const result = page<AdminApplication>(history, true);
      if (run.generation !== this.generation) return;
      this.update({ ...this.view, selected, history: result, busy: false });
    } catch (error) {
      await this.failure(error, run.generation);
    }
  }

  async historyMore(self = false) {
    const current = self ? this.view.selfHistory : this.view.history;
    const selected = this.view.selected;
    if (!this.available(!self) || this.view.busy || !current?.nextCursor
      || (!self && !selected)) return;
    const run = this.begin();
    this.update({ ...this.view, busy: true });
    try {
      const query = new URLSearchParams({ limit: '20', cursor: current.nextCursor });
      const path = self ? `${selfPath}/history` : `${adminPath}/${selected!.id}/history`;
      const result = page<Application>(await this.get(`${path}?${query}`, run.signal), !self);
      if (run.generation !== this.generation) return;
      if (self) {
        this.update({
          ...this.view,
          busy: false,
          selfHistory: {
            ...result,
            items: [...current.items, ...result.items]
          }
        });
      } else {
        this.update({
          ...this.view,
          busy: false,
          history: {
            ...result,
            items: [...current.items, ...result.items]
          } as Page<AdminApplication>
        });
      }
    } catch (error) {
      await this.failure(error, run.generation);
    }
  }

  async loadSelf(message = '') {
    if (!this.available()) return;
    const run = this.begin();
    this.update({ ...empty(), busy: true, message });
    try {
      const [state, history] = await Promise.all([
        this.get(selfPath, run.signal),
        this.get(`${selfPath}/history?limit=20`, run.signal),
      ]);
      const body = record(state);
      if (typeof body.memberStatus !== 'string' || typeof body.canResubmit !== 'boolean') {
        throw new Error('Invalid membership response');
      }
      const current = body.current === null ? null : application(body.current);
      if (current === null && ['PENDING', 'REJECTED'].includes(body.memberStatus)) {
        throw new Error('Missing required membership application');
      }
      const selfHistory = page<Application>(history);
      if (run.generation !== this.generation) return;
      this.update({
        ...this.view,
        busy: false,
        self: {
          memberStatus: body.memberStatus,
          current,
          canResubmit: body.canResubmit
        },
        selfHistory,
      });
    } catch (error) {
      await this.failure(error, run.generation);
    }
  }

  async decide(decision: 'approve' | 'reject', reason = ''): Promise<boolean> {
    const current = this.view.selected;
    const auth = this.session.getSnapshot().auth;
    if (!this.available(true) || this.view.busy || !current?.canReview || !auth) return false;
    if (!isFresh(auth)) {
      this.update({
        ...this.view,
        message: reviewMessage(new AuthError(403, 'MFA_FRESH_REQUIRED'))
      });
      return false;
    }
    if (decision === 'reject' && reasonError(reason)) return false;
    const run = this.begin();
    this.update({ ...this.view, busy: true, message: '' });
    try {
      const body = record(await this.get(`${adminPath}/${current.id}/${decision}`, run.signal, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': auth.csrfToken
        },
        body: JSON.stringify({
          expectedVersion: current.version,
          ...(decision === 'reject' ? { reason: normalizedReason(reason) } : {})
        }),
      }));
      const selected = application(body.application, true) as AdminApplication;
      if (run.generation !== this.generation) return false;
      this.update({
        ...this.view,
        busy: false,
        selected,
        message: decision === 'approve'
          ? '승인했습니다. 신청자는 다시 로그인해 승인 상태를 확인합니다.'
          : '반려했습니다. 사유는 해당 본인과 심사 운영자에게 공개됩니다. 신청자는 다시 로그인해야 합니다.',
        list: this.view.list
          ? {
              ...this.view.list,
              items: this.view.list.items.filter((item) => item.id !== selected.id)
            }
          : null,
        history: this.view.history
          ? {
              ...this.view.history,
              items: this.view.history.items.map((item) => item.id === selected.id ? selected : item)
            }
          : null,
      });
      return true;
    } catch (error) {
      if (run.generation !== this.generation) return false;
      if (!(error instanceof AuthError) || error.status === 409 || error.status === 503) {
        await this.select(current.id, reviewMessage(error));
      } else {
        await this.failure(error, run.generation);
      }
      return false;
    }
  }

  async resubmit(name: string, department: string): Promise<boolean> {
    const current = this.view.self?.current;
    const auth = this.session.getSnapshot().auth;
    if (!this.available() || this.view.busy || !this.view.self?.canResubmit
      || !current || !auth || profileError(name, department)) return false;
    const run = this.begin();
    this.update({ ...this.view, busy: true, message: '' });
    try {
      const body = record(await this.get(`${selfPath}/resubmit`, run.signal, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': auth.csrfToken
        },
        body: JSON.stringify({
          applicationId: current.id,
          expectedVersion: current.version,
          name: name.trim(),
          ...(department.trim() ? { department: department.trim() } : {}),
        }),
      }));
      if (body.status !== 'PENDING' || body.nextAction !== 'LOGIN'
        || typeof body.applicationId !== 'string' || !uuid.test(body.applicationId)
        || !Number.isInteger(body.round) || body.version !== 1) {
        throw new Error('Invalid resubmission response');
      }
      if (run.generation !== this.generation) return false;
      await this.session.refreshAfterAccountChange(
        '재신청이 접수되었습니다. 이전 세션은 종료되었으니 다시 로그인해 승인 대기를 확인해 주세요.'
      );
      return true;
    } catch (error) {
      if (run.generation !== this.generation) return false;
      if (!(error instanceof AuthError) || error.status === 409 || error.status === 503) {
        await this.loadSelf(reviewMessage(error));
      } else {
        await this.failure(error, run.generation);
      }
      return false;
    }
  }
}
