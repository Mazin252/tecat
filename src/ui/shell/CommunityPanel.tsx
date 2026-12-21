import { useEffect, useRef, useState } from 'react';
import { useApp, setState } from '../../core/store';
import { LyricsView, ArtistAbout, UpNext } from '../NowPlayingViews';
import { toggleFavorite } from '../../music/controller';
import type { Track } from '../../music/types';
import { Artwork, Avatar, openMenuAt } from '../common';
import { clockTime, timeAgo, cls } from '../util';
import { IClose, ISend, ISmile, IPlus, IRooms, IDiscord, IHeart, IHeartFill } from '../Icons';
import { roomActions, selfId } from '../../social/rooms';
import { REACTIONS } from '../../core/validate';
import { navigate } from '../router';
import { useNowPlaying } from './Player';
import { trackMenu } from '../TrackList';
import { playTracks } from '../../music/controller';
import { avatarUrl } from '../../social/discord';

export function usePanelMode(): 'room' | 'nowplaying' | 'recent' {
  const room = useApp((s) => !!s.room);
  const view = useApp((s) => s.panelView);
  const t = useNowPlaying();
  if (room && view !== 'nowplaying') return 'room';
  if (t && view !== 'activity') return 'nowplaying';
  return room ? 'room' : 'recent';
}

export function CommunityPanel({ onClose }: { onClose: () => void }) {
  const room = useApp((s) => !!s.room);
  const t = useNowPlaying();
  const mode = usePanelMode();
  const otherLabel = room ? 'Room' : 'Recent';
  return (
    <aside className="community glass" aria-label={mode === 'room' ? 'Room activity' : mode === 'nowplaying' ? 'Now playing' : 'Recently played'}>
      <div className="cp-head">
        {t ? (
          <div className="cp-tabs" role="tablist">
            <button role="tab" aria-selected={mode === 'nowplaying'} className={cls(mode === 'nowplaying' && 'on')} onClick={() => setState({ panelView: 'nowplaying' })}>
              Now playing
            </button>
            <button role="tab" aria-selected={mode !== 'nowplaying'} className={cls(mode !== 'nowplaying' && 'on')} onClick={() => setState({ panelView: 'activity' })}>
              {otherLabel}
            </button>
          </div>
        ) : (
          <h3>{room ? 'Room Activity' : 'Recently Played'}</h3>
        )}
        <button className="icon-btn" onClick={onClose} aria-label="Hide panel">
          <IClose size={16} />
        </button>
      </div>
      {mode === 'room' ? <RoomFeed /> : mode === 'nowplaying' && t ? <NowPlayingPanel t={t} /> : <IdlePanel />}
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

function RoomFeed() {
  const room = useApp((s) => s.room)!;
  const [text, setText] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = listRef.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 160) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [room.feed.length]);
  const send = () => {
    const v = text.trim();
    if (!v) return;
    roomActions.chat(v);
    setText('');
  };
  return (
    <>
      <div className="feed" ref={listRef} role="log" aria-live="polite">
        {room.feed.map((m) => {
          const member = room.members[m.from];
          const isDj = member?.isDj || m.from === room.hostId;
          return m.kind === 'system' ? (
            <div key={m.id} className="feed-sys">
              <span>{m.text}</span>
              <time>{clockTime(m.at)}</time>
            </div>
          ) : (
            <div key={m.id} className={cls('feed-msg', m.from === selfId() && 'mine')}>
              <Avatar src={member?.avatar} name={m.name} size={30} />
              <div>
                <div className="feed-top">
                  <b>{m.name}</b>
                  {isDj && <span className="dj-tag">DJ</span>}
                  <time>{clockTime(m.at)}</time>
                </div>
                <div className="feed-text">{m.text}</div>
              </div>
            </div>
          );
        })}
      </div>
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Message room" maxLength={500} aria-label="Message room" />
        <button
          type="button"
          className="icon-btn"
          aria-label="React to the current song"
          disabled={!room.nowPlaying}
          onClick={(e) => openMenuAt(e.currentTarget, REACTIONS.map((r) => ({ label: r, onSelect: () => roomActions.react(room.nowPlaying!.uid, r) })))}
        >
          <ISmile size={18} />
        </button>
        <button type="submit" className="icon-btn accent" aria-label="Send" disabled={!text.trim()}>
          <ISend size={17} />
        </button>
      </form>
    </>
  );
}

function IdlePanel() {
  const history = useApp((s) => s.history);
  const t = useNowPlaying();
  const user = useApp((s) => s.discord.user);
  const engine = useApp((s) => s.player.engine);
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

      <div className="cp-cta glass-soft">
        <IRooms size={20} />
        <div>
          <b>Listen together</b>
          <p>Open a room, invite friends and vote on what plays next.</p>
        </div>
        <button className="btn small" onClick={() => navigate('/rooms?new=1')}>
          Start
        </button>
      </div>

      {!user && (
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
