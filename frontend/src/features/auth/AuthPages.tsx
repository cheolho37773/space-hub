import { GoogleSignIn } from '../google/GooglePages.tsx';
import { SelfMembership } from '../membership/ReviewPages.tsx';
import { canManage } from '../membership/review.ts';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, NavLink, Navigate, useNavigate, useSearchParams } from 'react-router';
import { useAuth } from './AuthProvider.tsx';
import { needsMfa } from './mfa.ts';
import { allowedReturnTo } from './session.ts';
import { Button, LinkButton } from '../../shared/ui/Button.tsx';
import { Input } from '../../shared/ui/Input.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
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
    to={auth.access === 'PASSWORD_CHANGE_ONLY' ? '/password-change-required' : needsMfa(auth)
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
      result.access === 'PASSWORD_CHANGE_ONLY' ? '/password-change-required' : needsMfa(result)
        ? '/security/mfa'
        : result.access === 'SELF_ONLY'
          ? '/account-status'
          : destination,
      { replace: true }
    );
  }

  return <div className="page login-page">
    <section className="login-introduction" aria-labelledby="login-intro-heading">
      <p className="eyebrow">A BETTER SPACE TOGETHER</p>
      <h2 id="login-intro-heading">우리 팀의 공간,<br />하나의 계정으로.</h2>
      <p>함께 일하는 공간을 더 편리하게.<br />space-hub에서 회사 계정을 시작하세요.</p>
      <div className="login-benefits">
        <div>
          <span><Icon name="user" /></span>
          <p><strong>회사 계정으로 시작</strong>이메일과 비밀번호로 간편하게 로그인하세요.</p>
        </div>
        <div>
          <span><Icon name="check" /></span>
          <p><strong>승인된 회원을 위한 공간</strong>운영자 승인 후 모든 건물을 이용할 수 있습니다.</p>
        </div>
        <div>
          <span><Icon name="shield" /></span>
          <p><strong>안전한 운영 관리</strong>중요한 운영 업무는 추가 인증으로 보호합니다.</p>
        </div>
      </div>
      <p className="login-intro-caption">SPACE-HUB · COMPANY WORKSPACE</p>
    </section>
    <section className="auth-card login-card" aria-label="이메일 로그인">
      <div className="login-card-heading">
        <span className="login-symbol"><Icon name="login" size={25} /></span>
        <p className="section-kicker">WELCOME BACK</p>
        <h1>로그인</h1>
        <p>이메일과 비밀번호로 내 계정에 로그인하세요.</p>
      </div>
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
          placeholder="name@company.com"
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
          placeholder="비밀번호를 입력하세요"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          disabled={busy || logoutUncertain}
        />
        <Button
          type="submit"
          disabled={busy || !ready || !auth || logoutUncertain}
        >
          {busy ? '확인 중…' : '로그인'}
          <Icon name="arrow" size={18} />
        </Button>
        <p
          className="auth-help login-feedback"
          role="status"
          aria-live="polite"
        >
          {busy
            ? '로그인 상태를 확인하고 있습니다.'
            : message || '승인 대기 또는 반려 계정은 본인 상태만 확인할 수 있습니다.'}
        </p>
      </form>
      <GoogleSignIn />
      <div className="login-card-footer"><Link to="/forgot-password">비밀번호를 잊으셨나요?</Link></div>
      <div className="login-card-footer">처음 이용하시나요? <Link to="/signup">회원가입</Link></div>
    </section>
  </div>;
}

export function AccountStatusPage() {
  const { auth, busy, ready } = useAuth();

  if (busy) return <div className="page">
    <h1>내 계정 상태</h1>
    <p
      className="auth-help"
      role="status"
    >로그인 상태를 확인하고 있습니다.</p>
  </div>;

  if (ready && !auth?.user) return <Navigate
    replace
    to="/login"
  />;

  if (!auth?.user) return <div className="page">
    <h1>내 계정 상태</h1>
    <p className="auth-help">로그인 상태를 확인한 뒤 다시 이용해 주세요.</p>
  </div>;

  const user = auth.user;
  const pending = user.status === 'PENDING';
  const restricted = auth.access === 'SELF_ONLY';

  return <div className="page account-page">
    <div className="page-heading">
      <div>
        <p className="eyebrow">MY ACCOUNT</p>
        <h1>내 계정 상태</h1>
        <p>현재 로그인한 본인 계정의 상태입니다.</p>
        </div>
    </div>
    <div className="account-workspace">
      <aside
        className="auth-card account-summary-card"
        aria-label="본인 계정 정보"
      >
        <div className="account-profile-heading">
          <span
            className="account-profile-avatar"
            aria-hidden="true"
          >{[...user.name][0]}</span>
          <div><h2>{user.name}</h2><p>내 계정</p></div>
        </div>
        <StatusBadge tone={restricted ? 'warning' : 'success'}>
          {restricted ? pending ? '승인 대기' : '가입 반려' : '승인 완료'}
        </StatusBadge>
        <dl>
          <dt>이메일</dt>
          <dd>{user.email}</dd>
          <dt>역할</dt>
          <dd>{user.role === 'SUPER_ADMIN' ? '전체 운영자' : '일반 회원'}</dd>
        </dl>
        <LinkButton to="/">홈으로 돌아가기</LinkButton>
      </aside>
      <div className="account-primary">
        <section
          className="account-next-step"
          aria-label="현재 이용 안내"
        >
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
        </section>
        <SelfMembership />
    </div>
    </div>
  </div>;
}

export function AuthNavigation() {
  const { auth, busy, logoutUncertain, controller } = useAuth();

  return <div className="account-navigation">
    {auth?.user
      ? <>
          <nav className="navigation" aria-label="계정 메뉴">
            {auth.access !== 'PASSWORD_CHANGE_ONLY' && <NavLink to="/account">
              <Icon name="user" />
              <span>내 계정</span>
            </NavLink>}
            <NavLink to="/account-status">
              <Icon name="user" />
              <span>내 계정 상태</span>
            </NavLink>
            {auth.access === 'MEMBER' && auth.user.status === 'ACTIVE'
              && auth.assurance !== 'RECOVERY_ONLY' && <NavLink to="/security/login-methods">
              <Icon name="shield" />
              <span>로그인 수단 관리</span>
            </NavLink>}
            {auth.access !== 'PASSWORD_CHANGE_ONLY' && auth.loginMethods.password && <NavLink to="/account/password">
              <Icon name="shield" />
              <span>비밀번호 변경</span>
            </NavLink>}
            {auth.access === 'PASSWORD_CHANGE_ONLY' && <NavLink to="/password-change-required">
              <Icon name="shield" />
              <span>비밀번호 최초 변경</span>
            </NavLink>}
            {auth.access !== 'PASSWORD_CHANGE_ONLY' && auth.mfa.required && <NavLink to="/security/mfa">
              <Icon name="shield" />
              <span>계정 보안</span>
            </NavLink>}
          </nav>
          {canManage(auth) && <nav
            className="navigation navigation--admin"
            aria-label="운영 관리 메뉴"
          >
            <p className="navigation-label">운영 관리</p>
            <NavLink to="/admin/membership-applications">
              <Icon name="review" />
              <span>가입 신청 심사</span>
            </NavLink>
            <NavLink to="/admin/buildings">
              <Icon name="spaces" />
              <span>건물 관리</span>
            </NavLink>
            <NavLink to="/admin/members">
              <Icon name="users" />
              <span>회원 관리</span>
            </NavLink>
            <NavLink to="/admin/password-reset-requests">
              <Icon name="shield" />
              <span>비밀번호 초기화 요청</span>
            </NavLink>
          </nav>}
          <div className="sidebar-account">
            <div
              className="account-avatar"
              aria-hidden="true"
            >{auth.user.name.slice(0, 1)}</div>
            <p className="current-user">
              <span>{auth.user.name}</span>
              <small>{auth.user.email}</small>
            </p>
          </div>
          <Button
            className="navigation-logout"
            disabled={busy}
            onClick={() => {
              void controller.logout();
            }}
          >
            <Icon name="logout" size={18} />
            로그아웃
          </Button>
        </>
      : logoutUncertain
        ? <p className="auth-help">로그아웃 확인이 필요합니다.</p>
        : busy
          ? <p className="auth-help" role="status">로그인 상태 확인 중…</p>
          : <nav className="navigation" aria-label="계정 메뉴">
            <NavLink to="/login">
              <Icon name="login" />
              <span>로그인</span>
            </NavLink>
          </nav>}
  </div>;
}
