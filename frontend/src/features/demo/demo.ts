import type { AuthState } from '../auth/session.ts';

export type DemoRole = 'MEMBER' | 'OPERATOR';

// The server decides what a guest may do. This list only keeps closed screens out of sight.
const CLOSED = ['/login', '/signup', '/signup-complete', '/signup/google', '/forgot-password', '/account-status', '/account/password',
  '/password-change-required', '/admin/slack', '/admin/password-reset-requests'];
const VISITOR = ['/', '/status', '/privacy'];

export function demoPathClosed(auth: AuthState | null, pathname: string): boolean {
  if (!auth?.demo) return false;
  if (!auth.user) return !VISITOR.includes(pathname);
  return CLOSED.includes(pathname) || pathname.startsWith('/security/') || pathname.startsWith('/auth/');
}

// First paint only, before the server has answered.
let seen = false;
export function rememberDemo(auth: AuthState | null): void {
  if (auth) seen = Boolean(auth.demo);
}
export function maybeDemo(): boolean {
  return seen || (typeof location !== 'undefined' && location.hostname.startsWith('space-hub-demo.'));
}

// The planned time can pass without a reset, so the text never claims that it happened.
export function resetText(nextResetAt: string, now = Date.now()): string {
  const time = Date.parse(nextResetAt);
  if (time <= now) return '곧 초기화됩니다';
  return `다음 초기화 ${new Date(time).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Seoul' })}`;
}
