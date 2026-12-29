import { AuthError, authMessage, authResponse } from '../auth/session.ts';
import type { AuthState, AuthTransport, SessionController } from '../auth/session.ts';
import { isFresh } from '../membership/review.ts';

export type PasswordFields = {
  currentPassword: string;
  newPassword: string;
  newPasswordConfirmation: string;
};

export function passwordError(fields: PasswordFields): string | null {
  const count = [...fields.newPassword].length;
  if (!fields.currentPassword) return '현재 비밀번호를 입력해 주세요.';
  if (count < 15 || count > 128 || new TextEncoder().encode(fields.newPassword).length > 1024
    || /[\u0000\uD800-\uDFFF]/u.test(fields.newPassword)) {
    return '새 비밀번호는 유니코드 문자 기준 15~128자, 1024바이트 이내로 입력해 주세요.';
  }
  if (fields.currentPassword === fields.newPassword) return '현재 비밀번호와 다른 새 비밀번호를 입력해 주세요.';
  if (fields.newPassword !== fields.newPasswordConfirmation) return '새 비밀번호 확인이 일치하지 않습니다.';
  return null;
}

export function canChangePassword(auth: AuthState | null): boolean {
  return !!auth?.user && auth.loginMethods.password && auth.assurance !== 'RECOVERY_ONLY'
    && (auth.access === 'PASSWORD_CHANGE_ONLY' || auth.user.role !== 'SUPER_ADMIN' || isFresh(auth));
}

export function passwordMessage(error: unknown): string {
  if (error instanceof AuthError) {
    const messages: Record<string, string> = {
      INVALID_CREDENTIALS: '현재 비밀번호가 올바르지 않습니다. 다시 입력해 주세요.',
      PASSWORD_POLICY_FAILED: '새 비밀번호는 15~128자로 입력하고 흔한 비밀번호는 피해주세요. 현재 비밀번호와 달라야 합니다.',
      PASSWORD_CONFIRMATION_MISMATCH: '새 비밀번호 확인이 일치하지 않습니다.',
      VALIDATION_FAILED: '입력한 값과 필수 항목을 확인해 주세요.',
      MFA_FRESH_REQUIRED: '추가 인증의 유효 상태를 확인해야 합니다. 계정 보안에서 확인한 뒤 직접 다시 시도해 주세요.',
      MFA_RECOVERY_RESTRICTED: '복구 전용 세션에서는 비밀번호를 변경할 수 없습니다. 인증 기기 복구를 먼저 완료해 주세요.',
      PASSWORD_CHANGE_REQUIRED: '임시 비밀번호로 로그인했습니다. 비밀번호 최초 변경을 먼저 완료해 주세요.',
      RESET_REQUEST_CONFLICT: '요청 상태가 바뀌었습니다. 최신 상태를 확인하고 직접 다시 결정해 주세요.',
      RESET_ALREADY_PROCESSED: '이미 처리된 작업입니다. 임시 비밀번호는 다시 표시되지 않습니다. 최신 상태를 확인해 주세요.',
      SELF_RESET_FORBIDDEN: '본인의 비밀번호 초기화 요청은 처리할 수 없습니다. 다른 운영자에게 요청해 주세요.',
      RESET_TARGET_UNAVAILABLE: '현재 이 계정의 요청을 처리할 수 없습니다. 최신 상태를 확인해 주세요.',
      RESET_REQUEST_NOT_FOUND: '초기화 요청을 찾을 수 없습니다. 목록을 새로 확인해 주세요.',
    };
    return messages[error.code] ?? authMessage(error);
  }
  return '결과를 확인하지 못했습니다. 자동으로 다시 제출하지 않습니다. 최신 상태를 확인하고 직접 다시 시도해 주세요.';
}

export class PasswordController {
  private view = { busy: false, message: '', accepted: false };
  private listeners = new Set<() => void>();
  private request: AbortController | null = null;
  private generation = 0;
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

  private update(view: typeof this.view) {
    this.view = view;
    this.listeners.forEach((listener) => listener());
  }

  clear() {
    ++this.generation;
    this.request?.abort();
    this.request = null;
    this.update({ busy: false, message: '', accepted: false });
  }

  dispose() {
    this.clear();
    this.unsubscribe();
  }

  async submit(kind: 'request' | 'change', value: string | PasswordFields): Promise<boolean> {
    const state = this.session.getSnapshot();
    if (this.view.busy || state.busy || !state.ready || state.logoutUncertain || !state.auth
      || (kind === 'change' && (!canChangePassword(state.auth) || typeof value === 'string' || passwordError(value)))) return false;
    const csrf = state.auth.csrfToken;
    const run = ++this.generation;
    this.request = new AbortController();
    this.update({ busy: true, message: '', accepted: false });

    try {
      const response = await authResponse(this.transport, kind === 'request' ? 'password-reset-requests' : 'password/change', {
        method: 'POST',
        signal: this.request.signal,
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
        body: JSON.stringify(kind === 'request' ? { email: String(value).trim() } : value),
      });
      const body: unknown = await response.json();
      if (run !== this.generation) return false;
      if (!body || typeof body !== 'object'
        || (kind === 'request' ? response.status !== 202 || !('accepted' in body) || body.accepted !== true
          : !('changed' in body) || body.changed !== true || !('nextAction' in body) || body.nextAction !== 'LOGIN')) {
        throw new Error('Invalid password response');
      }
      if (kind === 'request') {
        this.update({ busy: false, message: '', accepted: true });
      } else {
        await this.session.refreshAfterAccountChange('비밀번호를 변경했습니다. 모든 세션이 종료되었습니다. 새 비밀번호로 다시 로그인해 주세요.');
      }
      return true;
    } catch (error) {
      if (run !== this.generation) return false;
      const message = passwordMessage(error);
      if (error instanceof AuthError && ((error.status === 401 && error.code !== 'INVALID_CREDENTIALS')
        || error.code === 'CSRF_INVALID' || error.code === 'PASSWORD_CHANGE_REQUIRED')) {
        await this.session.refresh(true);
        this.update({ busy: false, accepted: false, message });
      } else {
        this.update({ busy: false, accepted: false, message });
      }
      return false;
    }
  }
}
