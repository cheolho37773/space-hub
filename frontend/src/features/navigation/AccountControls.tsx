import { useEffect, useId, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import type { AuthState } from '../auth/session.ts';
import { Icon } from '../../shared/ui/Icon.tsx';

type AccountLink = { to: string; label: string; security?: boolean };

export function accountLinks(auth: AuthState): AccountLink[] {
  if (!auth.user) {
    return [];
  }
  if (auth.demo) return [{ to: '/account', label: '내 계정' }];
  const links: AccountLink[] = [];
  if (auth.access !== 'PASSWORD_CHANGE_ONLY') {
    links.push({ to: '/account', label: '내 계정' });
  }
  links.push({ to: '/account-status', label: '내 계정 상태' });
  if (auth.access === 'MEMBER' && auth.user.status === 'ACTIVE' && auth.assurance !== 'RECOVERY_ONLY') {
    links.push({ to: '/security/login-methods', label: '로그인 수단 관리' });
  }
  if (auth.access !== 'PASSWORD_CHANGE_ONLY' && auth.loginMethods.password) {
    links.push({ to: '/account/password', label: '비밀번호 변경' });
  }
  if (auth.access === 'PASSWORD_CHANGE_ONLY') {
    links.push({ to: '/password-change-required', label: '비밀번호 최초 변경' });
  }
  if (auth.access !== 'PASSWORD_CHANGE_ONLY' && auth.mfa.required) {
    links.push({ to: '/security/mfa', label: '계정 보안', security: true });
  }
  return links;
}

export function accountLinkActive(link: AccountLink, pathname: string): boolean {
  if (link.security) {
    return ['/security/mfa', '/security/mfa/recover', '/security/recovery-codes'].includes(pathname);
  }
  return pathname === link.to
    || (link.to === '/security/login-methods' && pathname === '/security/login-methods/complete');
}

export function AccountLinks({ auth, pathname, onNavigate, onLogout }: {
  auth: AuthState;
  pathname: string;
  onNavigate: () => void;
  onLogout: () => void;
}) {
  return <nav aria-label="나의 계정 메뉴">
    {accountLinks(auth).map((link) => {
      const active = accountLinkActive(link, pathname);
      const className = active ? 'account-link account-link--active' : 'account-link';
      return link.security
        ? <Link
          key={link.to}
          to={link.to}
          aria-current={active ? 'page' : undefined}
          className={className}
          onClick={onNavigate}
        >{link.label}</Link>
        : <NavLink
          key={link.to}
          to={link.to}
          end={link.to !== '/security/login-methods'}
          className={className}
          onClick={onNavigate}
        >{link.label}</NavLink>;
    })}
    <div className="account-logout-section">
      <button
        type="button"
        className="account-menu-logout"
        onClick={() => {
          onNavigate();
          onLogout();
        }}
      >
        <Icon name="logout" size={18} />
        <span>로그아웃</span>
      </button>
    </div>
  </nav>;
}

export function AccountControls({ auth, ready, busy, logoutUncertain, mobileOpen, onOpen, onLogout }: {
  auth: AuthState | null;
  ready: boolean;
  busy: boolean;
  logoutUncertain: boolean;
  mobileOpen: boolean;
  onOpen: () => void;
  onLogout: () => void;
}) {
  const { pathname } = useLocation();
  const [expanded, setExpanded] = useState<{
    auth: AuthState;
    pathname: string;
  } | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const usable = ready && !busy && !logoutUncertain && !!auth?.user;
  const open = usable && !mobileOpen && expanded?.auth === auth && expanded?.pathname === pathname;

  useEffect(() => {
    setExpanded(null);
  }, [auth, pathname, ready, busy, logoutUncertain]);

  useEffect(() => {
    if (mobileOpen) {
      setExpanded(null);
    }
  }, [mobileOpen]);

  useEffect(() => {
    if (!open) {
      return;
    }
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !container.current?.contains(event.target)) {
        setExpanded(null);
      }
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setExpanded(null);
        trigger.current?.focus();
      }
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  if (!usable || !auth?.user) {
    return null;
  }

  return <div className="top-account-actions">
    <div
      className="top-account"
      ref={container}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setExpanded(null);
        }
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="account-trigger"
        aria-label={`나의 계정 · ${auth.user.name} · ${auth.user.email}`}
        aria-expanded={open}
        aria-controls={`${id}-account-links`}
        onClick={() => {
          if (open) {
            setExpanded(null);
          } else {
            onOpen();
            setExpanded({ auth, pathname });
          }
        }}
      >
        <span
          className="account-avatar"
          aria-hidden="true"
        >{[...auth.user.name][0]}</span>
        <span className="top-account-copy">
          <strong>{auth.user.name}</strong>
        </span>
        <span className="account-chevron" aria-hidden="true"><Icon name="chevron" size={18} /></span>
      </button>
      <div
        id={`${id}-account-links`}
        className="account-popover"
        hidden={!open}
      >
        {open && <>
          <div className="account-popover-summary">
            <strong>{auth.user.name}</strong>
            <small>{auth.user.email}</small>
          </div>
          <AccountLinks
            auth={auth}
            pathname={pathname}
            onNavigate={() => setExpanded(null)}
            onLogout={onLogout}
          />
        </>}
      </div>
    </div>
  </div>;
}
