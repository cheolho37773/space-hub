import { ReservationDetailPage } from '../features/buildings/ReservationDetail.tsx';
import { TimetablePage } from '../features/buildings/TimetablePage.tsx';
import { MyReservationsPage } from '../features/buildings/MyReservationsPage.tsx';
import { DiscoveryPage } from '../features/buildings/DiscoveryPage.tsx';
import { ThemeSwitch } from './ThemeSwitch.tsx';
import { AccountControls } from '../features/navigation/AccountControls.tsx';
import { BuildingsPage } from '../features/buildings/BuildingPages.tsx';
import { canReadBuildings } from '../features/buildings/buildings.ts';
import { AccountPage, PrivacyPage } from '../features/account/AccountPages.tsx';
import { LoginMethodsPage } from '../features/login-methods/MethodPages.tsx';
import { GoogleProvider, GoogleCompletePage, GoogleFailedPage } from '../features/google/GooglePages.tsx';
import { ForgotPasswordPage, PasswordChangePage } from '../features/password/PasswordPages.tsx';
import { PasswordResetRequestsPage } from '../features/password/ResetPages.tsx';
import { MembersPage } from '../features/member-admin/MembersPage.tsx';
import { AdminReservationsPage } from '../features/admin-reservations/AdminReservationsPage.tsx';
import { SlackAdminPage } from '../features/slack/SlackAdminPage.tsx';
import { SpaceBlocksPage } from '../features/admin-reservations/SpaceBlocksPage.tsx';
import { AdminMembershipPage } from '../features/membership/ReviewPages.tsx';
import { useEffect, useRef, useState } from 'react';
import { matchPath, Navigate, NavLink, Outlet, Route, Routes, useLocation, useOutletContext } from 'react-router';
import { DemoBanner, DemoEntry } from '../features/demo/DemoPages.tsx';
import { demoPathClosed, maybeDemo, rememberDemo } from '../features/demo/demo.ts';
import { StatusPage } from '../features/status/StatusPage.tsx';
import { LinkButton } from '../shared/ui/Button.tsx';
import { Feedback } from '../shared/ui/Feedback.tsx';
import { SignupCompletePage, SignupFlowProvider, SignupPage } from '../features/auth/SignupPages.tsx';
import { MfaPage, MfaProvider, MfaRecoverPage, RecoveryCodesPage } from '../features/auth/MfaPages.tsx';
import { needsMfa } from '../features/auth/mfa.ts';
import { AuthProvider, useAuth } from '../features/auth/AuthProvider.tsx';
import { Icon } from '../shared/ui/Icon.tsx';
import type { IconName } from '../shared/ui/Icon.tsx';
import { canManage } from '../features/membership/review.ts';
import { AccountStatusPage, AuthNavigation, AuthNotice, LoginPage } from '../features/auth/AuthPages.tsx';

function Shell() {
  const { pathname } = useLocation();
  const { auth, busy, ready, logoutUncertain, controller } = useAuth();
  const main = useRef<HTMLElement>(null);
  const previousPath = useRef(pathname);
  const [menuOpen, setMenuOpen] = useState(false);
  const guest = useRef(false);
  const leaving = useRef(false);
  const [ended, setEnded] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);

  useEffect(
    () => {
      const name = matchPath('/reservations/:reservationId', pathname) ? '예약 상세'
        : pathname === '/my-reservations' ? '내 예약'
        : pathname === '/buildings' ? '건물 안내'
        : pathname === '/admin/buildings' ? '건물 관리'
        : pathname === '/admin/reservations' ? '예약 관리'
        : pathname === '/admin/space-blocks' ? '점검·공사 차단'
        : pathname === '/admin/slack' ? 'Slack 알림 설정'
        : pathname === '/account' ? '내 계정'
        : pathname === '/privacy' ? '개인정보 안내'
        : pathname.startsWith('/security/login-methods') ? '로그인 수단 관리'
        : ['/auth/google/complete', '/signup/google'].includes(pathname) ? 'Google 인증 확인'
        : pathname === '/auth/google/failed' ? 'Google 인증 안내'
        : matchPath('/forgot-password', pathname) ? '비밀번호 찾기'
        : matchPath('/account/password', pathname) ? '비밀번호 변경'
        : matchPath('/password-change-required', pathname) ? '비밀번호 최초 변경'
        : matchPath('/admin/password-reset-requests', pathname) ? '비밀번호 초기화 요청'
        : matchPath('/admin/members', pathname)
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

  // A guest session that disappears without '나가기' ended by a reset or by the idle limit.
  useEffect(() => {
    rememberDemo(auth);
    if (!ready || !auth?.demo) return;
    if (auth.user) {
      guest.current = true;
      setEnded(false);
    } else if (guest.current) {
      guest.current = false;
      setEnded(!leaving.current);
    }
    leaving.current = false;
  }, [auth, ready]);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        menuButton.current?.focus();
      }
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [menuOpen]);

  const leave = () => {
    leaving.current = true;
    void controller.logout();
  };
  const publicPath = ['/', '/login', '/forgot-password', '/signup', '/signup-complete', '/status',
    '/auth/google/complete', '/auth/google/failed', '/signup/google', '/privacy'].includes(pathname);
  if ((!ready || busy || logoutUncertain) && !publicPath) {
    return <div className="auth-bootstrap">
      <div className="bootstrap-toolbar"><ThemeSwitch /></div>
      <div className="page">
        <AuthNotice />
        <Feedback
          title="로그인 상태 확인 중"
          description="상태를 확인하기 전에는 보호된 정보를 표시하지 않습니다."
        />
      </div>
    </div>;
  }

  if (demoPathClosed(auth, pathname)) return <Navigate replace to="/" />;

  if (auth?.access === 'PASSWORD_CHANGE_ONLY' && !['/password-change-required', '/privacy'].includes(pathname)) {
    return <Navigate replace to="/password-change-required" />;
  }

  if (needsMfa(auth)
    && !['/security/mfa', '/security/mfa/recover', '/security/recovery-codes', '/account-status', '/privacy'].includes(pathname)) return <Navigate
      replace
      to="/security/mfa"
    />;

  return (
    <div className="shell">
      <a
        className="skip-link"
        href="#main-content"
      >본문 바로가기</a>
      <header
        className="sidebar"
        data-open={menuOpen}
      >
        <div className="sidebar-heading">
          <NavLink
            className="brand"
            to="/"
            aria-label="space-hub 홈"
          >
            <span
              className="brand-symbol"
              aria-hidden="true"
            >
              <i />
              <i />
              <i />
              <i />
            </span>
            <span>space-hub<small>WORKSPACE</small></span>
          </NavLink>
          <button
            className="menu-toggle"
            type="button"
            ref={menuButton}
            aria-label={menuOpen ? '메뉴 닫기' : '메뉴 열기'}
            aria-expanded={menuOpen}
            aria-controls="workspace-navigation"
            onClick={() => setMenuOpen(!menuOpen)}
          >
            <Icon name={menuOpen ? 'close' : 'menu'} />
            <span>메뉴</span>
          </button>
        </div>
        <div
          className="sidebar-content"
          id="workspace-navigation"
          onClick={(event) => {
            if (event.target instanceof Element && event.target.closest('a')) setMenuOpen(false);
          }}
        >
          <nav
            className="navigation"
            aria-label="주 메뉴"
          >
            <p className="navigation-label">워크스페이스</p>
            <NavLink
              to="/"
              end
            >
              <Icon name="home" />
              <span>홈</span>
            </NavLink>
            {canReadBuildings(auth) && <NavLink to="/timetable"><Icon name="calendar" /><span>공간 예약</span></NavLink>}
            {canReadBuildings(auth) && <NavLink to="/my-reservations"><Icon name="bookmark" /><span>내 예약</span></NavLink>}
            {canReadBuildings(auth) && <NavLink to="/spaces"><Icon name="search" /><span>공간 찾기</span></NavLink>}
            {canReadBuildings(auth) && <NavLink to="/buildings">
              <Icon name="map" />
              <span>건물 안내</span>
            </NavLink>}
          </nav>
          <AuthNavigation />
          <nav
            className="navigation navigation--support"
            aria-label="지원 메뉴"
          >
            <p className="navigation-label">도움말 및 지원</p>
            <NavLink
              to="/status"
              end
            >
              <Icon name="activity" />
              <span>서비스 상태</span>
            </NavLink>
            <NavLink to="/privacy">
              <Icon name="shield" />
              <span>개인정보 안내</span>
            </NavLink>
          </nav>
          <p className="sidebar-footer">우리 팀을 위한 공간, space-hub</p>
        </div>
      </header>
      <main
        className="main"
        id="main-content"
        ref={main}
        tabIndex={-1}
      >
        <div className="workspace-bar">
          <span><span className="workspace-dot" />회사 워크스페이스</span>
          <div className="workspace-actions">
            <ThemeSwitch />
            <AccountControls
              auth={auth}
              ready={ready}
              busy={busy}
              logoutUncertain={logoutUncertain}
              mobileOpen={menuOpen}
              onOpen={() => setMenuOpen(false)}
              onLogout={leave}
            />
          </div>
        </div>
        <DemoBanner onLeave={leave} />
        <AuthNotice />
        <Outlet context={{ ended }} />
      </main>
    </div>
  );
}

function Home() {
  const { auth, ready, message } = useAuth();
  const { ended } = useOutletContext<{ ended: boolean }>();
  if (auth?.demo && !auth.user) return <DemoEntry ended={ended} />;
  if (!auth && !ready && !message && maybeDemo()) {
    return <div className="page"><p className="auth-help" role="status">체험을 준비하고 있습니다…</p></div>;
  }
  const actions: {
    to: string;
    title: string;
    description: string;
    icon: IconName;
  }[] = canManage(auth)
    ? [
        {
          to: '/admin/membership-applications',
          title: '가입 신청 심사',
          description: '새로운 가입 신청과 심사 이력을 확인하세요.',
          icon: 'review',
        },
        {
          to: '/admin/members',
          title: '회원 관리',
          description: '회원 정보와 이용 상태, 운영자 권한을 관리하세요.',
          icon: 'users',
        },
        auth?.demo ? {
          to: '/admin/buildings',
          title: '건물 관리',
          description: '건물·층·공간을 등록하고 수정하거나 삭제해 보세요.',
          icon: 'spaces',
        } : {
          to: '/security/mfa',
          title: '계정 보안',
          description: '추가 인증과 계정 보안 설정을 확인하세요.',
          icon: 'shield',
        },
      ]
    : canReadBuildings(auth)
      ? [
          {
            to: '/timetable',
            title: '공간 예약',
            description: '건물과 날짜를 고르고 빈 30분 칸을 눌러 바로 예약하세요.',
            icon: 'calendar',
          },
          {
            to: '/my-reservations',
            title: '내 예약',
            description: '내가 만들었거나 참석하는 예약을 확인하고 변경·취소하세요.',
            icon: 'bookmark',
          },
          {
            to: '/spaces',
            title: '공간 찾기',
            description: '인원·설비·시간 조건에 맞는 회의실과 상담실을 찾아보세요.',
            icon: 'search',
          },
        ]
    : auth?.user
      ? [
          {
            to: '/account-status',
            title: '내 계정 상태',
            description: '가입 승인 상태와 본인의 신청 이력을 확인하세요.',
            icon: 'user',
          },
          {
            to: '/status',
            title: '서비스 상태',
            description: '서비스 연결 상태와 이용 환경을 확인하세요.',
            icon: 'activity',
          },
        ]
      : [
          {
            to: '/login',
            title: '로그인',
            description: '회사 계정으로 로그인하고 내 계정 상태를 확인하세요.',
            icon: 'login',
          },
          {
            to: '/signup',
            title: '가입 신청',
            description: '처음 이용한다면 회사 이메일로 가입을 신청하세요.',
            icon: 'user',
          },
          {
            to: '/status',
            title: '서비스 상태',
            description: '서비스 연결 상태와 이용 환경을 확인하세요.',
            icon: 'activity',
          },
        ];

  return <div className="page home-page">
    <div className="page-heading">
      <div>
        <p className="eyebrow">YOUR TEAM. YOUR SPACE.</p>
        <h1>함께 쓰는 공간,<br />하나의 워크스페이스.</h1>
        <p>회의실과 상담실을 더 편리하게 이용하기 위한 우리 회사의 공간 서비스입니다.</p>
      </div>
    </div>
    <section
      className="home-introduction"
      aria-label="이용 안내"
    >
      <div className="home-introduction-icon"><Icon
        name="spaces"
        size={32}
      /></div>
      <div>
        <p className="section-kicker">SPACE-HUB</p>
        <h2>좋은 협업은, 함께하는 공간에서.</h2>
        <p>{auth?.demo
          ? '샘플 건물 두 곳의 회의실과 상담실로 예약과 관리를 자유롭게 해 보세요.'
          : '회사 계정으로 가입하고 승인 상태를 확인하세요. 승인된 회원은 모든 건물을 이용할 수 있습니다.'}</p>
      </div>
    </section>
    <section
      className="home-shortcuts"
      aria-labelledby="shortcut-heading"
    >
      <div className="section-heading">
        <h2 id="shortcut-heading">{canManage(auth) ? '운영 업무 바로가기' : '지금 이용할 수 있어요'}</h2>
        <span>필요한 기능을 빠르게 찾아보세요</span>
      </div>
      <div className="shortcut-grid">
        {actions.map((action) => <NavLink
          className="shortcut-card"
          to={action.to}
          key={action.to}
        >
          <span className="shortcut-icon"><Icon
            name={action.icon}
            size={24}
          /></span>
          <h3>{action.title}</h3>
          <p>{action.description}</p>
          <span className="shortcut-link">바로가기 <Icon
            name="arrow"
            size={18}
          /></span>
        </NavLink>)}
      </div>
    </section>
    {!auth?.demo && <div className="home-guide">
      <span className="home-guide-icon"><Icon
        name="shield"
        size={22}
      /></span>
      <div>
        <h2>회사 계정으로 안전하게 이용하세요</h2>
        <p>모든 가입 신청은 운영자 승인 후 이용할 수 있습니다. 운영 업무에는 추가 인증이 필요합니다.</p>
      </div>
    </div>}
  </div>;
}

function MissingPage() {
  return (
    <div className="page">
      <h1>페이지를 찾을 수 없습니다</h1>
      <Feedback
        title="홈에서 다시 시작하세요"
        description="열 수 없는 주소입니다."
      >
        <LinkButton to="/">홈으로 돌아가기</LinkButton>
      </Feedback>
    </div>
  );
}

export function App() {
  return (
    <AuthProvider>
      <GoogleProvider>
        <MfaProvider>
          <SignupFlowProvider>
            <Routes>
              <Route element={<Shell />}>
                <Route path="reservations/:reservationId" element={<ReservationDetailPage />} />
                <Route path="my-reservations" element={<MyReservationsPage />} />
                <Route path="timetable" element={<TimetablePage />} />
                <Route path="spaces" element={<DiscoveryPage />} />
                <Route path="buildings" element={<BuildingsPage key="public-buildings" />} />
                <Route path="admin/buildings" element={<BuildingsPage key="admin-buildings" admin />} />
                <Route path="admin/reservations" element={<AdminReservationsPage />} />
                <Route path="admin/space-blocks" element={<SpaceBlocksPage />} />
                <Route path="admin/slack" element={<SlackAdminPage />} />
                <Route path="account" element={<AccountPage />} />
                <Route path="privacy" element={<PrivacyPage />} />
                <Route path="security/login-methods" element={<LoginMethodsPage />} />
                <Route path="security/login-methods/complete" element={<LoginMethodsPage complete />} />
                <Route path="auth/google/complete" element={<GoogleCompletePage />} />
                <Route path="auth/google/failed" element={<GoogleFailedPage />} />
                <Route path="signup/google" element={<GoogleCompletePage />} />
                <Route path="forgot-password" element={<ForgotPasswordPage />} />
                <Route path="account/password" element={<PasswordChangePage />} />
                <Route path="password-change-required" element={<PasswordChangePage required />} />
                <Route path="admin/password-reset-requests" element={<PasswordResetRequestsPage />} />
                <Route
                  index
                  element={<Home />}
                />
                <Route
                  path="security/mfa"
                  element={<MfaPage />}
                />
                <Route
                  path="security/mfa/recover"
                  element={<MfaRecoverPage />}
                />
                <Route
                  path="security/recovery-codes"
                  element={<RecoveryCodesPage />}
                />
                <Route
                  path="signup"
                  element={<SignupPage />}
                />
                <Route
                  path="signup-complete"
                  element={<SignupCompletePage />}
                />
                <Route
                  path="login"
                  element={<LoginPage />}
                />
                <Route
                  path="admin/members"
                  element={<MembersPage />}
                />
                <Route
                  path="admin/membership-applications"
                  element={<AdminMembershipPage />}
                />
                <Route
                  path="account-status"
                  element={<AccountStatusPage />}
                />
                <Route
                  path="status"
                  element={<StatusPage />}
                />
                <Route
                  path="*"
                  element={<MissingPage />}
                />
              </Route>
            </Routes>
          </SignupFlowProvider>
        </MfaProvider>
      </GoogleProvider>
    </AuthProvider>
  );
}
