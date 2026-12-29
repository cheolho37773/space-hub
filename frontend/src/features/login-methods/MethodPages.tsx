import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthProvider.tsx';
import { GoogleButton } from '../google/GooglePages.tsx';
import { Button, LinkButton } from '../../shared/ui/Button.tsx';
import { Input } from '../../shared/ui/Input.tsx';
import { Feedback, StatusBadge } from '../../shared/ui/Feedback.tsx';
import { MethodsController, canUseMethods, newMethodPasswordError, operationLabels } from './methods.ts';
import type { MethodOperation, MethodProof } from './methods.ts';

export function MethodPasswordForm({ busy, onSubmit }: {
  busy: boolean;
  onSubmit: (password: string) => Promise<void>;
}) {
  const [password, setPassword] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = password;
    setPassword('');
    await onSubmit(value);
  }

  return <form
    className="auth-form"
    aria-label="로그인 수단 현재 비밀번호 확인"
    aria-busy={busy}
    onSubmit={(event) => { void submit(event); }}
  >
    <Input
      label="현재 비밀번호"
      name="currentPassword"
      type="password"
      autoComplete="current-password"
      required
      value={password}
      disabled={busy}
      onChange={(event) => setPassword(event.target.value)}
    />
    <p className="auth-help">현재 비밀번호 확인은 로그인 세션이나 운영자 추가 인증의 유효 시간을 연장하지 않습니다.</p>
    <Button type="submit" disabled={busy}>{busy ? '확인 중…' : '현재 비밀번호 확인'}</Button>
  </form>;
}

export function MethodConfirmation({ operation, proof, busy, onSubmit }: {
  operation: MethodOperation;
  proof: MethodProof | null;
  busy: boolean;
  onSubmit: (password: string, confirmation: string) => Promise<void>;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [attempted, setAttempted] = useState(false);
  const adding = operation === 'PASSWORD_ADD';
  const error = adding ? newMethodPasswordError(password, confirmation) : null;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAttempted(true);
    if (!confirmed || error) return;
    const value = password;
    const repeated = confirmation;
    setPassword('');
    setConfirmation('');
    await onSubmit(value, repeated);
  }

  return <form
    className="auth-form method-confirmation"
    aria-label="로그인 수단 변경 확인"
    aria-busy={busy}
    onSubmit={(event) => { void submit(event); }}
  >
    {proof && <section className="method-google-target" aria-label="확인한 Google 계정">
      <h3>확인한 Google 계정</h3>
      <p>{proof.googleEmail === null ? 'Google 이메일 정보 없음' : proof.googleEmail}</p>
      <p className="auth-help">Google 계정의 소유 확인 결과입니다. 서비스 가입 이메일은 바뀌지 않습니다.</p>
    </section>}
    {adding && <>
      <Input
        label="새 비밀번호"
        name="newPassword"
        type="password"
        autoComplete="new-password"
        required
        disabled={busy}
        value={password}
        onChange={(event) => setPassword(event.target.value)}
      />
      <Input
        label="새 비밀번호 확인"
        name="newPasswordConfirmation"
        type="password"
        autoComplete="new-password"
        required
        disabled={busy}
        value={confirmation}
        onChange={(event) => setConfirmation(event.target.value)}
      />
      <p className="auth-help">15~128자·1024바이트 이내의 새 비밀번호를 설정하세요. 공백·유니코드·붙여넣기를 허용하며 흔한 비밀번호는 사용할 수 없습니다.</p>
    </>}
    {operation === 'GOOGLE_UNLINK' && <p>Google 연결을 해제해도 이메일과 비밀번호 로그인을 유지합니다.</p>}
    {operation === 'PASSWORD_REMOVE' && <p>비밀번호를 제거하면 확인한 Google 계정으로만 로그인합니다. 마지막 로그인 수단은 제거할 수 없습니다.</p>}
    <label className="method-confirm-check">
      <input
        name="methodConfirmed"
        type="checkbox"
        required
        checked={confirmed}
        disabled={busy}
        onChange={(event) => setConfirmed(event.target.checked)}
      />
      {operationLabels[operation]} 내용과 남는 로그인 수단을 확인했습니다
    </label>
    <p className="auth-help">완료하면 모든 세션이 종료됩니다. 다시 로그인해야 하며 가입 상태·서비스 이메일은 변경되지 않습니다.</p>
    {attempted && error && <p role="alert" className="field-error">{error}</p>}
    <Button type="submit" disabled={busy || !confirmed}>
      {busy ? '변경 중…' : `${operationLabels[operation]} 확정`}
    </Button>
  </form>;
}

export function LoginMethodsPage({ complete = false }: { complete?: boolean }) {
  const session = useAuth();
  const navigate = useNavigate();
  const [controller] = useState(() => new MethodsController(session.controller));
  const view = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const inspected = useRef(false);
  const [clock, setClock] = useState(Date.now());
  const auth = session.auth;
  const allowed = canUseMethods(auth);
  const admin = auth?.user?.role === 'SUPER_ADMIN';
  const expired = !!view.expiresAt && Date.parse(view.expiresAt) <= clock;

  useEffect(() => () => controller.dispose(), [controller]);
  useEffect(() => {
    if (!allowed || session.busy || !session.ready) return;
    void controller.load().then((loaded) => {
      if (loaded && complete && !inspected.current) {
        inspected.current = true;
        void controller.inspect();
      }
    });
  }, [allowed, complete, controller, session.auth, session.busy, session.ready]);
  useEffect(() => {
    const times = [auth?.mfa.freshUntil, view.expiresAt]
      .filter((time): time is string => !!time)
      .map(Date.parse)
      .filter((time) => time > Date.now());
    if (!times.length) return;
    const timer = window.setTimeout(() => setClock(Date.now()), Math.max(0, Math.min(...times) - Date.now() + 10));
    return () => window.clearTimeout(timer);
  }, [auth?.mfa.freshUntil, view.expiresAt]);

  return <div className="page login-method-page">
    <div className="page-heading">
      <div>
        <h1>로그인 수단 관리</h1>
        <p>본인 계정의 이메일·비밀번호와 Google 연결을 관리합니다.</p>
      </div>
    </div>
    {!allowed
      ? <Feedback
        title="본인 계정과 추가 인증 상태를 확인해 주세요"
        description="승인된 회원만 이용할 수 있습니다. 복구 전용·임시 비밀번호 세션은 제한되며 운영자는 현재 정책에 맞는 추가 인증이 필요합니다."
      >
        <LinkButton to={auth?.user ? '/security/mfa' : '/login'}>계정 확인</LinkButton>
      </Feedback>
      : <>
        <section className="auth-card method-account" aria-label="현재 서비스 계정">
          <div>
            <h2>{auth?.user?.name}</h2>
            <p>{auth?.user?.email}</p>
          </div>
          <p className="auth-help">Google 이메일이 달라도 서비스 이메일은 그대로 유지합니다.</p>
          <Button
            className="button--secondary"
            disabled={view.busy}
            onClick={() => { void controller.load(); }}
          >로그인 수단 새로 확인</Button>
        </section>
        <p role="status" aria-live="polite" className="method-message">
          {view.message || (view.busy ? '로그인 수단을 확인하고 있습니다…' : '변경할 수단을 선택하고 본인 확인을 진행하세요.')}
        </p>
        {view.summary && <div className="method-cards">
          <section className="auth-card method-card" aria-label="이메일과 비밀번호 수단">
            <div className="method-card-heading">
              <h2>이메일·비밀번호</h2>
              <StatusBadge tone={view.summary.methods.password ? 'success' : 'neutral'}>
                {view.summary.methods.password ? '사용 중' : '없음'}
              </StatusBadge>
            </div>
            <p>서비스 가입 이메일을 로그인 ID로 사용합니다.</p>
            {view.summary.methods.password
              ? <>
                <LinkButton to="/account/password">비밀번호 변경</LinkButton>
                <Button
                  className="button--secondary"
                  disabled={view.busy || !!view.operation || admin || !view.summary.canRemovePassword}
                  onClick={() => controller.prepare('PASSWORD_REMOVE')}
                >비밀번호 제거 시작</Button>
                <p className="auth-help">{admin
                  ? '전체 운영자는 비밀번호 로그인을 반드시 유지해야 합니다.'
                  : 'Google 연결이 있고 현재 정책에서 허용될 때만 비밀번호를 제거할 수 있습니다.'}</p>
              </>
              : <>
                <Button
                  disabled={view.busy || !!view.operation || !view.summary.canAddPassword}
                  onClick={() => controller.prepare('PASSWORD_ADD')}
                >비밀번호 추가 시작</Button>
                <p className="auth-help">기존 본인 Google 계정으로 다시 인증한 뒤 비밀번호를 추가합니다. 현재 정책·설정에서 허용될 때만 이용할 수 있습니다.</p>
              </>}
          </section>
          <section className="auth-card method-card" aria-label="Google 로그인 수단">
            <div className="method-card-heading">
              <h2>Google</h2>
              <StatusBadge tone={view.summary.methods.google ? 'success' : 'neutral'}>
                {view.summary.methods.google ? '연결됨' : '연결 없음'}
              </StatusBadge>
            </div>
            <p>Google 계정 소유를 새 인증 절차로 확인합니다. Google 비밀번호를 반드시 다시 입력하는 것은 아닙니다.</p>
            <Button
              className="button--secondary"
              disabled={view.busy || !!view.operation
                || !(view.summary.methods.google
                  ? view.summary.canUnlinkGoogle : view.summary.canLinkGoogle)}
              onClick={() => controller.prepare(view.summary!.methods.google ? 'GOOGLE_UNLINK' : 'GOOGLE_LINK')}
            >{view.summary.methods.google ? 'Google 연결 해제 시작' : 'Google 연결 시작'}</Button>
            <p className="auth-help">{view.summary.methods.google
              ? '정상 비밀번호 로그인 수단이 남을 때만 연결을 해제할 수 있습니다.'
              : '현재 비밀번호 확인 후 연결할 Google 계정을 선택합니다. Google 설정이 준비되지 않았다면 시작할 수 없습니다.'}</p>
          </section>
        </div>}
        {view.uncertain && <Feedback
          tone="warning"
          title="변경 결과를 먼저 확인해 주세요"
          description="자동으로 다시 적용하지 않습니다. 로그인 상태를 확인하고 필요하면 새 작업으로 시작하세요."
        >
          <Button onClick={() => { void session.controller.refresh(); }}>로그인 상태 확인</Button>
        </Feedback>}
        {view.operation && <section className="auth-card method-workflow" aria-label="진행 중인 로그인 수단 변경">
          <h2>{operationLabels[view.operation]}</h2>
          {expired
            ? <Feedback title="확인 시간이 만료되었습니다" description="취소하고 처음부터 다시 확인해 주세요." />
            : !view.uncertain && <>
              {view.stage === 'PASSWORD' && <MethodPasswordForm
                key={`password/${auth?.user?.id}/${view.operation}`}
                busy={view.busy}
                onSubmit={(password) => controller.reauthenticate(password)}
              />}
              {view.stage === 'GOOGLE' && <>
                <p>연결하거나 남겨 둘 본인 Google 계정으로 인증하세요. 비밀번호 확인과 Google 확인은 각각 유효 기한 안에 완료해야 합니다.</p>
                <GoogleButton
                  disabled={view.busy}
                  onClick={() => {
                    void controller.startGoogle().then((url) => { if (url) window.location.assign(url); });
                  }}
                />
              </>}
              {view.stage === 'CONFIRM' && <MethodConfirmation
                key={`confirm/${auth?.user?.id}/${view.operation}/${view.expiresAt}`}
                operation={view.operation}
                proof={view.proof}
                busy={view.busy}
                onSubmit={async (password, confirmation) => {
                  if (await controller.apply(password, confirmation)) navigate('/login', { replace: true });
                }}
              />}
            </>}
          <Button
            className="button--secondary"
            onClick={() => {
              void controller.cancel().then((ok) => {
                if (ok && complete) navigate('/security/login-methods', { replace: true });
              });
            }}
          >작업 취소</Button>
        </section>}
        {complete && !view.operation && !view.busy && <Feedback
          title="작업 상태를 확인해 주세요"
          description="Google 확인 결과가 없거나 현재 로그인 수단과 맞지 않으면 원래 화면에서 다시 시작하세요. 자동으로 변경하지 않습니다."
        >
          <LinkButton to="/security/login-methods">로그인 수단 관리</LinkButton>
          <Button
            className="button--secondary"
            onClick={() => {
              void controller.cancel().then((ok) => {
                if (ok) navigate('/security/login-methods', { replace: true });
              });
            }}
          >작업 취소</Button>
        </Feedback>}
        <details className="application-history method-history">
          <summary>로그인 수단 변경 이력</summary>
          <div className="application-history-content">
            {view.events?.items.length === 0 && <p className="auth-help">변경 이력이 없습니다.</p>}
            {!view.events && <p className="auth-help">이력은 로그인 수단을 새로 확인한 뒤 표시됩니다.</p>}
            {view.events?.items.map((event) => <section key={event.id}>
              <h3>{operationLabels[event.operation]}</h3>
              <p className="auth-help">{new Date(event.createdAt).toLocaleString('ko-KR')}</p>
            </section>)}
            {view.events?.nextCursor && <Button
              disabled={view.busy || !!view.operation}
              onClick={() => { void controller.load(true); }}
            >변경 이력 더 보기</Button>}
          </div>
        </details>
      </>}
  </div>;
}
