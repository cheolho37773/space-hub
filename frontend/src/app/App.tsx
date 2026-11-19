import { MembersPage } from '../features/member-admin/MembersPage.tsx';
import { AdminMembershipPage } from '../features/membership/ReviewPages.tsx';
import { useEffect, useRef } from 'react';
import { matchPath, Navigate, NavLink, Outlet, Route, Routes, useLocation } from 'react-router';
import { StatusPage } from '../features/status/StatusPage.tsx';
import { LinkButton } from '../shared/ui/Button.tsx';
import { Feedback } from '../shared/ui/Feedback.tsx';
import { SignupCompletePage, SignupFlowProvider, SignupPage } from '../features/auth/SignupPages.tsx';
import { MfaPage, MfaProvider, MfaRecoverPage, RecoveryCodesPage } from '../features/auth/MfaPages.tsx';
import { needsMfa } from '../features/auth/mfa.ts';
import { AuthProvider, useAuth } from '../features/auth/AuthProvider.tsx';
import { AccountStatusPage, AuthNavigation, AuthNotice, LoginPage } from '../features/auth/AuthPages.tsx';

function Shell() {
  const { pathname } = useLocation();
  const { auth } = useAuth();
  const main = useRef<HTMLElement>(null);
  const previousPath = useRef(pathname);

  useEffect(
    () => {
      const name = matchPath('/admin/members', pathname)
        ? '회원 관리'
        : matchPath('/admin/membership-applications', pathname)
        ? '가입 신청 심사'
        : matchPath('/', pathname)
        ? '홈'
        : matchPath('/status', pathname)
          ? '서비스 상태'
          : matchPath('/login', pathname)
            ? '로그인'
            : pathname.startsWith('/security/')
              ? '계정 보안'
              : matchPath('/signup', pathname)
                ? '회원가입'
                : matchPath('/signup-complete', pathname)
                  ? '가입 신청 안내'
                  : matchPath('/account-status', pathname) ? '내 계정 상태' : '페이지를 찾을 수 없음';
      document.title = `${name} · space-hub`;
      if (previousPath.current !== pathname) {
        previousPath.current = pathname;
        main.current?.focus();
      }
    },
    [pathname]
  );

  if (needsMfa(auth)
    && !['/security/mfa', '/security/mfa/recover', '/security/recovery-codes', '/account-status'].includes(pathname)) return <Navigate replace to="/security/mfa" />;

  return (
    <div className="shell">
      <a className="skip-link" href="#main-content">본문 바로가기</a>
      <header className="sidebar">
        <div className="brand">
          <span className="brand-symbol" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </span>
          <span>space-hub</span>
        </div>
        <nav className="navigation" aria-label="주 메뉴">
          <NavLink to="/" end><span className="nav-icon nav-icon--home" aria-hidden="true" />홈</NavLink>
          <NavLink to="/status" end><span className="nav-icon nav-icon--status" aria-hidden="true" />서비스 상태</NavLink>
        </nav>
        <AuthNavigation />
      </header>
      <main
        className="main"
        id="main-content"
        ref={main}
        tabIndex={-1}
      >
        <AuthNotice />
        <Outlet />
      </main>
    </div>
  );
}

function Home() {
  return (
    <div className="page">
      <section className="hero" aria-labelledby="home-heading">
        <div className="hero-copy">
          <h1 id="home-heading">사내 공간 예약</h1>
          <p>회의실과 상담실을 한곳에서 관리하는 공간 예약 서비스입니다. 서비스 상태에서 API와 데이터베이스 연결을 확인할 수 있습니다.</p>
          <LinkButton to="/status">서비스 상태 확인</LinkButton>
        </div>
        <div className="hero-art" aria-hidden="true">
          <div className="floor-plan">
            <span className="room room--top" />
            <span className="room room--middle" />
            <span className="room room--bottom" />
            <span className="room room--side" />
          </div>
        </div>
      </section>
    </div>
  );
}

function MissingPage() {
  return (
    <div className="page">
      <h1>페이지를 찾을 수 없습니다</h1>
      <Feedback title="홈에서 다시 시작하세요" description="열 수 없는 주소입니다.">
        <LinkButton to="/">홈으로 돌아가기</LinkButton>
      </Feedback>
    </div>
  );
}

export function App() {
  return (
    <AuthProvider>
      <MfaProvider>
        <SignupFlowProvider>
          <Routes>
            <Route element={<Shell />}>
              <Route index element={<Home />} />
              <Route path="security/mfa" element={<MfaPage />} />
              <Route path="security/mfa/recover" element={<MfaRecoverPage />} />
              <Route path="security/recovery-codes" element={<RecoveryCodesPage />} />
              <Route path="signup" element={<SignupPage />} />
              <Route path="signup-complete" element={<SignupCompletePage />} />
              <Route path="login" element={<LoginPage />} />
              <Route path="admin/members" element={<MembersPage />} />
              <Route path="admin/membership-applications" element={<AdminMembershipPage />} />
              <Route path="account-status" element={<AccountStatusPage />} />
              <Route path="status" element={<StatusPage />} />
              <Route path="*" element={<MissingPage />} />
            </Route>
          </Routes>
        </SignupFlowProvider>
      </MfaProvider>
    </AuthProvider>
  );
}
