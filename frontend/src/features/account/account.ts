import { AuthError, authResponse } from '../auth/session.ts';
import type { AuthState, AuthTransport, SessionController } from '../auth/session.ts';
import { isFresh, profileError } from '../membership/review.ts';

export type AccountProfile = {
  email: string;
  name: string;
  department: string | null;
  profileVersion: number;
};
export type AccountSession = {
  id: string;
  current: boolean;
  issuedAt: string;
  lastSeenAt: string;
  idleExpiresAt: string;
  absoluteExpiresAt: string;
  authenticationMethod: 'PASSWORD' | 'GOOGLE';
};
export type AccountSessions = { items: AccountSession[]; nextCursor: string | null };
export type AccountView = {
  profile: AccountProfile | null;
  sessions: AccountSessions | null;
  busy: boolean;
  profileConflict: boolean;
  uncertain: boolean;
  message: string;
};
export type RevokeTarget = { kind: 'one'; id: string } | { kind: 'others' } | { kind: 'all' };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const empty = (): AccountView => ({
  profile: null,
  sessions: null,
  busy: false,
  profileConflict: false,
  uncertain: false,
  message: '',
});
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid account response');
  return value as Record<string, unknown>;
}
function date(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}
export function parseAccountProfile(value: unknown): AccountProfile {
  const profile = record(record(value).profile);
  if (typeof profile.email !== 'string' || !profile.email || profile.email.length > 254
    || typeof profile.name !== 'string' || !profile.name.trim() || profile.name.length > 100
    || !(profile.department === null || (typeof profile.department === 'string' && profile.department.length <= 100))
    || !Number.isSafeInteger(profile.profileVersion) || Number(profile.profileVersion) < 1) {
    throw new Error('Invalid account profile');
  }
  return {
    email: profile.email,
    name: profile.name,
    department: profile.department as string | null,
    profileVersion: profile.profileVersion as number,
  };
}
export function parseAccountSessions(value: unknown): AccountSessions {
  const page = record(value);
  if (!Array.isArray(page.items) || !(page.nextCursor === null
    || (typeof page.nextCursor === 'string' && page.nextCursor.length <= 4096))) {
    throw new Error('Invalid account session page');
  }
  const items = page.items.map((value) => {
    const item = record(value);
    if (typeof item.id !== 'string' || !uuid.test(item.id) || typeof item.current !== 'boolean'
      || !date(item.issuedAt) || !date(item.lastSeenAt) || !date(item.idleExpiresAt) || !date(item.absoluteExpiresAt)
      || (item.authenticationMethod !== 'PASSWORD' && item.authenticationMethod !== 'GOOGLE')) {
      throw new Error('Invalid account session');
    }
    return {
      id: item.id,
      current: item.current,
      issuedAt: item.issuedAt,
      lastSeenAt: item.lastSeenAt,
      idleExpiresAt: item.idleExpiresAt,
      absoluteExpiresAt: item.absoluteExpiresAt,
      authenticationMethod: item.authenticationMethod,
    } as AccountSession;
  });
  if (new Set(items.map((item) => item.id)).size !== items.length
    || items.filter((item) => item.current).length > 1) throw new Error('Invalid current session selection');
  return { items, nextCursor: page.nextCursor as string | null };
}
export function canViewAccount(auth: AuthState | null): boolean {
  return auth?.access === 'MEMBER' && auth.user?.status === 'ACTIVE' && auth.assurance !== 'RECOVERY_ONLY';
}
export function canWriteAccount(auth: AuthState | null): boolean {
  return canViewAccount(auth) && (auth?.user?.role === 'MEMBER' || isFresh(auth));
}
export function accountMessage(error: unknown): string {
  if (error instanceof AuthError) {
    const messages: Record<string, string> = {
      ACCOUNT_PROFILE_CONFLICT: '이름이나 부서가 다른 작업에서 변경되었습니다. 최신 정보를 확인한 뒤 다시 수정해 주세요.',
      VALIDATION_FAILED: '이름·부서와 선택한 로그인 항목을 확인해 주세요.',
      MFA_FRESH_REQUIRED: '계정 보안에서 현재 정책에 맞는 추가 인증 후 직접 다시 시도해 주세요.',
      MFA_REQUIRED: '운영자 추가 인증을 먼저 완료해 주세요.',
      MFA_RECOVERY_RESTRICTED: '복구 전용 세션에서는 계정 정보나 로그인 목록을 관리할 수 없습니다.',
      PASSWORD_CHANGE_REQUIRED: '임시 비밀번호 최초 변경을 먼저 완료해 주세요.',
      CSRF_INVALID: '로그인 상태를 다시 확인한 뒤 직접 다시 시도해 주세요.',
      FORBIDDEN: '현재 계정 상태에서는 이 작업을 수행할 수 없습니다.',
      SESSION_REQUIRED: '로그인이 필요합니다. 다시 로그인해 주세요.',
      SESSION_EXPIRED: '로그인 세션이 만료되었습니다. 다시 로그인해 주세요.',
      SESSION_INVALID: '로그인 상태를 확인할 수 없습니다. 다시 로그인해 주세요.',
      AUTH_RATE_LIMITED: '요청이 많습니다. 잠시 후 직접 다시 시도해 주세요.',
      SERVICE_NOT_READY: '계정 서비스에 연결할 수 없습니다. 잠시 후 다시 확인해 주세요.',
    };
    return messages[error.code] ?? '계정 요청을 처리할 수 없습니다. 현재 상태를 다시 확인해 주세요.';
  }
  return '결과를 확인하지 못했습니다. 자동으로 다시 제출하지 않습니다. 최신 정보나 로그인 상태를 확인해 주세요.';
}

export class AccountController {
  private view = empty();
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

  private update(view: AccountView) {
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

  private available(write = false) {
    const state = this.session.getSnapshot();
    return state.ready && !state.busy && !state.logoutUncertain
      && (write ? canWriteAccount(state.auth) : canViewAccount(state.auth));
  }

  private begin() {
    this.request?.abort();
    this.request = new AbortController();
    return { generation: ++this.generation, signal: this.request.signal };
  }

  private send(path: string, signal: AbortSignal, method = 'GET', body?: unknown): Promise<Response> {
    return authResponse(this.transport, `account/${path}`, {
      signal,
      method,
      ...(method === 'GET' ? {} : {
        headers: {
          'X-CSRF-Token': this.session.getSnapshot().auth!.csrfToken,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    });
  }

  private async json(path: string, signal: AbortSignal, method = 'GET', body?: unknown): Promise<unknown> {
    const response = await this.send(path, signal, method, body);
    if (response.status !== 200) throw new Error('Invalid account response status');
    return response.json();
  }

  private async failure(error: unknown, generation: number, mutation = false) {
    if (generation !== this.generation) return;
    this.update({
      ...this.view,
      busy: false,
      message: accountMessage(error),
      profileConflict: error instanceof AuthError && error.code === 'ACCOUNT_PROFILE_CONFLICT',
      uncertain: mutation && (!(error instanceof AuthError) || error.status >= 500),
    });
    if (error instanceof AuthError && (error.status === 401
      || ['CSRF_INVALID', 'FORBIDDEN', 'PASSWORD_CHANGE_REQUIRED', 'MFA_REQUIRED', 'MFA_RECOVERY_RESTRICTED'].includes(error.code))) {
      await this.session.refresh(true);
    }
  }

  async load(): Promise<void> {
    if (!this.available() || this.view.busy) return;
    const run = this.begin();
    this.update({ ...empty(), busy: true });
    try {
      const [profile, sessions] = await Promise.all([
        this.json('profile', run.signal),
        this.json('sessions?limit=20', run.signal),
      ]);
      const nextProfile = parseAccountProfile(profile);
      const nextSessions = parseAccountSessions(sessions);
      if (run.generation === this.generation) this.update({
        ...this.view, busy: false, profile: nextProfile, sessions: nextSessions,
      });
    } catch (error) {
      await this.failure(error, run.generation);
    }
  }

  async sessions(more = false, message = ''): Promise<void> {
    if (!this.available() || this.view.busy) return;
    const cursor = more ? this.view.sessions?.nextCursor : null;
    if (more && !cursor) return;
    const previous = more ? this.view.sessions?.items ?? [] : [];
    const run = this.begin();
    this.update({ ...this.view, busy: true, sessions: more ? this.view.sessions : null, message, uncertain: false });
    try {
      const page = parseAccountSessions(await this.json(
        `sessions?limit=20${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, run.signal
      ));
      const items = [...new Map([...previous, ...page.items].map((item) => [item.id, item] as const)).values()];
      if (items.filter((item) => item.current).length > 1) throw new Error('Conflicting current session flags');
      if (run.generation === this.generation) this.update({
        ...this.view, busy: false, sessions: { ...page, items },
      });
    } catch (error) {
      await this.failure(error, run.generation);
    }
  }

  async saveProfile(name: string, department: string): Promise<boolean> {
    const profile = this.view.profile;
    if (!this.available(true) || this.view.busy || this.view.uncertain || this.view.profileConflict
      || !profile || profileError(name, department)) return false;
    const run = this.begin();
    this.update({ ...this.view, busy: true, message: '' });
    try {
      const next = parseAccountProfile(await this.json('profile', run.signal, 'PATCH', {
        name: name.trim(), department: department.trim() || null, expectedVersion: profile.profileVersion,
      }));
      if (next.email !== profile.email || next.profileVersion < profile.profileVersion) throw new Error('Account email changed unexpectedly');
      if (run.generation !== this.generation) return false;
      // This is the existing readonly session endpoint, not login/logout or a token rotation.
      await this.session.refresh();
      return true;
    } catch (error) {
      await this.failure(error, run.generation, true);
      return false;
    }
  }

  async revoke(target: RevokeTarget): Promise<'LOGIN' | 'UPDATED' | null> {
    if (!this.available(true) || this.view.busy || this.view.uncertain) return null;
    const row = target.kind === 'one' ? this.view.sessions?.items.find((item) => item.id === target.id) : null;
    if (target.kind === 'one' && (!row || !uuid.test(target.id))) return null;
    const current = target.kind === 'all' || row?.current === true;
    const run = this.begin();
    this.update({ ...this.view, busy: true, message: '' });
    try {
      let message = '선택한 로그인을 종료했습니다.';
      if (target.kind === 'others') {
        const body = record(await this.json('sessions/revoke-others', run.signal, 'POST', {}));
        if (!Number.isSafeInteger(body.revokedCount) || Number(body.revokedCount) < 0) throw new Error('Invalid revoked count');
        message = `다른 로그인 ${body.revokedCount}건을 종료했습니다. 현재 로그인은 유지됩니다.`;
      } else {
        const response = target.kind === 'all'
          ? await this.send('sessions/revoke-all', run.signal, 'POST', {})
          : await this.send(`sessions/${target.id}`, run.signal, 'DELETE');
        if (response.status !== 204) throw new Error('Invalid session revocation status');
      }
      if (run.generation !== this.generation) return null;
      if (current) {
        await this.session.refreshAfterAccountChange('로그인을 종료했습니다. 다시 로그인해 주세요.');
        return 'LOGIN';
      }
      this.update({ ...this.view, busy: false, message });
      await this.sessions(false, message);
      return 'UPDATED';
    } catch (error) {
      await this.failure(error, run.generation, true);
      return null;
    }
  }
}
