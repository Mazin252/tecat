import { memo } from 'react';
import type { Track } from '../music/types';
import { useApp, getState, setState } from '../core/store';
import { Artwork, openMenu, openMenuAt, type MenuItem } from './common';
import { fmtTime, cls } from './util';
import { IHeart, IHeartFill, IMore, IPlay, IQueue, ILink, IExternal, IPlus, IRooms, IDiscord, IMusic, ITrash, IWave } from './Icons';
import { startRadio, addToQueue, playNextTrack, playTracks, toggleFavorite } from '../music/controller';
import { addToPlaylist, createPlaylist } from '../music/library';
import { copyText, shareTrackToDiscord, trackUrl } from '../social/share';
import { roomActions } from '../social/rooms';
import { navigate } from './router';

export function trackMenu(t: Track, extra: MenuItem[] = []): MenuItem[] {
  const s = getState();
  const fav = s.favorites.some((f) => f.id === t.id);
  const url = trackUrl(t);
  const items: MenuItem[] = [
    { label: 'Play now', icon: <IPlay size={16} />, onSelect: () => playTracks([t]) },
    { label: s.room ? 'Add to room queue' : 'Play next', icon: <IQueue size={16} />, onSelect: () => (s.room ? roomActions.add(t) : playNextTrack(t)) },
    { label: 'Start radio', icon: <IWave size={16} />, onSelect: () => startRadio(t), disabled: !!s.room || t.source !== 'youtube' },
    { label: 'Add to queue', icon: <IPlus size={16} />, onSelect: () => addToQueue([t]), disabled: !!s.room },
    {
      label: 'Add to playlist',
      icon: <IMusic size={16} />,
      submenu: [
        { label: 'New playlist…', icon: <IPlus size={16} />, onSelect: () => createPlaylist(`${t.artist} mix`, [t]) },
        ...s.playlists.map((p) => ({ label: p.name, onSelect: () => addToPlaylist(p.id, [t]) })),
      ],
    },
    { label: fav ? 'Remove from favorites' : 'Add to favorites', icon: fav ? <IHeartFill size={16} /> : <IHeart size={16} />, onSelect: () => toggleFavorite(t) },
    { divider: true, label: '' },
    ...(s.secrets.webhook ? [{ label: 'Share to Discord', icon: <IDiscord size={16} />, onSelect: () => shareTrackToDiscord(t), disabled: t.source !== 'youtube' }] : []),
    { label: 'Copy link', icon: <ILink size={16} />, onSelect: () => url && copyText(url), disabled: !url },
    { label: 'Open on YouTube Music', icon: <IExternal size={16} />, onSelect: () => url && window.open(url, '_blank', 'noopener'), disabled: !url },
  ];
  if (t.channelId) items.push({ label: 'Go to artist', icon: <IRooms size={16} />, onSelect: () => navigate(`/music?artist=${t.channelId}`) });
  if (extra.length) items.push({ divider: true, label: '' }, ...extra);
  return items;
}

interface Props {
  tracks: Track[];
  /** Play the list starting at i (defaults to replacing the queue with this list). */
  onPlay?: (i: number) => void;
  onRemove?: (i: number) => void;
  removeLabel?: string;
  showHeader?: boolean;
  dense?: boolean;
  activeIndex?: number;
  meta?: (t: Track, i: number) => React.ReactNode;
}

export function TrackList({ tracks, onPlay, onRemove, removeLabel = 'Remove', showHeader = true, dense, activeIndex, meta }: Props) {
  const currentId = useApp((s) => (s.room ? s.room.nowPlaying?.track.id : s.queue.tracks[s.queue.index]?.id));
  const playing = useApp((s) => s.player.playing);
  const favIds = useApp((s) => s.favorites.map((f) => f.id).join('|'));
  const play = (i: number) => (onPlay ? onPlay(i) : playTracks(tracks, i));
  return (
    <div className={cls('tracklist', dense && 'dense')} role="table" aria-label="Tracks">
      {showHeader && (
        <div className="tl-row tl-head" role="row">
          <span>#</span>
          <span>Title</span>
          <span className="tl-artist">Artist</span>
          <span className="tl-dur">Time</span>
          <span />
        </div>
      )}
      {tracks.map((t, i) => (
        <Row
          key={`${t.id}-${i}`}
          t={t}
          i={i}
          active={activeIndex !== undefined ? activeIndex === i : t.id === currentId}
          playing={playing}
          fav={favIds.includes(t.id)}
          onPlay={play}
          onRemove={onRemove}
          removeLabel={removeLabel}
          meta={meta?.(t, i)}
        />
      ))}
    </div>
  );
}

const Row = memo(function Row({ t, i, active, playing, fav, onPlay, onRemove, removeLabel, meta }: { t: Track; i: number; active: boolean; playing: boolean; fav: boolean; onPlay: (i: number) => void; onRemove?: (i: number) => void; removeLabel: string; meta?: React.ReactNode }) {
  const extra: MenuItem[] = onRemove ? [{ label: removeLabel, icon: <ITrash size={16} />, danger: true, onSelect: () => onRemove(i) }] : [];
  return (
    <div
      className={cls('tl-row', active && 'active')}
      role="row"
      tabIndex={0}
      style={{ animationDelay: `${Math.min(i, 14) * 22}ms` }}
      onClick={(e) => {
        // Click anywhere on the row (not on its buttons) plays it and shows lyrics + artist.
        if ((e.target as HTMLElement).closest('button')) return;
        playAndShow(onPlay, i);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') playAndShow(onPlay, i);
        if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) openMenuAt(e.currentTarget, trackMenu(t, extra));
      }}
      onContextMenu={(e) => openMenu(e, trackMenu(t, extra))}
    >
      <span className="tl-num">
        {active && playing ? <span className="eq" aria-label="Playing"><i /><i /><i /></span> : <span className="tl-idx">{String(i + 1).padStart(2, '0')}</span>}
        <button className="tl-play" aria-label={`Play ${t.title}`} onClick={() => playAndShow(onPlay, i)}>
          <IPlay size={14} />
        </button>
      </span>
      <span className="tl-title">
        <Artwork src={t.artwork} seed={t.title} size={40} radius={9} />
        <span className="tl-text">
          <span className="tl-name">{t.title}</span>
          <span className="tl-sub">{t.source === 'local' ? 'Local file' : t.artist}</span>
        </span>
      </span>
      <span className="tl-artist">
        {meta ?? (t.source === 'youtube' ? (
          <button className="artist-link" onClick={() => navigate(t.channelId ? `/music?artist=${t.channelId}` : `/music?q=${encodeURIComponent(t.artist)}`)}>
            {t.artist}
          </button>
        ) : (
          t.artist
        ))}
      </span>
      <span className="tl-dur">{t.durationSec ? fmtTime(t.durationSec) : '—'}</span>
      <span className="tl-actions">
        <button className={cls('icon-btn', fav && 'on')} aria-label={fav ? 'Remove from favorites' : 'Add to favorites'} onClick={() => toggleFavorite(t)}>
          {fav ? <IHeartFill size={16} /> : <IHeart size={16} />}
        </button>
        <button className="icon-btn" aria-label="More options" onClick={(e) => openMenuAt(e.currentTarget, trackMenu(t, extra))}>
          <IMore size={16} />
        </button>
      </span>
    </div>
  );
});


function playAndShow(onPlay: (i: number) => void, i: number) {
  onPlay(i);
  setState({ panelView: 'nowplaying' });
  if (!document.documentElement.classList.contains('has-panel') || window.matchMedia('(max-width: 980px)').matches) {
    // No side panel on small screens: open the full player (lyrics / artist tabs) instead.
    setState((s) => ({ player: { ...s.player, expanded: true }, settings: s.settings }));
  }
}
