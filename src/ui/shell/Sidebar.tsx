import { useState } from 'react';
import { useApp, updateSettings, displayName } from '../../core/store';
import { navigate, useLocation, type Route } from '../router';
import { cls } from '../util';
import { Avatar } from '../common';
import { avatarUrl } from '../../social/discord';
import { IHome, IMusic, ICommunity, IRooms, ILibrary, IActivity, IDownload, ISettings, ISearch, IChevronL, IPlus, IWave, ICompass } from '../Icons';
import { useUnread } from '../RoomChat';
import { createPlaylist } from '../../music/library';

const NAV: { path: Route; label: string; icon: (p: { size?: number }) => React.ReactNode }[] = [
  { path: '/', label: 'Home', icon: IHome },
  { path: '/music', label: 'Music', icon: IMusic },
  { path: '/explore', label: 'Explore', icon: ICompass },
  { path: '/community', label: 'Community', icon: ICommunity },
  { path: '/rooms', label: 'Listening Rooms', icon: IRooms },
  { path: '/library', label: 'Library', icon: ILibrary },
  { path: '/activity', label: 'Activity', icon: IActivity },
  { path: '/downloads', label: 'Downloads', icon: IDownload },
];

export function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const { path, params } = useLocation();
  const [q, setQ] = useState(params.get('q') ?? '');
  const playlists = useApp((s) => s.playlists);
  const room = useApp((s) => (s.room ? { code: s.room.code, name: s.room.name, n: Object.keys(s.room.members).length } : null));
  const unread = useUnread();
  const discordUser = useApp((s) => s.discord.user);
  const discordStatus = useApp((s) => s.discord.status);
  useApp((s) => s.settings.displayName);
  const me = useApp((s) => s.cloud.me?.user ?? null);
  const g = useApp((s) => ({ status: s.google.status, user: s.google.user, liked: s.google.liked.length }));

  return (
    <aside className={cls('sidebar glass', collapsed && 'collapsed')} aria-label="Main navigation">
      <div className="brand">
        <div className="brand-mark" aria-hidden />
        <span className="brand-name">Tecat</span>
        <button className="icon-btn collapse-btn" onClick={onToggle} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
          <IChevronL size={16} />
        </button>
      </div>

      <form
        className="side-search"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (q.trim()) navigate(`/music?q=${encodeURIComponent(q.trim())}`);
        }}
      >
        <ISearch size={17} />
        <input id="global-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search or paste a link…" aria-label="Search music" />
      </form>

      <div className="side-scroll">
        <div className="side-label">
          Menu <span className="count">{NAV.length + 1}</span>
        </div>
        <nav>
          {NAV.map(({ path: p, label, icon: Icon }) => (
            <a
              key={p}
              href={p}
              className={cls('nav-item', path === p && 'active')}
              aria-current={path === p ? 'page' : undefined}
              title={collapsed ? label : undefined}
              onClick={(e) => {
                e.preventDefault();
                navigate(p);
              }}
            >
              <Icon size={19} />
              <span>{label}</span>
              {p === '/rooms' && room && (unread ? <span className="nav-live" aria-label={`${unread} new messages`}>{unread > 99 ? '99+' : unread}</span> : <span className="nav-live">LIVE</span>)}
            </a>
          ))}
        </nav>

        {g.liked > 0 && (
          <a className={cls('side-sub liked-link', path === '/library' && params.get('tab') === 'youtube' && 'active')} href="/library?tab=youtube" onClick={(e) => (e.preventDefault(), navigate('/library?tab=youtube'))}>
            <span className="liked-ico" aria-hidden>♥</span>
            <span>Liked songs</span>
            <em>{g.liked}</em>
          </a>
        )}

        <div className="side-label">
          Rooms
          <button className="icon-btn tiny" aria-label="New listening room" onClick={() => navigate('/rooms?new=1')}>
            <IPlus size={14} />
          </button>
        </div>
        {room ? (
          <a className="side-sub active" href="/rooms" onClick={(e) => (e.preventDefault(), navigate('/rooms'))}>
            <IWave size={15} />
            <span>{room.name}</span>
            <em>{room.n}</em>
          </a>
        ) : (
          <div className="side-hint">No active room</div>
        )}

        <div className="side-label">
          Playlists <span className="count">{playlists.length}</span>
          <button className="icon-btn tiny" aria-label="New playlist" onClick={() => createPlaylist(`Playlist ${playlists.length + 1}`)}>
            <IPlus size={14} />
          </button>
        </div>
        {playlists.slice(0, 30).map((p) => (
          <a key={p.id} className={cls('side-sub', params.get('playlist') === p.id && path === '/library' && 'active')} href={`/library?playlist=${p.id}`} onClick={(e) => (e.preventDefault(), navigate(`/library?playlist=${p.id}`))}>
            <span>{p.name}</span>
            <em>{p.tracks.length}</em>
          </a>
        ))}
      </div>

      <div className="side-foot">
        <a href="/download" className="get-app" onClick={(e) => (e.preventDefault(), navigate('/download'))}>
          <IDownload size={17} />
          <span>Get the app</span>
        </a>
        <a
          href="/settings"
          className={cls('profile-chip', path === '/settings' && 'active')}
          onClick={(e) => {
            e.preventDefault();
            navigate('/settings');
          }}
          aria-label="Settings and profile"
        >
          <Avatar src={me?.avatar ?? g.user?.avatar ?? avatarUrl(discordUser)} name={displayName()} size={36} />
          <span className="pc-text">
            <span className="pc-name">{displayName()}</span>
            <span className="pc-sub">{me ? 'Signed in' : g.status === 'connected' ? 'Google account' : g.user ? 'Google · reconnect' : discordStatus === 'connected' ? 'Discord connected' : 'Not signed in'}</span>
          </span>
          <ISettings size={18} />
        </a>
      </div>
    </aside>
  );
}

export function useSidebarCollapsed(): [boolean, () => void] {
  const collapsed = useApp((s) => s.settings.sidebarCollapsed);
  return [collapsed, () => updateSettings({ sidebarCollapsed: !collapsed })];
}
