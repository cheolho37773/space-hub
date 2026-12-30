export type FreshnessPolicy = 'RECENT' | 'DEV_SESSION' | 'DEMO_SESSION';

export type AuthState = {
  user: null | {
    id: string;
    email: string;
    name: string;
    status: 'ACTIVE' | 'PENDING' | 'REJECTED';
    role: 'MEMBER' | 'SUPER_ADMIN'
  };
  session: null | { absoluteExpiresAt: string; idleExpiresAt: string };
  access: 'ANONYMOUS' | 'SELF_ONLY' | 'MEMBER' | 'PASSWORD_CHANGE_ONLY';
  passwordChangeRequired: boolean;
  passwordChangeExpiresAt: string | null;
  authenticationMethod: null | 'PASSWORD' | 'GOOGLE';
  loginMethods: { password: boolean; google: boolean };
  assurance: 'NONE' | 'PASSWORD_ONLY' | 'PASSWORD_TOTP' | 'RECOVERY_ONLY' | 'GOOGLE_ONLY' | 'GOOGLE_TOTP';
  mfa: {
    required: boolean;
    factorState: 'NONE' | 'ACTIVE' | 'RECOVERY_REQUIRED';
    verified: boolean;
    freshUntil: string | null;
    freshnessPolicy: FreshnessPolicy;
  };
  csrfToken: string;
  // Present only on the guest demo service.
  demo?: { nextResetAt: string };
};
export type AuthView = { auth: AuthState | null; busy: boolean; ready: boolean; message: string; logoutUncertain: boolean };
export class AuthError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfter?: number;
  constructor(status: number, code: string, retryAfter?: number) {
    super('Authentication request failed');
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}
const messages: Record<string, string> = {
  INVALID_CREDENTIALS: '이메일 또는 비밀번호를 확인해 주세요.',
  MEMBER_UNAVAILABLE: '현재 이 계정으로 서비스를 이용할 수 없습니다.',
  VALIDATION_FAILED: '이메일과 비밀번호 입력을 확인해 주세요.',
  INVALID_JSON: '입력을 확인한 뒤 다시 시도해 주세요.',
  SESSION_REQUIRED: '로그인이 필요합니다. 다시 로그인해 주세요.',
  SESSION_EXPIRED: '세션이 만료되었습니다. 다시 로그인해 주세요.',
  SESSION_INVALID: '세션을 확인할 수 없습니다. 다시 로그인해 주세요.',
  CSRF_INVALID: '로그인 상태를 다시 준비했습니다. 직접 다시 시도해 주세요.',
  ORIGIN_FORBIDDEN: '허용된 서비스 주소에서 다시 시도해 주세요.',
  FORBIDDEN: '이 작업을 수행할 권한이 없습니다.',
  DEMO_DISABLED: '체험판에서는 사용할 수 없습니다.',
  MFA_REQUIRED: '운영자 업무에는 추가 인증이 필요합니다.',
  SERVICE_NOT_READY: '인증 서비스에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.',
};
export function authMessage(error: unknown): string {
  if (error instanceof AuthError) {
    if (error.code === 'AUTH_RATE_LIMITED') return error.retryAfter
      ? `로그인 시도가 많습니다. ${error.retryAfter}초 후 직접 다시 시도해 주세요.`
      : '로그인 시도가 많습니다. 잠시 후 직접 다시 시도해 주세요.';
    return messages[error.code] ?? '요청을 처리할 수 없습니다. 잠시 후 다시 시도해 주세요.';
  }
  return '네트워크 연결을 확인하고 직접 다시 시도해 주세요.';
}
export function allowedReturnTo(value: string | null): string {
  return value === '/' || value === '/status'
    || value === '/admin/membership-applications' || value === '/admin/members'
    || value === '/admin/password-reset-requests' || value === '/account/password'
    ? value
    : '/';
}
export function parseFreshnessPolicy(value: object): FreshnessPolicy {
  if (!Object.hasOwn(value, 'freshnessPolicy')) return 'RECENT';

  const policy = (value as { freshnessPolicy: unknown }).freshnessPolicy;
  if (policy !== 'RECENT' && policy !== 'DEV_SESSION' && policy !== 'DEMO_SESSION') {
    throw new Error('Invalid MFA freshness policy');
  }
  return policy;
}

export function parseAuth(value: unknown): AuthState {
  if (!value || typeof value !== 'object') throw new Error('Invalid authentication response');
  let state = value as AuthState;
  if (typeof state.csrfToken !== 'string' || !state.csrfToken || state.csrfToken.length > 2048) throw new Error('Invalid authentication response');
  const methods = state.loginMethods;
  if (!methods || typeof methods !== 'object' || Array.isArray(methods)
    || typeof methods.password !== 'boolean' || typeof methods.google !== 'boolean'
    || ![null, 'PASSWORD', 'GOOGLE'].includes(state.authenticationMethod)) {
    throw new Error('Invalid authentication response');
  }
  if (Object.hasOwn(state, 'demo') && !(state.demo && typeof state.demo === 'object' && typeof state.demo.nextResetAt === 'string'
    && Number.isFinite(Date.parse(state.demo.nextResetAt)))) throw new Error('Invalid authentication response');
  const mfa = state.mfa;
  if (!mfa || typeof mfa !== 'object' || typeof mfa.required !== 'boolean' || typeof mfa.verified !== 'boolean'
    || !['NONE', 'ACTIVE', 'RECOVERY_REQUIRED'].includes(mfa.factorState)
    || !(mfa.freshUntil === null || (typeof mfa.freshUntil === 'string' && Number.isFinite(Date.parse(mfa.freshUntil))))) throw new Error('Invalid authentication response');
  const freshnessPolicy = parseFreshnessPolicy(mfa);
  const passwordChangeRequired = Object.hasOwn(state, 'passwordChangeRequired')
    ? state.passwordChangeRequired : false;
  const passwordChangeExpiresAt = Object.hasOwn(state, 'passwordChangeExpiresAt')
    ? state.passwordChangeExpiresAt : null;
  if (typeof passwordChangeRequired !== 'boolean'
    || !(passwordChangeExpiresAt === null
      || (typeof passwordChangeExpiresAt === 'string' && Number.isFinite(Date.parse(passwordChangeExpiresAt))))
    || (passwordChangeRequired !== (state.access === 'PASSWORD_CHANGE_ONLY'))
    || (passwordChangeRequired !== (passwordChangeExpiresAt !== null))) {
    throw new Error('Invalid authentication response');
  }
  state = { ...state, passwordChangeRequired, passwordChangeExpiresAt, mfa: { ...mfa, freshnessPolicy } };

  if (state.access === 'ANONYMOUS' && state.user === null && state.session === null && state.assurance === 'NONE'
    && state.authenticationMethod === null && !methods.password && !methods.google
    && !mfa.required
    && !mfa.verified
    && mfa.freshUntil === null) return state;
  const user = state.user;
  const session = state.session;
  if (!user || !session || typeof user.id !== 'string' || typeof user.email !== 'string'
    || typeof user.name !== 'string'
    || !['MEMBER', 'SUPER_ADMIN'].includes(user.role)
    || !['PASSWORD_ONLY', 'PASSWORD_TOTP', 'RECOVERY_ONLY', 'GOOGLE_ONLY', 'GOOGLE_TOTP'].includes(state.assurance)
    || !Number.isFinite(Date.parse(session.absoluteExpiresAt))
    || !Number.isFinite(Date.parse(session.idleExpiresAt))
    || !((state.access === 'MEMBER' && user.status === 'ACTIVE')
      || (state.access === 'SELF_ONLY' && ['PENDING', 'REJECTED'].includes(user.status))
      || (state.access === 'PASSWORD_CHANGE_ONLY' && ['ACTIVE', 'PENDING', 'REJECTED'].includes(user.status)))) {
    throw new Error('Invalid authentication response');
  }
  if (state.authenticationMethod === null
    || (state.authenticationMethod === 'PASSWORD' && (!methods.password
      || ['GOOGLE_ONLY', 'GOOGLE_TOTP'].includes(state.assurance)))
    || (state.authenticationMethod === 'GOOGLE' && (!methods.google || passwordChangeRequired
      || !['GOOGLE_ONLY', 'GOOGLE_TOTP', 'RECOVERY_ONLY'].includes(state.assurance)
      || (user.role === 'SUPER_ADMIN' && !methods.password)
      || (user.role === 'MEMBER' && (state.assurance !== 'GOOGLE_ONLY' || mfa.required
        || mfa.verified || mfa.factorState !== 'NONE' || mfa.freshUntil !== null))))) {
    throw new Error('Invalid authentication response');
  }
  if (passwordChangeRequired && (state.assurance !== 'PASSWORD_ONLY' || mfa.verified
    || mfa.freshUntil !== null
    || Date.parse(session.absoluteExpiresAt) > Date.parse(passwordChangeExpiresAt!)
    || Date.parse(session.idleExpiresAt) > Date.parse(session.absoluteExpiresAt))) {
    throw new Error('Invalid authentication response');
  }
  const admin = user.role === 'SUPER_ADMIN' && user.status === 'ACTIVE';
  if (mfa.required !== admin
    || (mfa.verified && (!admin || !['PASSWORD_TOTP', 'GOOGLE_TOTP'].includes(state.assurance)
      || mfa.factorState !== 'ACTIVE' || mfa.freshUntil === null))
    || (!mfa.verified && mfa.freshUntil !== null)
    || (mfa.verified && freshnessPolicy !== 'RECENT'
      && (mfa.freshUntil === null
        || Date.parse(mfa.freshUntil) !== Date.parse(session.absoluteExpiresAt)))
    || (['PASSWORD_TOTP', 'GOOGLE_TOTP'].includes(state.assurance) && !mfa.verified)
    || (state.assurance === 'RECOVERY_ONLY' && (!admin || mfa.verified || mfa.factorState !== 'RECOVERY_REQUIRED'))) throw new Error('Invalid authentication response');
  return state;
}
export type AuthTransport = (path: string, init: RequestInit) => Promise<Response>;
export async function authResponse(transport: AuthTransport, path: string, init: RequestInit): Promise<Response> {
  const response = await transport(
    `/api/auth/${path}`,
    {
      ...init,
      signal: init.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(12_000)]) : AbortSignal.timeout(12_000),
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error'
    }
  );
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const code = body && typeof body === 'object' && 'error' in body
      && body.error && typeof body.error === 'object'
      && 'code' in body.error
      && typeof body.error.code === 'string'
      ? body.error.code
      : 'UNKNOWN';
    const retry = response.headers.get('Retry-After');
    const seconds = retry && /^\d{1,6}$/.test(retry) ? Number(retry) : undefined;
    throw new AuthError(response.status, code, seconds);
  }
  return response;
}
export async function authRequest(transport: AuthTransport, path: string, init: RequestInit): Promise<AuthState | null> {
  const response = await authResponse(transport, path, init);
  if (path === 'logout' && response.status === 204) return null;
  const state = parseAuth(await response.json());
  if (path === 'login' && !state.user) throw new Error('Invalid authentication response');
  return state;
}

// The rolling idle deadline is metadata; every authentication boundary stays exact.
function authBoundary(state: AuthState): string {
  return JSON.stringify([
    state.user && [state.user.id, state.user.email, state.user.name, state.user.status, state.user.role],
    state.session?.absoluteExpiresAt, state.access, state.authenticationMethod,
    state.loginMethods.password, state.loginMethods.google,
    state.passwordChangeRequired, state.passwordChangeExpiresAt, state.assurance,
    state.mfa.required, state.mfa.factorState, state.mfa.verified,
    state.mfa.freshUntil, state.mfa.freshnessPolicy, state.csrfToken,
  ]);
}

// Keeps the demo look while entering, without showing the previous guest.
const anonymousDemo = (csrfToken: string): AuthState => ({
  user: null, session: null, access: 'ANONYMOUS', passwordChangeRequired: false, passwordChangeExpiresAt: null, authenticationMethod: null,
  loginMethods: { password: false, google: false }, assurance: 'NONE',
  mfa: { required: false, factorState: 'NONE', verified: false, freshUntil: null, freshnessPolicy: 'DEMO_SESSION' }, csrfToken
});
function demoMessage(error: unknown): string {
  if (error instanceof AuthError && error.status === 429) return '지금은 체험을 시작할 수 없습니다. 잠시 후 다시 눌러 주세요.';
  if (error instanceof AuthError && error.status === 503) return '체험 데이터를 초기화하고 있습니다. 잠시 후 다시 눌러 주세요.';
  return authMessage(error);
}

/** All authentication data is transient. Every replacement cancels older requests. */
export class SessionController {
  private view: AuthView = { auth: null, busy: false, ready: false, message: '', logoutUncertain: false };
  private listeners = new Set<() => void>();
  private generation = 0;
  private request: AbortController | null = null;
  private backgroundRequest: AbortController | null = null;
  private backgroundPromise: Promise<void> | null = null;
  private validatedIdleDeadline: number | null = null;
  private deadlineListeners = new Set<() => void>();
  private logoutToken: string | null = null;
  private transport: AuthTransport;
  private changed: () => void;
  constructor(transport: AuthTransport = fetch, changed: () => void = () => {}) {
    this.transport = transport;
    this.changed = changed;
  }
  acceptAuth(value: unknown) {
    const auth = parseAuth(value);
    this.begin();
    this.logoutToken = null;
    this.update({ auth, busy: false, ready: true, message: '', logoutUncertain: false });
    this.changed();
  }
  getSnapshot = () => this.view;
  getSessionDeadline = (): number | null => {
    const session = this.view.auth?.session;
    return session ? Math.min(Date.parse(session.absoluteExpiresAt),
      this.validatedIdleDeadline ?? Date.parse(session.idleExpiresAt)) : null;
  };
  subscribeDeadline = (listener: () => void) => {
    this.deadlineListeners.add(listener);
    return () => { this.deadlineListeners.delete(listener); };
  };
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private update(view: AuthView) {
    this.validatedIdleDeadline = null;
    this.view = view;
    this.listeners.forEach((listener) => listener());
  }
  private begin() {
    this.backgroundRequest?.abort();
    this.backgroundRequest = null;
    this.backgroundPromise = null;
    this.request?.abort();
    this.request = new AbortController();
    return { generation: ++this.generation, signal: this.request.signal };
  }
  dispose() {
    this.backgroundRequest?.abort();
    this.backgroundRequest = null;
    this.backgroundPromise = null;
    this.request?.abort();
    ++this.generation;
    this.logoutToken = null;
  }
  revalidateInBackground(): Promise<void> {
    if (this.backgroundPromise) return this.backgroundPromise;
    if (!this.view.ready || this.view.busy || this.view.logoutUncertain) return Promise.resolve();
    const previous = this.view.auth;
    const deadline = this.getSessionDeadline();
    if (!previous?.user || deadline === null || deadline <= Date.now()) return this.refresh();
    const generation = this.generation;
    const request = new AbortController();
    this.backgroundRequest = request;
    const work = (async () => {
      try {
        const auth = await authRequest(this.transport, 'session', { signal: request.signal });
        if (generation !== this.generation || request.signal.aborted) return;
        const idle = auth?.session ? Date.parse(auth.session.idleExpiresAt) : NaN;
        const absolute = auth?.session ? Date.parse(auth.session.absoluteExpiresAt) : NaN;
        if (auth?.user && (!Number.isFinite(idle) || !Number.isFinite(absolute)
          || idle <= Date.now() || absolute <= Date.now() || idle > absolute)) {
          throw new Error('Invalid authentication deadline');
        }
        if (auth?.user && authBoundary(previous) === authBoundary(auth)
          && idle > Date.now() && absolute > Date.now() && idle <= absolute) {
          this.validatedIdleDeadline = idle;
          this.deadlineListeners.forEach(listener => listener());
          return;
        }
        this.begin();
        this.logoutToken = null;
        this.update({ auth, busy: false, ready: true, message: '', logoutUncertain: false });
      } catch (error) {
        if (generation !== this.generation || request.signal.aborted) return;
        this.begin();
        this.logoutToken = null;
        this.update({ auth: null, busy: false, ready: false, message: authMessage(error), logoutUncertain: false });
      }
    })().finally(() => {
      if (this.backgroundRequest === request) {
        this.backgroundRequest = null;
        this.backgroundPromise = null;
      }
    });
    this.backgroundPromise = work;
    return work;
  }
  async refresh(force = false) {
    if (!force && (this.view.busy || this.view.logoutUncertain)) return;
    const run = this.begin();
    this.logoutToken = null;
    this.update({ auth: null, busy: true, ready: false, message: '', logoutUncertain: false });
    try {
      const auth = await authRequest(this.transport, 'session', { signal: run.signal });
      if (run.generation === this.generation) this.update({ auth, busy: false, ready: true, message: '', logoutUncertain: false });
    } catch (error) {
      if (run.generation === this.generation) this.update({ auth: null, busy: false, ready: false, message: authMessage(error), logoutUncertain: false });
    }
  }
  async refreshAfterAccountChange(message: string) {
    this.changed();
    const expected = this.generation + 1;
    await this.refresh(true);
    if (this.generation === expected) this.update({ ...this.view, message });
  }
  async login(email: string, password: string): Promise<AuthState | null> {
    if (this.view.busy || !this.view.auth?.csrfToken || this.view.logoutUncertain) return null;
    const csrf = this.view.auth.csrfToken;
    const run = this.begin();
    this.update({ auth: null, busy: true, ready: false, message: '', logoutUncertain: false });
    try {
      const auth = await authRequest(
        this.transport,
        'login',
        {
          method: 'POST',
          signal: run.signal,
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
          body: JSON.stringify({ email, password }),
        }
      );
      if (run.generation !== this.generation) return null;
      this.update({ auth, busy: false, ready: true, message: '', logoutUncertain: false });
      this.changed();
      return auth;
    } catch (error) {
      if (run.generation !== this.generation) return null;
      // Only the readonly bootstrap is retried; credentials are never replayed.
      const message = authMessage(error);
      await this.refresh(true);
      if (this.generation === run.generation + 1) this.update({ ...this.view, message });
      return null;
    }
  }
  // Guest entry and role change on the demo service. The previous guest session ends on the server.
  async enterDemo(role: 'MEMBER' | 'OPERATOR'): Promise<boolean> {
    if (this.view.busy || !this.view.auth?.demo || this.view.logoutUncertain) return false;
    const { csrfToken, demo } = this.view.auth;
    const run = this.begin();
    this.update({ auth: { ...anonymousDemo(csrfToken), demo }, busy: true, ready: false, message: '', logoutUncertain: false });
    try {
      // Called as a plain function: the browser's fetch refuses to run as a method of another object.
      const transport = this.transport;
      const response = await authResponse((_path, init) => transport('/api/demo/enter', init), '', {
        method: 'POST', signal: run.signal,
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }, body: JSON.stringify({ role })
      });
      const auth = parseAuth(await response.json());
      if (run.generation !== this.generation) return false;
      this.update({ auth, busy: false, ready: true, message: '', logoutUncertain: false });
      this.changed();
      return true;
    } catch (error) {
      if (run.generation !== this.generation) return false;
      const message = demoMessage(error);
      await this.refresh(true);
      if (this.generation === run.generation + 1 && this.view.ready) this.update({ ...this.view, message });
      return false;
    }
  }
  async logout() {
    if (this.view.busy) return;
    const csrf = this.logoutToken ?? this.view.auth?.csrfToken;
    const run = this.begin();
    this.logoutToken = csrf ?? null;
    this.update({ auth: null, busy: true, ready: false, message: '', logoutUncertain: false });
    try {
      await authRequest(this.transport, 'logout', { method: 'POST', signal: run.signal, headers: csrf ? { 'X-CSRF-Token': csrf } : {} });
      if (run.generation !== this.generation) return;
      this.logoutToken = null;
      this.changed();
      await this.refresh(true);
    } catch (error) {
      if (run.generation !== this.generation) return;
      if (error instanceof AuthError && error.status === 401) this.logoutToken = null;
      if (error instanceof AuthError && error.code === 'CSRF_INVALID') {
        // Refresh only the retry token, keeping personal data hidden until an explicit retry.
        try {
          const state = await authRequest(this.transport, 'session', { signal: run.signal });
          if (run.generation !== this.generation) return;
          this.logoutToken = state?.csrfToken ?? null;
        } catch { /* Remain unconfirmed; never replay the POST. */ }
      }
      this.update({
        auth: null,
        busy: false,
        ready: false,
        logoutUncertain: true,
        message: `로그아웃 완료를 확인하지 못했습니다. 개인 정보 표시를 숨겼습니다. ${authMessage(error)}`
      });
    }
  }
}
