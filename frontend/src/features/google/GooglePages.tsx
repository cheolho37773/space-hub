import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button, LinkButton } from '../../shared/ui/Button.tsx';
import { Input } from '../../shared/ui/Input.tsx';
import { Feedback } from '../../shared/ui/Feedback.tsx';
import { GoogleController, googleProfileError } from './google.ts';
import type { GoogleFields, GoogleProfile } from './google.ts';

const GoogleContext = createContext<GoogleController | null>(null);
export function GoogleProvider({ children }: { children: ReactNode }) {
  const session = useAuth();
  const { pathname } = useLocation();
  const [controller] = useState(() => new GoogleController(session.controller));
  useLayoutEffect(() => {
    if (!['/auth/google/complete', '/signup/google'].includes(pathname)) controller.clear();
  }, [controller, pathname]);
  useEffect(() => {
    void controller.providers();
    return () => controller.dispose();
  }, [controller]);
  return <GoogleContext.Provider value={controller}>{children}</GoogleContext.Provider>;
}
function useGoogle() {
  const controller = useContext(GoogleContext);
  if (!controller) throw new Error('Google provider required');
  const view = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  return { controller, view, session: useAuth() };
}

export function GoogleButton({ disabled, onClick }: { disabled: boolean; onClick: () => void }) {
  return <button className="google-button" type="button" disabled={disabled} onClick={onClick}>
    <img src="/brand/google/g-logo.png" width="20" height="20" alt="" aria-hidden="true" />
    <span>Google로 계속하기</span>
  </button>;
}

export function GoogleSignIn() {
  const { session, view, controller } = useGoogle();
  const disabled = view.enabled !== true || view.busy || session.busy || !session.ready
    || session.logoutUncertain || session.auth?.access !== 'ANONYMOUS';
  return <section className="google-signin" aria-label="Google 로그인">
    <GoogleButton
      disabled={disabled}
      onClick={() => {
        void controller.start().then((url) => { if (url) window.location.assign(url); });
      }}
    />
    <p role="status" aria-live="polite" className="auth-help">
      {view.message || view.providerMessage || (view.enabled === false
        ? 'Google 로그인은 준비 중입니다. 이메일과 비밀번호로 이용해 주세요.'
        : view.enabled === null ? 'Google 로그인 준비 상태 확인 중…'
          : view.busy ? 'Google 인증으로 이동 중…' : 'Google 가입도 운영자 승인이 필요합니다.')}
    </p>
  </section>;
}

export function GoogleProfileForm({ profile, busy, onSubmit }: {
  profile: GoogleProfile;
  busy: boolean;
  onSubmit: (fields: GoogleFields) => Promise<void>;
}) {
  const [fields, setFields] = useState<GoogleFields>({ name: '', email: profile.email || '', department: '' });
  const [attempted, setAttempted] = useState(false);
  const error = googleProfileError(fields);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAttempted(true);
    if (!error) await onSubmit(fields);
  }

  return <form
    className="auth-form"
    aria-label="Google 가입 추가 정보"
    aria-busy={busy}
    onSubmit={(event) => { void submit(event); }}
  >
    <h2>서비스 가입 정보</h2>
    <Input
      label="이름"
      name="name"
      autoComplete="name"
      required
      maxLength={100}
      value={fields.name}
      disabled={busy}
      onChange={(event) => setFields({ ...fields, name: event.target.value })}
    />
    <Input
      label="이메일"
      name="email"
      type="email"
      autoComplete="email"
      required
      maxLength={254}
      readOnly={profile.emailReadOnly}
      value={fields.email}
      disabled={busy}
      onChange={(event) => setFields({ ...fields, email: event.target.value })}
    />
    <p className="auth-help">{profile.emailReadOnly
      ? 'Google에서 확인된 이메일입니다. 이 가입 단계에서는 변경할 수 없습니다.'
      : '서비스 연락 이메일을 직접 입력하세요. 이 입력은 이메일 소유 인증을 대신하지 않습니다.'}</p>
    <Input
      label="부서 (선택)"
      name="department"
      autoComplete="organization"
      maxLength={100}
      value={fields.department}
      disabled={busy}
      onChange={(event) => setFields({ ...fields, department: event.target.value })}
    />
    <p className="auth-help">계정 생성과 운영자 심사를 위해 이름·이메일과 선택 부서를 사용합니다. 비밀번호를 새로 만들거나 기존 직접 계정과 자동으로 연결하지 않습니다.</p>
    {attempted && error && <p role="alert" className="field-error">{error}</p>}
    <Button type="submit" disabled={busy}>{busy ? '가입 신청 중…' : 'Google 가입 신청'}</Button>
  </form>;
}

export function GoogleCompletePage() {
  const { session, view, controller } = useGoogle();
  const started = useRef(false);
  const navigate = useNavigate();
  const [clock, setClock] = useState(Date.now());
  const expiry = view.profile?.expiresAt;
  const expired = !!expiry && Date.parse(expiry) <= clock;

  useEffect(() => {
    if (started.current || !session.ready || session.busy || session.logoutUncertain
      || session.auth?.access !== 'ANONYMOUS') return;
    started.current = true;
    if (view.profile) return;
    void controller.finish().then((result) => {
      if (!result) return;
      if ('user' in result) navigate(result.access === 'SELF_ONLY' ? '/account-status' : '/', { replace: true });
      else navigate('/signup/google', { replace: true });
    });
  }, [controller, navigate, session.ready, session.busy, session.logoutUncertain, session.auth, view.profile]);
  useEffect(() => {
    if (!expiry) return;
    const timer = window.setTimeout(() => setClock(Date.now()), Math.max(0, Date.parse(expiry) - Date.now() + 10));
    return () => window.clearTimeout(timer);
  }, [expiry]);

  return <div className="page password-page google-profile-page">
    <div className="page-heading">
      <div>
        <h1>Google 인증 확인</h1>
        <p>Google 인증 후에도 서비스 가입 정보와 운영자 승인이 필요합니다.</p>
      </div>
    </div>
    {!session.ready || session.busy
      ? <p role="status">현재 로그인 상태를 확인하고 있습니다…</p>
      : session.auth?.user
        ? <Feedback title="현재 로그인 중인 계정을 유지합니다" description="Google 계정으로 자동 전환하거나 기존 계정과 연결하지 않습니다.">
          <LinkButton to="/account-status">내 계정 상태 확인</LinkButton>
        </Feedback>
        : <section className="auth-card password-card">
          {view.profile && !expired && <GoogleProfileForm
            key={view.profile.expiresAt}
            profile={view.profile}
            busy={view.busy}
            onSubmit={async (fields) => {
              if (await controller.signup(fields)) navigate('/account-status', { replace: true });
            }}
          />}
          <p role="status" aria-live="polite" className="auth-help">
            {view.message || (expired ? 'Google 인증 시간이 만료되었습니다. 직접 다시 시작해 주세요.'
              : view.busy ? 'Google 인증 결과를 확인하고 있습니다…'
                : view.profile ? '서비스 가입 신청 후 본인의 승인 대기 상태만 확인할 수 있습니다.' : '인증 결과를 확인하거나 Google 로그인을 다시 시작해 주세요.')}
          </p>
          <div className="review-actions">
            <Button
              className="button--secondary"
              onClick={() => { void controller.cancel().then((ok) => { if (ok) navigate('/login', { replace: true }); }); }}
            >Google 가입 취소</Button>
            {!view.busy && <Button
              className="button--secondary"
              onClick={() => { void session.controller.refresh(); }}
            >로그인 상태 다시 확인</Button>}
          </div>
          {(!view.profile || expired) && !view.busy && <GoogleSignIn />}
        </section>}
  </div>;
}

export function GoogleFailedPage() {
  return <div className="page password-page">
    <div className="page-heading"><h1>Google 인증을 완료하지 못했습니다</h1></div>
    <section className="auth-card password-card">
      <p>동의를 취소했거나 인증 시간이 만료되었을 수 있습니다. 계정이 자동으로 연결되거나 로그인되지 않았습니다.</p>
      <GoogleSignIn />
      <LinkButton to="/login">이메일로 로그인</LinkButton>
    </section>
  </div>;
}
