import { SelfMembership } from '../membership/ReviewPages.tsx';
import { canManage } from '../membership/review.ts';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { useAuth } from './AuthProvider.tsx';
import { needsMfa } from './mfa.ts';
import { allowedReturnTo } from './session.ts';
import { Button, LinkButton } from '../../shared/ui/Button.tsx';
import { Input } from '../../shared/ui/Input.tsx';
import { Feedback, StatusBadge } from '../../shared/ui/Feedback.tsx';

export function AuthNotice() {
  const { busy, message, logoutUncertain, ready, controller } = useAuth();

  if (!message && (ready || busy)) return null;

  return <div className="auth-notice" role="status" aria-live="polite">
    <Feedback
      tone="warning"
      title={logoutUncertain ? '로그아웃 확인 필요' : '로그인 상태 확인 필요'}
      description={message || '로그인 상태를 확인해 주세요.'}
    >
      <Button
        className="button--secondary"
        disabled={busy}
        onClick={() => {
          void (logoutUncertain ? controller.logout() : controller.refresh());
        }}
      >
        {busy ? '확인 중…' : logoutUncertain ? '로그아웃 다시 시도' : '상태 다시 확인'}
      </Button>
    </Feedback>
  </div>;
}

export function LoginPage() {
  const { auth, busy, ready, message, logoutUncertain, controller } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const destination = allowedReturnTo(params.get('returnTo'));

  if (auth?.user) return <Navigate
    replace
    to={needsMfa(auth)
      ? '/security/mfa'
      : auth.access === 'SELF_ONLY'
        ? '/account-status'
        : destination}
  />;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submittedPassword = password;
    setPassword('');
    const result = await controller.login(email, submittedPassword);

    if (result?.user) navigate(
      needsMfa(result)
        ? '/security/mfa'
        : result.access === 'SELF_ONLY'
          ? '/account-status'
          : destination,
      { replace: true }
    );
  }

  return <div className="page auth-page">
    <div className="page-heading">
      <div>
        <p className="eyebrow">SPACE-HUB ACCOUNT</p>
        <h1>로그인</h1>
        <p>이메일과 비밀번호로 내 계정에 로그인하세요.</p>
      </div>
    </div>
    <section className="auth-card" aria-label="이메일 로그인">
      <form
        onSubmit={(event) => {
          void submit(event);
        }}
        aria-busy={busy}
        className="auth-form"
      >
        <Input
          label="이메일"
          name="email"
          type="email"
          autoComplete="username"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          disabled={busy || logoutUncertain}
        />
        <Input
          label="비밀번호"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          disabled={busy || logoutUncertain}
        />
        <Button type="submit" disabled={busy || !ready || !auth || logoutUncertain}>
          {busy ? '확인 중…' : '로그인'}
        </Button>
        <p className="auth-help" role="status" aria-live="polite">
          {busy
            ? '로그인 상태를 확인하고 있습니다.'
            : message || '승인 대기 또는 반려 계정은 본인 상태만 확인할 수 있습니다.'}
        </p>
        <p className="auth-help">처음 이용하시나요? <Link to="/signup">회원가입</Link></p>
      </form>
    </section>
  </div>;
}

export function AccountStatusPage() {
  const { auth, busy, ready } = useAuth();

  if (busy) return <div className="page">
    <h1>내 계정 상태</h1>
    <p className="auth-help" role="status">로그인 상태를 확인하고 있습니다.</p>
  </div>;

  if (ready && !auth?.user) return <Navigate replace to="/login" />;

  if (!auth?.user) return <div className="page">
    <h1>내 계정 상태</h1>
    <p className="auth-help">로그인 상태를 확인한 뒤 다시 이용해 주세요.</p>
  </div>;

  const user = auth.user;
  const pending = user.status === 'PENDING';
  const restricted = auth.access === 'SELF_ONLY';

  return <div className="page auth-page">
    <div className="page-heading">
      <div>
        <p className="eyebrow">MY ACCOUNT</p>
        <h1>내 계정 상태</h1>
        <p>현재 로그인한 본인 계정의 상태입니다.</p>
      </div>
    </div>
    <section className="auth-card account-card" aria-label="본인 계정 정보">
      <StatusBadge tone={restricted ? 'warning' : 'success'}>
        {restricted ? pending ? '승인 대기' : '가입 반려' : '승인 완료'}
      </StatusBadge>
      <dl>
        <dt>이름</dt>
        <dd>{user.name}</dd>
        <dt>이메일</dt>
        <dd>{user.email}</dd>
        <dt>역할</dt>
        <dd>{user.role === 'SUPER_ADMIN' ? '전체 운영자' : '일반 회원'}</dd>
      </dl>
      {restricted
        ? <Feedback
            tone="warning"
            title={pending ? '운영자 승인을 기다리고 있습니다' : '가입이 반려되었습니다'}
            description="본인 신청 이력과 사유를 확인할 수 있습니다. 반려된 신청은 이름·부서를 수정해 재신청할 수 있습니다."
          />
        : <Feedback
            title="로그인되었습니다"
            description={user.role === 'SUPER_ADMIN'
              ? auth.mfa.verified
                ? '현재 세션에서 추가 인증을 완료했습니다. 중요 작업은 최근 재인증이 필요합니다.'
                : auth.assurance === 'RECOVERY_ONLY'
                  ? '복구 중입니다. 새 인증 기기를 등록해야 합니다.'
                  : '비밀번호 인증 상태입니다. 운영자 추가 인증을 진행하세요.'
              : '승인된 계정입니다. 공간 예약 기능은 준비 중입니다.'}
          />}
      <LinkButton to="/">홈으로 돌아가기</LinkButton>
    </section>
    <SelfMembership />
  </div>;
}

export function AuthNavigation() {
  const { auth, busy, logoutUncertain, controller } = useAuth();

  return <div className="account-navigation">
    {auth?.user
      ? <>
          <p className="current-user">
            <span>{auth.user.name}</span>
            <small>{auth.user.email}</small>
          </p>
          <LinkButton to="/account-status">내 계정 상태</LinkButton>
          {canManage(auth) && <>
            <LinkButton to="/admin/membership-applications">가입 신청 심사</LinkButton>
            <LinkButton to="/admin/members">회원 관리</LinkButton>
          </>}
          {auth.mfa.required && <LinkButton to="/security/mfa">계정 보안</LinkButton>}
          <Button
            className="button--secondary"
            disabled={busy}
            onClick={() => {
              void controller.logout();
            }}
          >로그아웃</Button>
        </>
      : logoutUncertain
        ? <p className="auth-help">로그아웃 확인이 필요합니다.</p>
        : busy
          ? <p className="auth-help" role="status">로그인 상태 확인 중…</p>
          : <LinkButton to="/login">로그인</LinkButton>}
  </div>;
}
