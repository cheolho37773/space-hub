import { matchPath } from 'react-router';

// Every route in App.tsx needs a row here; tests/page-title.test.ts fails when one is missing.
export const PAGE_TITLES: Readonly<Record<string, string>> = {
  '/': '홈',
  '/timetable': '공간 예약',
  '/my-reservations': '내 예약',
  '/reservations/:reservationId': '예약 상세',
  '/spaces': '공간 예약',
  '/buildings': '건물 안내',
  '/admin/buildings': '건물 관리',
  '/admin/reservations': '예약 관리',
  '/admin/space-blocks': '점검·공사 차단',
  '/admin/slack': 'Slack 알림 설정',
  '/admin/members': '회원 관리',
  '/admin/membership-applications': '가입 신청 심사',
  '/admin/password-reset-requests': '비밀번호 초기화 요청',
  '/account': '내 계정',
  '/account/password': '비밀번호 변경',
  '/account-status': '내 계정 상태',
  '/password-change-required': '비밀번호 최초 변경',
  '/forgot-password': '비밀번호 찾기',
  '/security/login-methods': '로그인 수단 관리',
  '/security/login-methods/complete': '로그인 수단 관리',
  '/security/mfa': '계정 보안',
  '/security/mfa/recover': '계정 보안',
  '/security/recovery-codes': '계정 보안',
  '/auth/google/complete': 'Google 인증 확인',
  '/auth/google/failed': 'Google 인증 안내',
  '/signup/google': 'Google 인증 확인',
  '/login': '로그인',
  '/signup': '회원가입',
  '/signup-complete': '가입 신청 안내',
  '/status': '서비스 상태',
  '/privacy': '개인정보 안내'
};

export function pageTitle(pathname: string): string {
  const path = Object.keys(PAGE_TITLES).find(pattern => matchPath(pattern, pathname));

  return `${path ? PAGE_TITLES[path] : '페이지를 찾을 수 없음'} · space-hub`;
}
