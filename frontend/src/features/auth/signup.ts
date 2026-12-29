import { AuthError, SessionController, authMessage, authResponse } from './session.ts';
import type { AuthTransport } from './session.ts';
export const SIGNUP_NOTICE_VERSION = 'local-signup-v1';
export type SignupFields = { email: string; name: string; department: string; password: string; confirmation: string };
export type SignupErrors = Partial<Record<keyof SignupFields, string>>;
export function validateSignup(fields: SignupFields): SignupErrors {
  const errors: SignupErrors = {};
  if (!fields.email.trim() || fields.email.length > 254) errors.email = '254자 이내의 이메일을 입력해 주세요.';
  if (!fields.name.trim() || fields.name.trim().length > 100 || /[\u0000-\u001f\u007f-\u009f]/u.test(fields.name)) errors.name = '이름은 공백을 제외한 1~100자로 입력해 주세요.';
  if (fields.department.trim()
    && (fields.department.trim().length > 100 || /[\u0000-\u001f\u007f-\u009f]/u.test(fields.department))) errors.department = '부서는 100자 이내로 입력해 주세요.';
  const count = [...fields.password].length;
  if (count < 15 || count > 128 || /[\u0000\uD800-\uDFFF]/u.test(fields.password)) errors.password = '비밀번호는 유니코드 문자 기준 15~128자로 입력해 주세요.';
  if (fields.password !== fields.confirmation) errors.confirmation = '비밀번호 확인이 일치하지 않습니다.';
  return errors;
}
export function signupMessage(error: unknown): string {
  if (error instanceof AuthError) {
    const messages: Record<string, string> = {
      VALIDATION_FAILED: '이메일, 이름, 선택 부서와 비밀번호 입력을 확인해 주세요.',
      PASSWORD_POLICY_FAILED: '비밀번호는 15~128자로 입력하고 흔한 비밀번호는 피해주세요. 공백과 유니코드를 사용할 수 있습니다.',
      NOTICE_VERSION_MISMATCH: '가입 안내 버전을 확인할 수 없습니다. 페이지를 새로고침해 주세요.',
      SIGNUP_UNAVAILABLE: '이 정보로 가입 신청을 진행할 수 없습니다. 이미 신청했다면 로그인을 시도해 주세요.',
      SIGNUP_NOT_ALLOWED: '로그인 중에는 새 계정 가입을 신청할 수 없습니다. 현재 계정 상태를 확인해 주세요.',
      PAYLOAD_TOO_LARGE: '입력한 정보의 크기를 줄여 다시 시도해 주세요.',
      CSRF_INVALID: '가입 요청을 확인하지 못했습니다. 로그인 상태를 다시 준비한 후 직접 다시 제출해 주세요.',
    };
    if (error.code === 'AUTH_RATE_LIMITED') return error.retryAfter ? `가입 시도가 많습니다. ${error.retryAfter}초 후 직접 다시 시도해 주세요.` : '가입 시도가 많습니다. 잠시 후 직접 다시 시도해 주세요.';
    return messages[error.code] ?? authMessage(error);
  }
  return '가입 신청 결과를 확인하지 못했습니다. 자동으로 다시 제출하지 않습니다. 이미 접수됐을 수 있으니 로그인을 시도하거나 연결을 확인하고 직접 다시 시도해 주세요.';
}
export type SignupView = { busy: boolean; message: string };
/** Owns only transient request state; submitted credentials never become view data. */
export class SignupController {
  private view: SignupView = { busy: false, message: '' };
  private listeners = new Set<() => void>();
  private request: AbortController | null = null;
  private generation = 0;
  private unsubscribe: () => void;
  private session: SessionController;
  private transport: AuthTransport;
  constructor(session: SessionController, transport: AuthTransport = fetch) {
    this.session = session;
    this.transport = transport;
    this.unsubscribe = session.subscribe(() => this.cancel());
  }
  getSnapshot = () => this.view;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private update(view: SignupView) {
    this.view = view;
    this.listeners.forEach((listener) => listener());
  }
  cancel() {
    ++this.generation;
    this.request?.abort();
    this.request = null;
    this.update({
      busy: false,
      message: this.view.busy ? '로그인 상태가 바뀌어 가입 요청 확인을 중단했습니다. 이미 접수됐을 수 있으니 로그인으로 상태를 확인해 주세요.' : this.view.message
    });
  }
  dispose() {
    this.cancel();
    this.unsubscribe();
  }
  async submit(fields: SignupFields): Promise<boolean> {
    const state = this.session.getSnapshot();
    if (this.view.busy || !state.ready || state.busy || state.logoutUncertain || state.auth?.access !== 'ANONYMOUS'
      || !state.auth.csrfToken) return false;
    if (Object.keys(validateSignup(fields)).length) return false;
    this.request = new AbortController();
    const generation = ++this.generation;
    this.update({ busy: true, message: '' });
    try {
      const response = await authResponse(
        this.transport,
        'signup',
        {
          method: 'POST',
          signal: this.request.signal,
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': state.auth.csrfToken },
          body: JSON.stringify({
            email: fields.email.trim(),
            password: fields.password,
            name: fields.name.trim(),
            ...(fields.department.trim() ? { department: fields.department.trim() } : {}),
            noticeVersion: SIGNUP_NOTICE_VERSION
          }),
        }
      );
      const body: unknown = await response.json();
      if (generation !== this.generation) return false;
      if (response.status !== 201 || !body || typeof body !== 'object' || !('status' in body)
        || body.status !== 'PENDING'
        || !('nextAction' in body)
        || body.nextAction !== 'LOGIN') throw new Error('Invalid signup response');
      this.request = null;
      this.update({ busy: false, message: '' });
      return true;
    } catch (error) {
      if (generation !== this.generation) return false;
      this.request = null;
      this.update({ busy: false, message: signupMessage(error) });
      if (error instanceof AuthError
        && (error.status === 401 || error.code === 'CSRF_INVALID' || error.code === 'SIGNUP_NOT_ALLOWED')) await this.session.refresh(true);
      return false;
    }
  }
}
