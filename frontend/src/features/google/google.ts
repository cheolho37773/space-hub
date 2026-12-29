import { AuthError, authResponse, parseAuth } from '../auth/session.ts';
import type { AuthState, AuthTransport, SessionController } from '../auth/session.ts';

export type GoogleProfile = { email: string | null; emailReadOnly: boolean; expiresAt: string };
export type GoogleFields = { name: string; email: string; department: string };
export type GoogleView = {
  enabled: boolean | null;
  providerMessage: string;
  busy: boolean;
  message: string;
  profile: GoogleProfile | null;
};
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid Google response');
  return value as Record<string, unknown>;
}
export function googleProfile(value: unknown): GoogleProfile {
  const body = record(value);
  const profile = record(body.profile);
  if (typeof profile.emailReadOnly !== 'boolean'
    || !(profile.email === null || (typeof profile.email === 'string' && profile.email.length > 0 && profile.email.length <= 254))
    || (profile.emailReadOnly && profile.email === null)
    || typeof body.expiresAt !== 'string' || !Number.isFinite(Date.parse(body.expiresAt))) {
    throw new Error('Invalid Google profile');
  }
  return { email: profile.email as string | null, emailReadOnly: profile.emailReadOnly, expiresAt: body.expiresAt };
}
export function googleAuthorizationUrl(value: unknown): string {
  const body = record(value);
  if (typeof body.authorizationUrl !== 'string') throw new Error('Invalid Google destination');
  const url = new URL(body.authorizationUrl);
  if (url.origin !== 'https://accounts.google.com' || url.pathname !== '/o/oauth2/v2/auth'
    || url.username || url.password || url.hash) throw new Error('Invalid Google destination');
  return url.href;
}
export function googleProfileError(fields: GoogleFields): string | null {
  if (!fields.name.trim() || fields.name.trim().length > 100
    || /[\u0000-\u001f\u007f-\u009f]/u.test(fields.name)) return '이름은 공백을 제외한 1~100자로 입력해 주세요.';
  if (!fields.email.trim() || fields.email.trim().length > 254) return '254자 이내의 이메일을 입력해 주세요.';
  if (fields.department.trim().length > 100 || /[\u0000-\u001f\u007f-\u009f]/u.test(fields.department)) {
    return '선택 부서는 100자 이내로 입력해 주세요.';
  }
  return null;
}
export function googleMessage(error: unknown): string {
  if (error instanceof AuthError) {
    const messages: Record<string, string> = {
      OAUTH_NOT_CONFIGURED: 'Google 로그인은 준비 중입니다. 이메일과 비밀번호로 로그인해 주세요.',
      OAUTH_PROVIDER_UNAVAILABLE: 'Google 인증을 확인할 수 없습니다. 잠시 후 직접 다시 시작해 주세요.',
      OAUTH_FLOW_INVALID: 'Google 인증 흐름을 확인할 수 없습니다. 직접 다시 시작해 주세요.',
      OAUTH_EXPIRED: 'Google 인증 시간이 만료되었습니다. 직접 다시 시작해 주세요.',
      OAUTH_RESTART_REQUIRED: '로그인 상태가 바뀌었습니다. 현재 상태를 확인하고 직접 다시 시작해 주세요.',
      OAUTH_LOGIN_METHOD_UNSUPPORTED: '이 계정은 Google 로그인을 사용할 수 없습니다. 기존 로그인 방법을 이용해 주세요.',
      SIGNUP_NOT_ALLOWED: '현재 로그인 중인 계정을 유지합니다. 상태를 확인한 후 직접 다시 시작해 주세요.',
      SIGNIN_NOT_ALLOWED: '현재 로그인 중인 계정을 유지합니다. 계정을 자동으로 바꾸지 않습니다.',
      SIGNUP_UNAVAILABLE: '이 정보로 Google 가입을 진행할 수 없습니다. 기존 이메일·비밀번호 로그인을 확인하세요. 기존 방식으로 로그인한 뒤 로그인 수단 관리에서 연결해 주세요.',
      MEMBER_UNAVAILABLE: '현재 이 계정으로 서비스를 이용할 수 없습니다.',
      AUTH_RATE_LIMITED: 'Google 인증 시도가 많습니다. 잠시 후 직접 다시 시작해 주세요.',
      VALIDATION_FAILED: '이름·이메일·선택 부서 입력을 확인해 주세요.',
    };
    return messages[error.code] ?? 'Google 요청을 처리할 수 없습니다. 현재 상태를 확인하고 직접 다시 시작해 주세요.';
  }
  return 'Google 요청 결과를 확인하지 못했습니다. 자동으로 다시 제출하지 않습니다. 로그인 상태를 확인하거나 직접 다시 시작해 주세요.';
}

export class GoogleController {
  private view: GoogleView = { enabled: null, providerMessage: '', busy: false, message: '', profile: null };
  private listeners = new Set<() => void>();
  private generation = 0;
  private action: string | null = null;
  private request: AbortController | null = null;
  private providerRequest: AbortController | null = null;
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

  private update(value: GoogleView) {
    this.view = value;
    this.listeners.forEach((listener) => listener());
  }

  clear() {
    ++this.generation;
    this.request?.abort();
    this.request = null;
    this.action = null;
    this.update({ ...this.view, busy: false, message: '', profile: null });
  }

  dispose() {
    this.clear();
    this.providerRequest?.abort();
    this.unsubscribe();
  }

  async providers() {
    if (this.providerRequest) return;
    const request = new AbortController();
    this.providerRequest = request;
    try {
      const body = record(await (await authResponse(this.transport, 'providers', { signal: request.signal })).json());
      const google = record(body.google);
      if (typeof google.enabled !== 'boolean') throw new Error('Invalid provider response');
      if (!request.signal.aborted) this.update({ ...this.view, enabled: google.enabled, providerMessage: '' });
    } catch {
      if (!request.signal.aborted) this.update({ ...this.view, enabled: null, providerMessage: 'Google 로그인 준비 상태를 확인할 수 없습니다.' });
    }
  }

  private async post(path: string, body: unknown = {}): Promise<{ body: unknown; status: number; generation: number } | null> {
    const session = this.session.getSnapshot();
    if (this.view.busy || session.busy || !session.ready || session.logoutUncertain
      || session.auth?.access !== 'ANONYMOUS') return null;
    const run = ++this.generation;
    this.request?.abort();
    this.request = new AbortController();
    this.action = path;
    this.update({ ...this.view, busy: true, message: '' });
    try {
      const response = await authResponse(this.transport, `google/${path}`, {
        method: 'POST', signal: this.request.signal,
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.auth.csrfToken },
        body: JSON.stringify(body),
      });
      const result = response.status === 204 ? null : await response.json() as unknown;
      if (run !== this.generation) return null;
      return { body: result, status: response.status, generation: run };
    } catch (error) {
      if (run !== this.generation) return null;
      this.update({
        ...this.view, busy: false, message: googleMessage(error),
        profile: path === 'signup' && (!(error instanceof AuthError) || error.status >= 500) ? null : this.view.profile,
      });
      if (error instanceof AuthError && (error.status === 401 || error.code === 'CSRF_INVALID')) await this.session.refresh(true);
      return null;
    }
  }

  async start(): Promise<string | null> {
    if (this.view.enabled !== true) return null;
    const result = await this.post('start');
    if (!result || result.generation !== this.generation) return null;
    try {
      if (result.status !== 200) throw new Error('Invalid Google start');
      return googleAuthorizationUrl(result.body);
    } catch (error) {
      this.update({ ...this.view, busy: false, message: googleMessage(error) });
      return null;
    }
  }

  async finish(): Promise<AuthState | GoogleProfile | null> {
    const result = await this.post('finish');
    if (!result || result.generation !== this.generation) return null;
    try {
      if (result.status !== 200) throw new Error('Invalid Google finish');
      const body = record(result.body);
      if (body.nextAction === 'COMPLETE_PROFILE') {
        const profile = googleProfile(body);
        this.update({ ...this.view, busy: false, profile });
        return profile;
      }
      if (body.nextAction !== 'SIGNED_IN') throw new Error('Invalid Google finish');
      const auth = parseAuth(body.auth);
      if (!auth.user || auth.authenticationMethod !== 'GOOGLE') throw new Error('Invalid Google session');
      this.session.acceptAuth(auth);
      return auth;
    } catch (error) {
      this.update({ ...this.view, busy: false, message: googleMessage(error) });
      return null;
    }
  }

  async signup(fields: GoogleFields): Promise<AuthState | null> {
    const profile = this.view.profile;
    if (!profile || Date.parse(profile.expiresAt) <= Date.now() || googleProfileError(fields)) return null;
    const result = await this.post('signup', {
      name: fields.name.trim(), email: fields.email.trim(),
      ...(fields.department.trim() ? { department: fields.department.trim() } : {}),
    });
    if (!result || result.generation !== this.generation) return null;
    try {
      const body = record(result.body);
      const auth = parseAuth(body.auth);
      if (result.status !== 201 || body.nextAction !== 'PENDING' || auth.access !== 'SELF_ONLY'
        || auth.user?.status !== 'PENDING' || auth.authenticationMethod !== 'GOOGLE') throw new Error('Invalid Google signup');
      this.session.acceptAuth(auth);
      return auth;
    } catch (error) {
      this.update({ ...this.view, busy: false, message: googleMessage(error) });
      return null;
    }
  }

  async cancel(): Promise<boolean> {
    if (this.view.busy && this.action === 'cancel') return false;
    if (this.view.busy) this.clear();
    const result = await this.post('cancel');
    if (!result || result.generation !== this.generation) return false;
    if (result.status !== 204) {
      this.update({ ...this.view, busy: false, message: '취소를 확인하지 못했습니다. 로그인 상태를 확인해 주세요.' });
      return false;
    }
    this.clear();
    return true;
  }
}
