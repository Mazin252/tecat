import { useEffect, useRef, useState } from 'react';
import { useApp, setState } from '../../core/store';
import { LyricsView, ArtistAbout, UpNext } from '../NowPlayingViews';
import { toggleFavorite } from '../../music/controller';
import type { Track } from '../../music/types';
import { Artwork, Avatar, openMenuAt } from '../common';
import { timeAgo, cls } from '../util';
import { IClose, IPlus, IRooms, IDiscord, IHeart, IHeartFill } from '../Icons';
import { navigate, useLocation } from '../router';
import { RoomChat, useUnread } from '../RoomChat';
import { useNowPlaying } from './Player';
import { trackMenu } from '../TrackList';
import { playTracks } from '../../music/controller';
import { avatarUrl, useDiscordOn } from '../../social/discord';

export function usePanelMode(): 'room' | 'nowplaying' | 'recent' {
  const room = useApp((s) => !!s.room);
  const view = useApp((s) => s.panelView);
  const t = useNowPlaying();
  // The Rooms page has the chat itself, so the panel shows the song there.
  const onPage = useLocation().path === '/rooms';
  if (room && view === 'auto' && !onPage) return 'room';
  if (t && view !== 'activity') return 'nowplaying';
  return room && !onPage ? 'room' : 'recent';
}

export function CommunityPanel({ onClose }: { onClose: () => void }) {
  const room = useApp((s) => !!s.room);
  const t = useNowPlaying();
  const mode = usePanelMode();
  const unread = useUnread();
  const onPage = useLocation().path === '/rooms';
  const otherLabel = room && !onPage ? 'Chat' : 'Recent';
  return (
    <aside className="community glass" aria-label={mode === 'room' ? 'Room chat' : mode === 'nowplaying' ? 'Now playing' : 'Recently played'}>
      <div className="cp-head">
        {t ? (
          <div className="cp-tabs" role="tablist">
            <button role="tab" aria-selected={mode === 'nowplaying'} className={cls(mode === 'nowplaying' && 'on')} onClick={() => setState({ panelView: 'nowplaying' })}>
              Now playing
            </button>
            <button role="tab" aria-selected={mode !== 'nowplaying'} className={cls(mode !== 'nowplaying' && 'on')} onClick={() => setState({ panelView: 'activity' })}>
              {otherLabel}
              {otherLabel === 'Chat' && unread > 0 && <em className="cp-badge">{unread > 99 ? '99+' : unread}</em>}
            </button>
          </div>
        ) : (
          <h3>{mode === 'room' ? 'Room chat' : 'Recently Played'}</h3>
        )}
        <button className="icon-btn" onClick={onClose} aria-label="Hide panel">
          <IClose size={16} />
        </button>
      </div>
      {mode === 'room' ? <RoomPanel /> : mode === 'nowplaying' && t ? <NowPlayingPanel t={t} /> : <IdlePanel />}
    </aside>
  );
}

function NowPlayingPanel({ t }: { t: Track }) {
  const engine = useApp((s) => s.player.engine);
  const fav = useApp((s) => s.favorites.some((f) => f.id === t.id));
  const openFull = (tab: 'lyrics' | 'artist' | 'next') => setState((s) => ({ exTab: tab, player: { ...s.player, expanded: true } }));
  return (
    <div className="cp-body np-panel">
      {engine === 'youtube' ? <div className="np-video-space" aria-hidden /> : <Artwork key={t.id} src={t.artwork} seed={t.title} className="np-art art-swap" radius={18} />}
      <div className="np-title-row">
        <span className="tl-text">
          <span className="np-title">{t.title}</span>
          <button className="artist-link tl-sub" onClick={() => openFull('artist')}>
            {t.artist}
          </button>
        </span>
        <button className={cls('icon-btn', fav && 'on')} onClick={() => toggleFavorite(t)} aria-label={fav ? 'Remove from favorites' : 'Add to favorites'}>
          {fav ? <IHeartFill size={18} /> : <IHeart size={18} />}
        </button>
        <button className="icon-btn" onClick={(e) => openMenuAt(e.currentTarget, trackMenu(t))} aria-label="More options">
          <IPlus size={18} />
        </button>
      </div>
      <div className="np-card-box lyrics-box">
        <div className="np-box-head">
          <b>Lyrics</b>
          <button className="link-btn" onClick={() => openFull('lyrics')}>
            Full screen
          </button>
        </div>
        <LyricsView track={t} compact />
      </div>
      <div className="np-card-box">
        <ArtistAbout track={t} />
      </div>
      <div className="np-card-box">
        <div className="np-box-head">
          <b>Next in queue</b>
          <button className="link-btn" onClick={() => openFull('next')}>
            Open queue
          </button>
        </div>
        <UpNext limit={5} />
      </div>
    </div>
  );
}

function RoomPanel() {
  const video = useApp((s) => s.player.engine === 'youtube');
  return (
    <>
      {video && <div className="np-video-space in-chat" aria-hidden />}
      <RoomChat />
    </>
  );
}

function IdlePanel() {
  const history = useApp((s) => s.history);
  const t = useNowPlaying();
  const user = useApp((s) => s.discord.user);
  const engine = useApp((s) => s.player.engine);
  const inRoom = useApp((s) => !!s.room);
  const discordOn = useDiscordOn();
  const recent: typeof history = [];
  const seen = new Set<string>();
  for (let i = history.length - 1; i >= 0 && recent.length < 6; i--) {
    if (!seen.has(history[i].track.id)) {
      seen.add(history[i].track.id);
      recent.push(history[i]);
    }
  }
  return (
    <div className="cp-body">
      {recent.length ? (
        <div className="played">
          {recent.map((h) => (
            <button key={h.track.id + h.at} className="played-row" onClick={() => playTracks([h.track])}>
              <Artwork src={h.track.artwork} seed={h.track.title} size={42} radius={10} />
              <span className="tl-text">
                <span className="tl-name">{h.track.title}</span>
                <span className="tl-sub">{h.track.artist}</span>
              </span>
              <time>{timeAgo(h.at)}</time>
            </button>
          ))}
        </div>
      ) : (
        <p className="muted">Songs you play show up here.</p>
      )}

      {!inRoom && <div className="cp-cta glass-soft">
        <IRooms size={20} />
        <div>
          <b>Listen together</b>
          <p>Open a room, invite friends and vote on what plays next.</p>
        </div>
        <button className="btn small" onClick={() => navigate('/rooms?new=1')}>
          Start
        </button>
      </div>}

      {!user && discordOn && (
        <button className="cp-discord" onClick={() => navigate('/community')}>
          <IDiscord size={18} /> Connect Discord to see your servers
        </button>
      )}
      {user && (
        <div className="cp-discord on">
          <Avatar src={avatarUrl(user)} name={user.global_name ?? user.username} size={26} /> {user.global_name ?? user.username}
        </div>
      )}

      {t && engine !== 'youtube' && (
        <div className="np-card">
          <Artwork key={t.id} src={t.artwork} seed={t.title} className="np-art art-swap" radius={18} />
          <div className="np-foot">
            <span className="tl-text">
              <span className="tl-name">{t.title}</span>
              <span className="tl-sub">{t.artist}</span>
            </span>
            <button className="round-btn" onClick={(e) => openMenuAt(e.currentTarget, trackMenu(t))} aria-label="More for current track">
              <IPlus size={18} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Floating emoji bursts for local and remote reactions. */
export function ReactionLayer() {
  const [bursts, setBursts] = useState<{ id: number; emoji: string; x: number }[]>([]);
  const nowUid = useApp((s) => s.room?.nowPlaying?.uid ?? null);
  const counts = useApp((s) => (s.room?.nowPlaying ? s.room.reactions[s.room.nowPlaying.uid] : undefined));
  const prev = useRef<{ uid: string | null; c: Record<string, number> }>({ uid: null, c: {} });
  const spawn = (emoji: string) => {
    const id = Math.random();
    setBursts((b) => [...b.slice(-24), { id, emoji, x: 10 + Math.random() * 80 }]);
    setTimeout(() => setBursts((b) => b.filter((x) => x.id !== id)), 2600);
  };
  useEffect(() => {
    const c = counts ?? {};
    if (prev.current.uid === nowUid) {
      for (const [e, n] of Object.entries(c)) {
        const diff = Math.min(5, n - (prev.current.c[e] ?? 0));
        for (let i = 0; i < diff; i++) setTimeout(() => spawn(e), i * 120);
      }
    }
    prev.current = { uid: nowUid, c: { ...c } };
  }, [counts, nowUid]);
  return (
    <div className="reaction-layer" aria-hidden>
      {bursts.map((b) => (
        <span key={b.id} style={{ left: `${b.x}%` }}>
          {b.emoji}
        </span>
      ))}
    </div>
  );
}
