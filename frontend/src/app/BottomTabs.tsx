import { NavLink } from 'react-router';
import { Icon } from '../shared/ui/Icon.tsx';
import type { IconName } from '../shared/ui/Icon.tsx';

const TABS: { to: string; label: string; icon: IconName }[] = [
  { to: '/', label: '홈', icon: 'home' },
  { to: '/timetable', label: '공간 예약', icon: 'calendar' },
  { to: '/my-reservations', label: '내 예약', icon: 'bookmark' },
  { to: '/buildings', label: '건물 안내', icon: 'map' },
];

// Phones only (shell.css). The menu button still lists every page.
export function BottomTabs() {
  return <nav className="bottom-tabs" aria-label="빠른 메뉴">
    {TABS.map(tab => <NavLink key={tab.to} to={tab.to} end={tab.to === '/'}>
      <Icon name={tab.icon} size={22} />
      <span>{tab.label}</span>
    </NavLink>)}
  </nav>;
}
