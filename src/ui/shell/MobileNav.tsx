import { navigate, useLocation, type Route } from '../router';
import { useUnread } from '../RoomChat';
import { cls } from '../util';
import { IHome, IMusic, IRooms, ILibrary, ISettings } from '../Icons';

const TABS: { path: Route; label: string; icon: (p: { size?: number }) => React.ReactNode }[] = [
  { path: '/', label: 'Home', icon: IHome },
  { path: '/music', label: 'Search', icon: IMusic },
  { path: '/rooms', label: 'Rooms', icon: IRooms },
  { path: '/library', label: 'Library', icon: ILibrary },
  { path: '/settings', label: 'Settings', icon: ISettings },
];

/** Bottom tab bar shown on phones (Android app / narrow windows). */
export function MobileNav() {
  const { path } = useLocation();
  const unread = useUnread();
  return (
    <nav className="mobile-nav glass" aria-label="Main">
      {TABS.map(({ path: p, label, icon: Icon }) => (
        <a key={p} href={p} className={cls('mn-item', path === p && 'active')} aria-current={path === p ? 'page' : undefined} onClick={(e) => (e.preventDefault(), navigate(p))}>
          <Icon size={22} />
          <span>{label}</span>
          {p === '/rooms' && unread > 0 && <b className="mn-badge" aria-label={`${unread} new messages`}>{unread > 99 ? '99+' : unread}</b>}
        </a>
      ))}
    </nav>
  );
}
