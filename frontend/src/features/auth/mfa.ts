import { AuthError, SessionController, authMessage, authResponse, parseAuth, parseFreshnessPolicy } from './session.ts';
import type { AuthState, AuthTransport, FreshnessPolicy } from './session.ts';
export type FactorState = 'NONE' | 'ACTIVE' | 'RECOVERY_REQUIRED';
export type Enrollment = { enrollmentId: string; expiresAt: string; secret: string; otpauthUri: string; qrDataUrl: string };
export type MfaStatus = { factorState: FactorState; enrollmentRequired: boolean; recoveryExpiresAt: string | null };
export type MfaSecurity = {
  factorState: 'ACTIVE';
  recoveryCodesRemaining: number;
  freshUntil: string | null;
  freshnessPolicy: FreshnessPolicy;
};
export function parseMfaSecurity(value: unknown): MfaSecurity {
  const summary = record(value);
  if (summary.factorState !== 'ACTIVE'
    || !Number.isInteger(summary.recoveryCodesRemaining)
    || Number(summary.recoveryCodesRemaining) < 0
    || Number(summary.recoveryCodesRemaining) > 10
    || !(summary.freshUntil === null || date(summary.freshUntil))) {
    throw new Error('Invalid MFA response');
  }
  return { ...summary, freshnessPolicy: parseFreshnessPolicy(summary) } as MfaSecurity;
}

export type MfaView = {
  busy: boolean;
  message: string;
  enrollment: Enrollment | null;
  codes: string[] | null;
  status: MfaStatus | null;
  security: MfaSecurity | null;
  recoveryExpiresAt: string | null
};
export type MfaAction = 'enrollment/start' | 'enrollment/confirm' | 'enrollment/cancel' | 'verify' | 'reauth' | 'recovery-codes/rotate' | 'recover' | 'recover-offline';
const empty = (): MfaView => ({
  busy: false,
  message: '',
  enrollment: null,
  codes: null,
  status: null,
  security: null,
  recoveryExpiresAt: null
});
export function needsMfa(auth: AuthState | null): boolean {
  return auth?.access !== 'PASSWORD_CHANGE_ONLY' && !!auth?.mfa.required && (!auth.mfa.verified || auth.assurance === 'RECOVERY_ONLY');
}
export function mfaMessage(error: unknown): string {
  if (error instanceof AuthError) {
    const messages: Record<string, string> = {
      MFA_INVALID: '인증 번호·복구 정보 또는 비밀번호를 확인해 주세요.',
      MFA_REQUIRED: '인증 앱 추가 인증이 필요합니다.',
      MFA_FRESH_REQUIRED: '중요 작업을 위해 비밀번호와 새 인증 번호로 다시 인증해 주세요.',
      MFA_RECOVERY_RESTRICTED: '복구 중에는 새 인증 기기 등록만 가능합니다. 복구 기한이 지났다면 복구 절차를 다시 시작해 주세요.',
      MFA_STATE_CONFLICT: '인증 상태가 바뀌었습니다. 상태를 다시 확인하고 직접 시도해 주세요.',
      MFA_ENROLLMENT_EXPIRED: '등록 요청이 만료되었거나 더 이상 유효하지 않습니다. 비밀번호를 확인해 새로 시작해 주세요.',
      CSRF_INVALID: '인증 요청을 확인하지 못했습니다. 상태를 다시 준비한 뒤 직접 제출해 주세요.',
      VALIDATION_FAILED: '비밀번호와 인증 번호 또는 복구 입력 형식을 확인해 주세요.',
    };
    if (error.code === 'AUTH_RATE_LIMITED') return error.retryAfter ? `인증 시도가 많습니다. ${error.retryAfter}초 후 직접 다시 시도해 주세요.` : '인증 시도가 많습니다. 잠시 후 직접 다시 시도해 주세요.';
    return messages[error.code] ?? authMessage(error);
  }
  return '인증 요청 결과를 확인하지 못했습니다. 자동으로 다시 제출하지 않습니다. 상태를 확인한 뒤 직접 다시 시도해 주세요.';
}
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid MFA response');
  return value as Record<string, unknown>;
}
function date(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}
function factor(value: unknown): value is FactorState {
  return value === 'NONE' || value === 'ACTIVE' || value === 'RECOVERY_REQUIRED';
}
function codes(value: unknown): string[] {
  if (!Array.isArray(value) || value.length !== 10
    || value.some((item) => typeof item !== 'string' || item.length < 8 || item.length > 200)) throw new Error('Invalid MFA response');
  return value;
}
export function parseEnrollment(value: unknown): Enrollment {
  const body = record(value);
  if (typeof body.enrollmentId !== 'string' || !body.enrollmentId || !date(body.expiresAt)
    || typeof body.secret !== 'string'
    || !/^[A-Z2-7]{16,128}$/.test(body.secret)
    || typeof body.otpauthUri !== 'string'
    || !body.otpauthUri.startsWith('otpauth://totp/')
    || typeof body.qrDataUrl !== 'string'
    || body.qrDataUrl.length > 300_000
    || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(body.qrDataUrl)) throw new Error('Invalid MFA response');
  return body as Enrollment;
}
export class MfaController {
  private view: MfaView = empty();
  private listeners = new Set<() => void>();
  private generation = 0;
  private request: AbortController | null = null;
  private applying = false;
  private session: SessionController;
  private transport: AuthTransport;
  private unsubscribe: () => void;
  constructor(session: SessionController, transport: AuthTransport = fetch) {
    this.session = session;
    this.transport = transport;
    this.unsubscribe = session.subscribe(() => {
      if (!this.applying) this.clear();
    });
  }
  getSnapshot = () => this.view;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private update(value: MfaView) {
    this.view = value;
    this.listeners.forEach((listener) => listener());
  }
  clear() {
    ++this.generation;
    this.request?.abort();
    this.request = null;
    this.update(empty());
  }
  clearEnrollment() {
    ++this.generation;
    this.request?.abort();
    this.request = null;
    this.update({ ...this.view, busy: false, enrollment: null });
  }
  clearCodes() {
    this.update({ ...this.view, codes: null });
  }
  dispose() {
    this.clear();
    this.unsubscribe();
  }
  private allowed() {
    const view = this.session.getSnapshot();
    return !view.busy && !view.logoutUncertain && view.auth?.access !== 'PASSWORD_CHANGE_ONLY'
      && view.auth?.user?.role === 'SUPER_ADMIN'
      && view.auth.user.status === 'ACTIVE'
      ? view.auth
      : null;
  }
  private begin() {
    this.request?.abort();
    this.request = new AbortController();
    return { generation: ++this.generation, signal: this.request.signal };
  }
  async read() {
    const auth = this.allowed();
    if (!auth || this.view.busy) return;
    const run = this.begin();
    this.update({ ...this.view, busy: true, message: '' });
    try {
      const response = await authResponse(this.transport, 'mfa/status', { signal: run.signal });
      const body = record(await response.json());
      if (!factor(body.factorState) || typeof body.enrollmentRequired !== 'boolean'
        || !(body.recoveryExpiresAt === null || date(body.recoveryExpiresAt))) throw new Error('Invalid MFA response');
      let security: MfaSecurity | null = null;
      if (auth.mfa.verified && ['PASSWORD_TOTP', 'GOOGLE_TOTP'].includes(auth.assurance)) {
        const summary = record(await (await authResponse(this.transport, 'mfa/security', { signal: run.signal })).json());
        security = parseMfaSecurity(summary);
      }
      if (run.generation === this.generation) this.update({
        ...this.view,
        busy: false,
        status: body as MfaStatus,
        security,
        recoveryExpiresAt: body.recoveryExpiresAt as string | null
      });
    } catch (error) {
      if (run.generation !== this.generation) return;
      const message = mfaMessage(error);
      if (error instanceof AuthError && (error.status === 401 || error.code === 'CSRF_INVALID')) await this.session.refresh(true);
      this.update({ ...this.view, busy: false, message });
    }
  }
  async action(action: MfaAction, input?: Record<string, string>): Promise<boolean> {
    const auth = this.allowed();
    if (!auth || this.view.busy) return false;
    const run = this.begin();
    this.update({ ...this.view, busy: true, message: '', codes: null });
    try {
      const response = await authResponse(
        this.transport,
        `mfa/${action}`,
        {
          method: 'POST',
          signal: run.signal,
          headers: { 'X-CSRF-Token': auth.csrfToken, ...(input ? { 'Content-Type': 'application/json' } : {}) },
          ...(input ? { body: JSON.stringify(input) } : {})
        }
      );
      if (action === 'enrollment/cancel') {
        if (run.generation !== this.generation) return false;
        if (response.status !== 204) throw new Error('Invalid MFA response');
        this.update({ ...this.view, busy: false, enrollment: null });
        return true;
      }
      const body = record(await response.json());
      if (run.generation !== this.generation) return false;
      if (action === 'enrollment/start') {
        const enrollment = parseEnrollment(body);
        this.update({ ...this.view, busy: false, enrollment });
        return true;
      }
      let recoveryCodes: string[] | null = null;
      if (action === 'enrollment/confirm' || action === 'recovery-codes/rotate') recoveryCodes = codes(body.recoveryCodes);
      if (action !== 'recovery-codes/rotate') {
        const nextAuth = parseAuth(body.auth);
        if ((action === 'recover' || action === 'recover-offline')
          && (!date(body.recoveryExpiresAt) || nextAuth.assurance !== 'RECOVERY_ONLY')) throw new Error('Invalid MFA response');
        this.applying = true;
        try {
          this.session.acceptAuth(nextAuth);
        } finally {
          this.applying = false;
        }
      }
      this.update({
        ...empty(),
        codes: recoveryCodes,
        recoveryExpiresAt: date(body.recoveryExpiresAt) ? body.recoveryExpiresAt : null
      });
      return true;
    } catch (error) {
      if (run.generation !== this.generation) return false;
      const message = mfaMessage(error);
      this.update({
        ...this.view,
        busy: false,
        message,
        enrollment: action === 'enrollment/confirm' ? null : this.view.enrollment
      });
      if (error instanceof AuthError
        && (error.status === 401 || error.code === 'CSRF_INVALID' || error.code === 'MFA_STATE_CONFLICT')) {
        await this.session.refresh(true);
        this.update({ ...this.view, message });
      }
      return false;
    }
  }
}
