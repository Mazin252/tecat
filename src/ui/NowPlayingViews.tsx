import { useEffect, useRef } from 'react';
import { useApp, setState } from '../core/store';
import type { Track } from '../music/types';
import { useAsync } from './useAsync';
import { fetchLyrics, activeLine } from '../music/lyrics';
import { ytAuth } from '../music/auth';
import * as YT from '../music/youtube';
import { seek, playTracks, jumpTo } from '../music/controller';
import { mixTracks } from '../music/recommend';
import { Artwork, Avatar, Skeleton } from './common';
import { navigate } from './router';
import { cls } from './util';
import { connectGoogle, googleSignInAvailable } from '../music/google';
import { IPlay, IGoogle } from './Icons';

export function LyricsView({ track, compact }: { track: Track; compact?: boolean }) {
  const enabled = useApp((s) => s.settings.lyrics);
  const res = useAsync((signal) => (enabled && track.source === 'youtube' ? fetchLyrics(track, signal) : Promise.resolve(null)), [track.id, enabled]);
  const position = useApp((s) => s.player.position);
  const box = useRef<HTMLDivElement>(null);
  const lines = res.data?.synced ?? null;
  const active = lines ? activeLine(lines, position) : -1;
  useEffect(() => {
    const el = box.current?.querySelector<HTMLElement>('.ly-line.on');
    if (el && box.current) box.current.scrollTo({ top: el.offsetTop - box.current.clientHeight * 0.35, behavior: 'smooth' });
  }, [active]);

  if (!enabled) return <p className="muted">Lyrics are turned off in Settings.</p>;
  if (track.source !== 'youtube') return <p className="muted">No lyrics for local files.</p>;
  if (res.loading)
    return (
      <div className="lyrics">
        {[80, 60, 72, 50, 66].map((w, i) => (
          <Skeleton key={i} w={`${w}%`} h={compact ? 16 : 26} style={{ margin: '10px 0' }} />
        ))}
      </div>
    );
  if (res.error) return <p className="muted">Lyrics couldn’t be loaded right now.</p>;
  if (!res.data) return <p className="muted">No lyrics found for this song.</p>;
  if (res.data.instrumental && !lines && !res.data.plain) return <p className="muted">♪ Instrumental</p>;
  return (
    <div className={cls('lyrics', compact && 'compact', lines && 'synced')} ref={box}>
      {lines
        ? lines.map((l, i) => (
            <button key={i} className={cls('ly-line', i === active && 'on', i < active && 'past')} onClick={() => seek(l.time)} disabled={!l.text}>
              {l.text || '♪'}
            </button>
          ))
        : res.data.plain!.split('\n').map((l, i) => (
            <p key={i} className="ly-plain">
              {l || ' '}
            </p>
          ))}
      <p className="ly-credit">Lyrics from LRCLIB</p>
    </div>
  );
}

export function ArtistAbout({ track }: { track: Track }) {
  const signedIn = useApp((s) => s.secrets.ytApiKey || s.google.status === 'connected');
  const res = useAsync(async (signal) => {
    if (!track.channelId) return null;
    const auth = await ytAuth();
    if (!auth) return null;
    return YT.channel(track.channelId, auth, signal);
  }, [track.channelId, signedIn]);
  const info = res.data;
  const playMix = async () => playTracks(await mixTracks({ id: `artist:${track.artist}`, kind: 'artist', artist: track.artist, title: '', subtitle: '', artwork: [], hue: 0 }));
  return (
    <div className="about-artist">
      <div className="aa-banner" style={info?.artwork ? { backgroundImage: `url("${info.artwork}")` } : undefined}>
        <div className="aa-head">
          {res.loading && track.channelId ? <Skeleton w={72} h={72} r={999} /> : <Avatar src={info?.artwork} name={info?.name ?? track.artist} size={72} />}
          <div>
            <div className="kicker">About the artist</div>
            <h3>{info?.name ?? track.artist}</h3>
            {info?.subscribers && <div className="muted small">{Intl.NumberFormat(undefined, { notation: 'compact' }).format(info.subscribers)} followers on YouTube</div>}
          </div>
        </div>
      </div>
      {info?.description && <p className="aa-desc">{info.description.slice(0, 420)}{info.description.length > 420 ? '…' : ''}</p>}
      {!signedIn && (
        <p className="muted small">
          Sign in with Google to see the full artist profile.{' '}
          {googleSignInAvailable() && (
            <button className="link-btn inline" onClick={connectGoogle}>
              <IGoogle size={12} /> Sign in
            </button>
          )}
        </p>
      )}
      <div className="row-gap wrap">
        {track.channelId && (
          <button className="btn small" onClick={() => (navigate(`/music?artist=${track.channelId}`), closeExpanded())}>
            View artist
          </button>
        )}
        {!track.channelId && (
          <button className="btn small" onClick={() => (navigate(`/music?q=${encodeURIComponent(track.artist)}`), closeExpanded())}>
            Find artist
          </button>
        )}
        <button className="btn small ghost" onClick={playMix}>
          <IPlay size={13} /> {track.artist} Mix
        </button>
      </div>
    </div>
  );
}

function closeExpanded() {
  setState((x) => ({ player: { ...x.player, expanded: false } }));
}

export function UpNext({ limit = 20 }: { limit?: number }) {
  const queue = useApp((s) => s.queue);
  const room = useApp((s) => s.room);
  if (room)
    return room.queue.length ? (
      <div className="upnext">
        {room.queue.slice(0, limit).map((q) => (
          <div key={q.uid} className="ex-next-row">
            <Artwork src={q.track.artwork} seed={q.track.title} size={40} radius={9} />
            <span className="tl-text">
              <span className="tl-name">{q.track.title}</span>
              <span className="tl-sub">{q.track.artist}</span>
            </span>
          </div>
        ))}
      </div>
    ) : (
      <p className="muted">The room queue is empty.</p>
    );
  const next = queue.tracks.slice(queue.index + 1, queue.index + 1 + limit);
  if (!next.length) return <p className="muted">Nothing queued. Tecat stops after this song.</p>;
  return (
    <div className="upnext">
      {next.map((t, i) => (
        <button key={`${t.id}-${i}`} className="ex-next-row" onClick={() => jumpTo(queue.index + 1 + i)}>
          <Artwork src={t.artwork} seed={t.title} size={40} radius={9} />
          <span className="tl-text">
            <span className="tl-name">{t.title}</span>
            <span className="tl-sub">{t.artist}</span>
          </span>
        </button>
      ))}
    </div>
  );
}
