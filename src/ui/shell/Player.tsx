import { useEffect, useState } from 'react';
import { useApp, setState, getState } from '../../core/store';
import { advance, cycleRepeat, previous, seek, setVolume, toggleFavorite, toggleMute, togglePlay, toggleShuffle, jumpTo, removeFromQueue, clearQueue, setSleepTimer } from '../../music/controller';
import { LyricsView, ArtistAbout, UpNext } from '../NowPlayingViews';
import * as Q from '../../music/queue';
import { Artwork, openMenuAt } from '../common';
import { trackMenu } from '../TrackList';
import { cls, fmtTime } from '../util';
import { ICollapse, IExpand, IHeart, IHeartFill, IMini, IMore, IMute, INext, IPause, IPlay, IPrev, IQueue, IRepeat, IShuffle, IVolume, IClose, IThumbUp, IThumbDown, IWave, ILyrics, IUsers, IMoon } from '../Icons';
import { roomActions, selfId } from '../../social/rooms';
import { voteCounts } from '../../social/roomModel';
import { REACTIONS } from '../../core/validate';
import type { Track } from '../../music/types';

export function useNowPlaying(): Track | null {
  return useApp((s) => (s.room ? s.room.nowPlaying?.track ?? null : Q.current(s.queue)));
}

export function Seekbar({ compact }: { compact?: boolean }) {
  const position = useApp((s) => s.player.position);
  const duration = useApp((s) => s.player.duration);
  const [drag, setDrag] = useState<number | null>(null);
  const v = drag ?? position;
  const pct = duration ? Math.min(100, (v / duration) * 100) : 0;
  return (
    <div className={cls('seek', compact && 'compact')}>
      <span className="time">{fmtTime(v)}</span>
      <input
        type="range"
        min={0}
        max={duration || 1}
        step={0.5}
        value={v}
        aria-label="Seek"
        aria-valuetext={`${fmtTime(v)} of ${fmtTime(duration)}`}
        style={{ ['--pct' as string]: `${pct}%` }}
        onChange={(e) => setDrag(Number(e.target.value))}
        onPointerUp={() => drag !== null && (seek(drag), setDrag(null))}
        onKeyUp={() => drag !== null && (seek(drag), setDrag(null))}
        disabled={!duration}
      />
      <span className="time">{fmtTime(duration)}</span>
    </div>
  );
}

export function Volume() {
  const volume = useApp((s) => s.player.volume);
  const muted = useApp((s) => s.player.muted);
  const v = muted ? 0 : volume;
  return (
    <div className="volume">
      <button className="icon-btn" onClick={toggleMute} aria-label={muted ? 'Unmute' : 'Mute'}>
        {muted || volume === 0 ? <IMute size={18} /> : <IVolume size={18} />}
      </button>
      <input type="range" min={0} max={100} value={v} aria-label="Volume" style={{ ['--pct' as string]: `${v}%` }} onChange={(e) => setVolume(Number(e.target.value))} />
    </div>
  );
}

export function Transport({ big }: { big?: boolean }) {
  const playing = useApp((s) => s.player.playing);
  const buffering = useApp((s) => s.player.buffering);
  const shuffle = useApp((s) => s.queue.shuffle);
  const repeat = useApp((s) => s.queue.repeat);
  const inRoom = useApp((s) => !!s.room);
  const has = !!useNowPlaying();
  return (
    <div className={cls('transport', big && 'big')}>
      <button className={cls('icon-btn', shuffle && 'on')} onClick={toggleShuffle} aria-label="Shuffle" aria-pressed={shuffle} disabled={inRoom}>
        <IShuffle size={18} />
      </button>
      <button className="icon-btn" onClick={previous} aria-label="Previous" disabled={!has || inRoom}>
        <IPrev size={20} />
      </button>
      <button className={cls('play-btn', buffering && 'buffering')} onClick={togglePlay} aria-label={playing ? 'Pause' : 'Play'} disabled={!has}>
        {playing ? <IPause size={big ? 26 : 20} /> : <IPlay size={big ? 26 : 20} />}
      </button>
      <button className="icon-btn" onClick={() => advance()} aria-label={inRoom ? 'Skip (DJ or vote)' : 'Next'} disabled={!has}>
        <INext size={20} />
      </button>
      <button className={cls('icon-btn', repeat !== 'off' && 'on')} onClick={cycleRepeat} aria-label={`Repeat: ${repeat}`} disabled={inRoom}>
        <IRepeat size={18} />
        {repeat === 'one' && <span className="rep-one">1</span>}
      </button>
    </div>
  );
}

export function PlayerBar({ onQueue, queueOpen }: { onQueue: () => void; queueOpen: boolean }) {
  const t = useNowPlaying();
  const fav = useApp((s) => !!t && s.favorites.some((f) => f.id === t.id));
  const expanded = useApp((s) => s.player.expanded);
  const room = useApp((s) => s.room);
  const error = useApp((s) => s.player.error);
  const counts = voteCounts(room?.nowPlaying ?? null);
  const myVote = room?.nowPlaying?.votes[selfId()] ?? 0;
  return (
    <footer className="playerbar glass" aria-label="Player">
      <div className="pb-left">
        {t ? (
          <>
            <button className="pb-art" onClick={() => setState((s) => ({ player: { ...s.player, expanded: !s.player.expanded } }))} aria-label="Open full player">
              <Artwork key={t.id} src={t.artwork} seed={t.title} size={54} radius={12} className="art-swap" />
            </button>
            <div className="pb-meta">
              <div className="pb-title" title={t.title}>{t.title}</div>
              <div className="pb-artist">{error ? <span className="err">{error}</span> : t.artist}</div>
            </div>
            <div className="pb-pills">
              <button className={cls('icon-btn', fav && 'on')} onClick={() => toggleFavorite(t)} aria-label={fav ? 'Remove from favorites' : 'Add to favorites'}>
                {fav ? <IHeartFill size={17} /> : <IHeart size={17} />}
              </button>
              <button className="icon-btn" onClick={(e) => openMenuAt(e.currentTarget, trackMenu(t))} aria-label="Track options">
                <IMore size={17} />
              </button>
            </div>
          </>
        ) : (
          <div className="pb-empty">
            <IWave size={18} /> Nothing playing — search or paste a YouTube Music link
          </div>
        )}
      </div>

      <div className="pb-center">
        <Transport />
        <Seekbar />
      </div>

      <div className="pb-right">
        {room?.nowPlaying && (
          <div className="vote-pill" role="group" aria-label="Vote on this song">
            <button className={cls('vote down', myVote === -1 && 'on')} onClick={() => roomActions.vote(room.nowPlaying!.uid, myVote === -1 ? 0 : -1)} aria-label="Vote down">
              <IThumbDown size={15} /> {counts.down}
            </button>
            <button className={cls('vote up', myVote === 1 && 'on')} onClick={() => roomActions.vote(room.nowPlaying!.uid, myVote === 1 ? 0 : 1)} aria-label="Vote up">
              {counts.up} <IThumbUp size={15} />
            </button>
          </div>
        )}
        <button className={cls('icon-btn', queueOpen && 'on')} onClick={onQueue} aria-label="Queue" aria-pressed={queueOpen}>
          <IQueue size={18} />
        </button>
        <button className="icon-btn" onClick={() => setState((s) => ({ player: { ...s.player, mini: true, expanded: false } }))} aria-label="Mini player" disabled={!t}>
          <IMini size={18} />
        </button>
        <Volume />
        <button className="icon-btn" onClick={() => setState((s) => ({ player: { ...s.player, expanded: !expanded } }))} aria-label={expanded ? 'Close full player' : 'Open full player'} disabled={!t}>
          {expanded ? <ICollapse size={18} /> : <IExpand size={18} />}
        </button>
      </div>
    </footer>
  );
}

/** The official YouTube player. Always mounted; CSS places it in the dock, the full player or the mini player. */
export function VideoDock() {
  const engine = useApp((s) => s.player.engine);
  const expanded = useApp((s) => s.player.expanded);
  const mini = useApp((s) => s.player.mini);
  // Kept visible while a YouTube track is loaded, as YouTube's player policies expect.
  const mode = mini ? 'mini' : expanded ? 'expanded' : 'dock';
  return (
    <div className={cls('video-dock', `vd-${mode}`, engine !== 'youtube' && 'vd-off')} aria-label="YouTube player">
      <div className="vd-frame">
        {/* Empty mount point: the engine adds YouTube's iframe here outside React's control. */}
        <div id="yt-player-mount" />
      </div>
    </div>
  );
}

export function QueuePanel({ onClose }: { onClose: () => void }) {
  const queue = useApp((s) => s.queue);
  const room = useApp((s) => !!s.room);
  return (
    <div className="queue-panel glass" role="dialog" aria-label="Play queue">
      <div className="qp-head">
        <h3>Up next</h3>
        <div className="row-gap">
          {!!queue.tracks.length && !room && (
            <button className="link-btn" onClick={clearQueue}>
              Clear
            </button>
          )}
          <button className="icon-btn" onClick={onClose} aria-label="Close queue">
            <IClose size={16} />
          </button>
        </div>
      </div>
      {room ? (
        <p className="muted pad">You're in a listening room — its shared queue is on the Listening Rooms page.</p>
      ) : !queue.tracks.length ? (
        <p className="muted pad">Your queue is empty. Use “Add to queue” on any song.</p>
      ) : (
        <ol className="qp-list">
          {queue.tracks.map((t, i) => (
            <li key={`${t.id}-${i}`} className={cls(i === queue.index && 'active', i < queue.index && 'past')} draggable onDragStart={(e) => e.dataTransfer.setData('text/plain', String(i))} onDragOver={(e) => e.preventDefault()} onDrop={(e) => {
              const from = Number(e.dataTransfer.getData('text/plain'));
              if (Number.isFinite(from)) setState((s) => ({ queue: Q.move(s.queue, from, i) }));
            }}>
              <button className="qp-item" onClick={() => jumpTo(i)}>
                <Artwork src={t.artwork} seed={t.title} size={38} radius={8} />
                <span className="tl-text">
                  <span className="tl-name">{t.title}</span>
                  <span className="tl-sub">{t.artist}</span>
                </span>
              </button>
              <button className="icon-btn" onClick={() => removeFromQueue(i)} aria-label={`Remove ${t.title}`}>
                <IClose size={14} />
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export function ExpandedPlayer() {
  const expanded = useApp((s) => s.player.expanded);
  const t = useNowPlaying();
  const engine = useApp((s) => s.player.engine);
  const room = useApp((s) => s.room);
  const tab = useApp((s) => s.exTab);
  const fav = useApp((s) => !!t && s.favorites.some((f) => f.id === t.id));
  useEffect(() => {
    if (!expanded) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setState((s) => ({ player: { ...s.player, expanded: false } }));
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [expanded]);
  const ti = expanded ? 0 : -1;
  return (
    <div className={cls('expanded', expanded && 'open')} aria-hidden={!expanded} role="dialog" aria-label="Full player">
      <div className="ex-bg" style={t?.artwork ? { backgroundImage: `url("${t.artwork}")` } : undefined} />
      <button className="icon-btn ex-close" onClick={() => setState((s) => ({ player: { ...s.player, expanded: false } }))} aria-label="Close full player" tabIndex={ti}>
        <ICollapse size={20} />
      </button>
      {t && expanded && (
        <div className="ex-grid">
          <div className="ex-left">
            <div className="ex-stage">
              {engine !== 'youtube' && <Artwork key={t.id} src={t.artwork} seed={t.title} className="ex-art art-swap" radius={24} />}
            </div>
            <div className="ex-meta">
              <div className="tl-text">
                <div className="kicker">{room ? `Listening in ${room.name}` : 'Now playing'}</div>
                <h1 className="ex-title">{t.title}</h1>
                <button className="ex-artist artist-link" onClick={() => setState({ exTab: 'artist' })}>
                  {t.artist}
                </button>
              </div>
              <button className={cls('icon-btn round', fav && 'on')} onClick={() => toggleFavorite(t)} aria-label={fav ? 'Remove from favorites' : 'Add to favorites'} tabIndex={ti}>
                {fav ? <IHeartFill size={18} /> : <IHeart size={18} />}
              </button>
              <button className="icon-btn round" onClick={(e) => openMenuAt(e.currentTarget, trackMenu(t))} aria-label="More" tabIndex={ti}>
                <IMore size={18} />
              </button>
            </div>
            <Seekbar />
            <Transport big />
            <div className="ex-row">
              <Volume />
              <SleepTimerButton />
            </div>
            {room?.nowPlaying && (
              <div className="reaction-bar" role="group" aria-label="React">
                {REACTIONS.map((e) => (
                  <button key={e} onClick={() => roomActions.react(room.nowPlaying!.uid, e)} aria-label={`React ${e}`} tabIndex={ti}>
                    {e}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="ex-right">
            <div className="ex-tabs" role="tablist">
              {([['lyrics', 'Lyrics', <ILyrics size={16} />], ['artist', 'Artist', <IUsers size={16} />], ['next', 'Up next', <IQueue size={16} />]] as const).map(([k, label, icon]) => (
                <button key={k} role="tab" aria-selected={tab === k} className={cls('tab', tab === k && 'on')} onClick={() => setState({ exTab: k })} tabIndex={ti}>
                  {icon} {label}
                </button>
              ))}
            </div>
            <div className="ex-tab-body">
              {tab === 'lyrics' && <LyricsView track={t} />}
              {tab === 'artist' && <ArtistAbout track={t} />}
              {tab === 'next' && <UpNext />}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Sleep timer (Spotify/Apple Music idea): pause after N minutes or at the end of the song. */
export function SleepTimerButton() {
  const sleepAt = useApp((s) => s.sleepAt);
  const [, force] = useState(0);
  useEffect(() => {
    if (!sleepAt) return;
    const iv = setInterval(() => force((x) => x + 1), 15_000);
    return () => clearInterval(iv);
  }, [sleepAt]);
  const left = sleepAt && sleepAt > 0 ? Math.max(1, Math.round((sleepAt - Date.now()) / 60000)) : null;
  return (
    <button
      className={cls('icon-btn', !!sleepAt && 'on')}
      aria-label={sleepAt ? (sleepAt < 0 ? 'Sleep timer: end of song' : `Sleep timer: ${left} min left`) : 'Sleep timer'}
      title={sleepAt ? (sleepAt < 0 ? 'Stops at the end of this song' : `Stops in ${left} min`) : 'Sleep timer'}
      onClick={(e) =>
        openMenuAt(e.currentTarget, [
          ...[15, 30, 45, 60].map((m) => ({ label: `${m} minutes`, onSelect: () => setSleepTimer(m) })),
          { label: 'End of this song', onSelect: () => setSleepTimer(-1) },
          { label: 'Turn off', onSelect: () => setSleepTimer(0), disabled: !sleepAt },
        ])
      }
    >
      <IMoon size={17} />
    </button>
  );
}

export function MiniPlayer() {
  const t = useNowPlaying();
  const engine = useApp((s) => s.player.engine);
  const close = () => setState((s) => ({ player: { ...s.player, mini: false } }));
  return (
    <div className="mini-player glass" role="region" aria-label="Mini player">
      <div className="mini-top">
        <div className="brand-mark small" aria-hidden />
        <span className="muted">Tecat mini player</span>
        <button className="icon-btn" onClick={close} aria-label="Back to full app">
          <IExpand size={16} />
        </button>
      </div>
      <div className="mini-stage">{engine !== 'youtube' && t && <Artwork src={t.artwork} seed={t.title} className="mini-art" radius={16} />}</div>
      <div className="mini-meta">
        <div className="pb-title">{t?.title ?? 'Nothing playing'}</div>
        <div className="pb-artist">{t?.artist ?? ''}</div>
      </div>
      <Seekbar compact />
      <Transport />
    </div>
  );
}

export function useKeyboardShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      const ctrl = e.ctrlKey || e.metaKey;
      if (e.code === 'Space' && !ctrl) {
        e.preventDefault();
        togglePlay();
      } else if (ctrl && e.key === 'ArrowRight') advance();
      else if (ctrl && e.key === 'ArrowLeft') previous();
      else if (ctrl && e.key === 'ArrowUp') (e.preventDefault(), setVolume(Math.min(100, getState().player.volume + 5)));
      else if (ctrl && e.key === 'ArrowDown') (e.preventDefault(), setVolume(Math.max(0, getState().player.volume - 5)));
      else if (!ctrl && e.key.toLowerCase() === 'm') toggleMute();
      else if (!ctrl && e.key.toLowerCase() === 'f') setState((s) => ({ player: { ...s.player, expanded: !s.player.expanded } }));
      else if (ctrl && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        document.getElementById('global-search')?.focus();
      } else if (!ctrl && e.key.toLowerCase() === 'l') {
        const t = Q.current(getState().queue);
        if (t) toggleFavorite(t);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
