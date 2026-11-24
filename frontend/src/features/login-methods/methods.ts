import { AuthError, authResponse } from '../auth/session.ts';
import type { AuthState, AuthTransport, SessionController } from '../auth/session.ts';
import { isFresh } from '../membership/review.ts';
import { googleAuthorizationUrl } from '../google/google.ts';

export const operationLabels = {
  GOOGLE_LINK: 'Google 연결',
  GOOGLE_UNLINK: 'Google 연결 해제',
  PASSWORD_ADD: '비밀번호 추가',
  PASSWORD_REMOVE: '비밀번호 제거',
};
export type MethodOperation = keyof typeof operationLabels;
export type MethodSummary = {
  methods: { password: boolean; google: boolean };
  canAddPassword: boolean;
  canRemovePassword: boolean;
  canLinkGoogle: boolean;
  canUnlinkGoogle: boolean;
};
export type MethodProof = {
  purpose: 'LINK' | 'REAUTH';
  googleEmail: string | null;
  expiresAt: string;
};
export type MethodEvents = {
  items: { id: string; operation: MethodOperation; createdAt: string }[];
  nextCursor: string | null;
};
export type MethodView = {
  summary: MethodSummary | null;
  events: MethodEvents | null;
  operation: MethodOperation | null;
  stage: 'IDLE' | 'PASSWORD' | 'GOOGLE' | 'CONFIRM';
  proof: MethodProof | null;
  expiresAt: string | null;
  busy: boolean;
  uncertain: boolean;
  message: string;
};
const empty = (): MethodView => ({
  summary: null,
  events: null,
  operation: null,
  stage: 'IDLE',
  proof: null,
  expiresAt: null,
  busy: false,
  uncertain: false,
  message: '',
});
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid login method response');
  return value as Record<string, unknown>;
}
function date(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}
export function parseMethods(value: unknown): MethodSummary {
  const body = record(value);
  const methods = record(body.methods);
  if (typeof methods.password !== 'boolean' || typeof methods.google !== 'boolean'
    || (!methods.password && !methods.google)
    || ['canAddPassword', 'canRemovePassword', 'canLinkGoogle', 'canUnlinkGoogle'].some((key) => typeof body[key] !== 'boolean')
    || (body.canAddPassword && (methods.password || !methods.google))
    || (body.canRemovePassword && (!methods.password || !methods.google))
    || (body.canLinkGoogle && (!methods.password || methods.google))
    || (body.canUnlinkGoogle && (!methods.password || !methods.google))) throw new Error('Invalid login methods');
  return body as MethodSummary;
}
export function parseMethodProof(value: unknown): MethodProof {
  const body = record(value);
  if (typeof body.purpose !== 'string' || !['LINK', 'REAUTH'].includes(body.purpose)
    || !(body.googleEmail === null || (typeof body.googleEmail === 'string' && body.googleEmail.length > 0 && body.googleEmail.length <= 254))
    || !date(body.expiresAt)) throw new Error('Invalid method proof');
  return body as MethodProof;
}
function parseEvents(value: unknown): MethodEvents {
  const body = record(value);
  if (!Array.isArray(body.items) || !(body.nextCursor === null
    || (typeof body.nextCursor === 'string' && body.nextCursor.length <= 4096))) throw new Error('Invalid method history');
  const items = body.items.map((value) => {
    const item = record(value);
    if (typeof item.id !== 'string' || !item.id || !date(item.createdAt)
      || typeof item.operation !== 'string' || !Object.hasOwn(operationLabels, item.operation)) throw new Error('Invalid method event');
    return item as MethodEvents['items'][number];
  });
  return { items, nextCursor: body.nextCursor as string | null };
}
export function operationAllowed(summary: MethodSummary, operation: MethodOperation): boolean {
  return {
    GOOGLE_LINK: summary.canLinkGoogle,
    GOOGLE_UNLINK: summary.canUnlinkGoogle,
    PASSWORD_ADD: summary.canAddPassword,
    PASSWORD_REMOVE: summary.canRemovePassword,
  }[operation];
}
export function restoreOperation(proof: MethodProof, summary: MethodSummary): MethodOperation {
  const operation = proof.purpose === 'LINK' ? 'GOOGLE_LINK'
    : !summary.methods.password && summary.methods.google ? 'PASSWORD_ADD'
      : summary.methods.password && summary.methods.google ? 'PASSWORD_REMOVE' : null;
  if (!operation || !operationAllowed(summary, operation)) throw new Error('Method operation changed');
  return operation;
}
export function canUseMethods(auth: AuthState | null): boolean {
  return auth?.access === 'MEMBER' && auth.user?.status === 'ACTIVE'
    && auth.assurance !== 'RECOVERY_ONLY'
    && (auth.user.role === 'MEMBER' || isFresh(auth));
}
export function newMethodPasswordError(password: string, confirmation: string): string | null {
  const count = [...password].length;
  if (count < 15 || count > 128 || new TextEncoder().encode(password).length > 1024
    || /[\u0000\uD800-\uDFFF]/u.test(password)) return '새 비밀번호는 15~128자, 1024바이트 이내로 입력해 주세요.';
  return password !== confirmation ? '새 비밀번호 확인이 일치하지 않습니다.' : null;
}
export function methodMessage(error: unknown): string {
  if (error instanceof AuthError) {
    const messages: Record<string, string> = {
      INVALID_CREDENTIALS: '현재 비밀번호가 올바르지 않습니다. 다시 입력해 주세요.',
      METHOD_ALREADY_LINKED: '이미 연결된 로그인 수단입니다. 최신 상태를 확인해 주세요.',
      IDENTITY_UNAVAILABLE: '이 Google 계정을 연결할 수 없습니다. 다른 계정의 정보는 표시하지 않습니다.',
      LAST_LOGIN_METHOD: '마지막 로그인 수단은 제거할 수 없습니다.',
      ADMIN_PASSWORD_REQUIRED: '전체 운영자는 비밀번호 로그인을 반드시 유지해야 합니다.',
      METHOD_STATE_CHANGED: '작업 또는 로그인 상태가 바뀌었습니다. 취소 후 최신 상태에서 다시 시작해 주세요.',
      METHOD_PROOF_EXPIRED: '확인 시간이 만료되었습니다. 취소 후 처음부터 다시 확인해 주세요.',
      OAUTH_NOT_CONFIGURED: 'Google 인증은 준비 중입니다. 현재 로그인 수단은 유지됩니다.',
      OAUTH_PROVIDER_UNAVAILABLE: 'Google 인증을 확인할 수 없습니다. 잠시 후 직접 다시 시작해 주세요.',
      OAUTH_FLOW_INVALID: 'Google 확인 흐름을 확인할 수 없습니다. 직접 다시 시작해 주세요.',
      OAUTH_EXPIRED: 'Google 확인 시간이 만료되었습니다. 직접 다시 시작해 주세요.',
      MFA_FRESH_REQUIRED: '계정 보안에서 현재 정책에 맞는 추가 인증 후 다시 시작해 주세요.',
      MFA_REQUIRED: '운영자 추가 인증을 먼저 완료해 주세요.',
      MFA_RECOVERY_RESTRICTED: '복구 전용 세션에서는 로그인 수단을 변경할 수 없습니다.',
      PASSWORD_CHANGE_REQUIRED: '임시 비밀번호 최초 변경을 먼저 완료해 주세요.',
      PASSWORD_POLICY_FAILED: '새 비밀번호는 기존 정책을 따라야 합니다. 흔한 비밀번호는 피해주세요.',
      PASSWORD_CONFIRMATION_MISMATCH: '새 비밀번호 확인이 일치하지 않습니다.',
      VALIDATION_FAILED: '입력한 값과 확인 항목을 점검해 주세요.',
      AUTH_RATE_LIMITED: '요청이 많습니다. 잠시 후 직접 다시 시도해 주세요.',
    };
    return messages[error.code] ?? '로그인 수단 요청을 처리할 수 없습니다. 현재 상태를 확인해 주세요.';
  }
  return '처리 결과를 확인하지 못했습니다. 자동으로 다시 제출하지 않습니다. 로그인 상태를 확인한 뒤 직접 다시 시작해 주세요.';
}

export class MethodsController {
  private view = empty();
  private listeners = new Set<() => void>();
  private generation = 0;
  private request: AbortController | null = null;
  private action = '';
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

  private update(value: MethodView) {
    this.view = value;
    this.listeners.forEach((listener) => listener());
  }

  clear() {
    ++this.generation;
    this.request?.abort();
    this.request = null;
    this.action = '';
    this.update(empty());
  }

  dispose() {
    this.clear();
    this.unsubscribe();
  }

  private available() {
    const session = this.session.getSnapshot();
    return session.ready && !session.busy && !session.logoutUncertain && canUseMethods(session.auth);
  }

  private begin(action: string) {
    this.request?.abort();
    this.request = new AbortController();
    this.action = action;
    return { generation: ++this.generation, signal: this.request.signal };
  }

  private async send(path: string, signal: AbortSignal, method = 'GET', body?: unknown): Promise<unknown> {
    const response = await authResponse(this.transport, `login-methods${path}`, {
      signal, method,
      ...(method === 'GET' ? {} : {
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': this.session.getSnapshot().auth!.csrfToken },
        body: JSON.stringify(body ?? {}),
      }),
    });
    return response.json();
  }

  private async failure(error: unknown, generation: number, uncertain = false) {
    if (generation !== this.generation) return;
    const invalidate = error instanceof AuthError && (error.status === 409 || error.status === 410);
    this.update({
      ...this.view, busy: false, uncertain, message: methodMessage(error),
      ...(invalidate ? {
        proof: null,
        stage: 'IDLE' as const,
        operation: null,
        expiresAt: null,
      } : {}),
    });
    if (error instanceof AuthError && ((error.status === 401 && error.code !== 'INVALID_CREDENTIALS')
      || ['CSRF_INVALID', 'PASSWORD_CHANGE_REQUIRED', 'MFA_REQUIRED', 'FORBIDDEN'].includes(error.code))) {
      await this.session.refresh(true);
    }
  }

  async load(more = false): Promise<boolean> {
    if (!this.available() || this.view.busy || (more && !this.view.events?.nextCursor)) return false;
    const cursor = more ? this.view.events?.nextCursor : null;
    const previous = more ? this.view.events?.items ?? [] : [];
    const run = this.begin('read');
    this.update({ ...empty(), summary: this.view.summary, events: more ? this.view.events : null, busy: true });
    try {
      const [summary, events] = await Promise.all([
        this.send('', run.signal),
        this.send(`/events?limit=20${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, run.signal),
      ]);
      const result = parseEvents(events);
      const methods = parseMethods(summary);
      if (run.generation !== this.generation) return false;
      this.update({ ...this.view, busy: false, summary: methods, events: { ...result, items: [...previous, ...result.items] } });
      return true;
    } catch (error) {
      await this.failure(error, run.generation);
      return false;
    }
  }

  prepare(operation: MethodOperation) {
    if (!this.available() || this.view.busy || this.view.uncertain || !this.view.summary
      || !operationAllowed(this.view.summary, operation)
      || (operation === 'PASSWORD_REMOVE' && this.session.getSnapshot().auth?.user?.role === 'SUPER_ADMIN')) return;
    this.update({
      ...this.view, operation, proof: null, expiresAt: null, message: '',
      stage: operation === 'PASSWORD_ADD' ? 'GOOGLE' : 'PASSWORD',
    });
  }

  async reauthenticate(currentPassword: string): Promise<void> {
    const operation = this.view.operation;
    if (!this.available() || this.view.busy || !operation || this.view.stage !== 'PASSWORD' || !currentPassword) return;
    const run = this.begin('password-proof');
    this.update({ ...this.view, busy: true, message: '' });
    try {
      const body = record(await this.send('/reauthenticate', run.signal, 'POST', { operation, currentPassword }));
      if (!date(body.expiresAt)) throw new Error('Invalid method expiry');
      if (run.generation === this.generation) this.update({
        ...this.view, busy: false, expiresAt: body.expiresAt,
        stage: operation === 'GOOGLE_UNLINK' ? 'CONFIRM' : 'GOOGLE',
      });
    } catch (error) {
      await this.failure(error, run.generation);
    }
  }

  async startGoogle(): Promise<string | null> {
    const operation = this.view.operation;
    if (!this.available() || this.view.busy || !operation || this.view.stage !== 'GOOGLE') return null;
    const run = this.begin('google-start');
    this.update({ ...this.view, busy: true, message: '' });
    try {
      const body = await this.send('/google/start', run.signal, 'POST', {
        operation, purpose: operation === 'GOOGLE_LINK' ? 'LINK' : 'REAUTH',
      });
      const url = googleAuthorizationUrl(body);
      return run.generation === this.generation ? url : null;
    } catch (error) {
      await this.failure(error, run.generation);
      return null;
    }
  }

  async inspect(): Promise<void> {
    if (!this.available() || this.view.busy || !this.view.summary) return;
    const summary = this.view.summary;
    const run = this.begin('google-inspect');
    this.update({ ...this.view, busy: true, message: '' });
    try {
      const proof = parseMethodProof(await this.send('/google/inspect', run.signal, 'POST'));
      const operation = restoreOperation(proof, summary);
      if (operation === 'PASSWORD_REMOVE' && this.session.getSnapshot().auth?.user?.role === 'SUPER_ADMIN') {
        throw new AuthError(409, 'ADMIN_PASSWORD_REQUIRED');
      }
      if (run.generation === this.generation) this.update({
        ...this.view, busy: false, proof, operation, stage: 'CONFIRM', expiresAt: proof.expiresAt,
      });
    } catch (error) {
      await this.failure(error, run.generation);
    }
  }

  async apply(newPassword = '', newPasswordConfirmation = ''): Promise<boolean> {
    const operation = this.view.operation;
    if (!this.available() || this.view.busy || this.view.uncertain || !operation || this.view.stage !== 'CONFIRM'
      || !this.view.summary || !operationAllowed(this.view.summary, operation)
      || (operation === 'PASSWORD_REMOVE' && this.session.getSnapshot().auth?.user?.role === 'SUPER_ADMIN')
      || !this.view.expiresAt || Date.parse(this.view.expiresAt) <= Date.now()
      || (operation !== 'GOOGLE_UNLINK' && !this.view.proof)
      || (operation === 'PASSWORD_ADD' && newMethodPasswordError(newPassword, newPasswordConfirmation))) return false;
    const run = this.begin('apply');
    this.update({ ...this.view, busy: true, message: '' });
    try {
      const path = operation === 'GOOGLE_LINK' ? '/google/link' : operation === 'GOOGLE_UNLINK' ? '/google/unlink' : '/password';
      const body = record(await this.send(path, run.signal, operation === 'PASSWORD_REMOVE' ? 'DELETE' : 'POST',
        operation === 'PASSWORD_ADD' ? { newPassword, newPasswordConfirmation } : {}));
      if (body.reauthenticationRequired !== true) throw new Error('Invalid method commit response');
      if (run.generation !== this.generation) return false;
      await this.session.refreshAfterAccountChange('로그인 방법을 변경했습니다. 다시 로그인해 주세요.');
      return true;
    } catch (error) {
      await this.failure(error, run.generation, true);
      return false;
    }
  }

  async cancel(): Promise<boolean> {
    if (!this.available() || (this.view.busy && this.action === 'cancel')) return false;
    const run = this.begin('cancel');
    this.update({ ...this.view, busy: true, message: '' });
    try {
      const body = record(await this.send('/cancel', run.signal, 'POST'));
      if (body.cancelled !== true) throw new Error('Invalid method cancellation');
      if (run.generation !== this.generation) return false;
      this.update({ ...empty(), summary: this.view.summary, events: this.view.events });
      return true;
    } catch (error) {
      await this.failure(error, run.generation);
      return false;
    }
  }
}
