export type IconName = 'home' | 'users' | 'shield' | 'login' | 'logout' | 'arrow'
  | 'sun' | 'moon' | 'menu' | 'close' | 'activity' | 'review' | 'user' | 'check' | 'spaces' | 'database'
  | 'calendar' | 'bookmark' | 'search' | 'map' | 'list' | 'wrench' | 'key' | 'bell' | 'chevron' | 'left' | 'right';

const paths: Record<IconName, string> = {
  sun: 'M12 3v1M12 20v1M3 12h1M20 12h1M5.6 5.6l.7.7M17.7 17.7l.7.7M5.6 18.4l.7-.7M17.7 6.3l.7-.7M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  moon: 'M20.5 13A8.5 8.5 0 0 1 11 3.5 8.5 8.5 0 1 0 20.5 13Z',
  home: 'M3 10 12 3l9 7M5 9v11h5v-6h4v6h5V9',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M16 3a4 4 0 0 1 0 8M22 21v-2a4 4 0 0 0-3-3.87M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  shield: 'M12 3 3.5 6.5v5c0 5.3 8.5 9.5 8.5 9.5s8.5-4.2 8.5-9.5v-5L12 3ZM8.5 12l2.5 2.5 4.5-5',
  login: 'M14 3h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5M3 12h12M10 7l5 5-5 5',
  logout: 'M10 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h5M9 12h12M16 7l5 5-5 5',
  arrow: 'M4 12h16M14 6l6 6-6 6',
  menu: 'M4 6h16M4 12h16M4 18h16',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  chevron: 'M8 10l4 4 4-4',
  close: 'M6 6l12 12M18 6 6 18',
  activity: 'M3 12h4l3-8 4 16 3-8h4',
  review: 'M8 3h8v4H8V3ZM8 5H5v16h14V5h-3M8 12h8M8 16h5',
  user: 'M20 21v-2a6 6 0 0 0-6-6h-4a6 6 0 0 0-6 6v2M16 6a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  check: 'M5 12l4 4L19 6',
  database: 'M20 6c0 2-3.6 3.5-8 3.5S4 8 4 6s3.6-3.5 8-3.5S20 4 20 6ZM4 6v6c0 2 3.6 3.5 8 3.5s8-1.5 8-3.5V6M4 12v6c0 2 3.6 3.5 8 3.5s8-1.5 8-3.5v-6',
  spaces: 'M3 21h18M5 21V4h9v17M14 9h5v12M8 8h3M8 12h3M8 16h3',
  calendar: 'M5 5h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1ZM4 10h16M8 3v4M16 3v4M8 14h2M14 14h2M8 17h2',
  bookmark: 'M6 3h12v18l-6-4-6 4V3ZM9.5 9.5l1.8 1.8 3.2-3.3',
  search: 'M16 16l5 5M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Z',
  map: 'M9 4 3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5L9 4ZM9 4v13.5M15 6.5V20',
  list: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  wrench: 'M14.5 6.5a4 4 0 0 0 5.2 5.2l-8.9 8.9a2.1 2.1 0 0 1-3-3l8.9-8.9a4 4 0 0 1 5.2-5.2l-2.6 2.6.4 2.6 2.6.4',
  bell: 'M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9ZM10 20a2 2 0 0 0 4 0',
  key: 'M14.5 13a4.5 4.5 0 1 0-4-2.5L3 18v3h3v-2h2v-2h2l1.5-1.5a4.5 4.5 0 0 0 3 0ZM16.5 7.5h.01',
};

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.7"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <path d={paths[name]} />
  </svg>;
}
