import { useEffect, useState } from 'react';
import { useApp } from '../../core/store';
import { useLocation, navigate } from '../router';
import { useAsync } from '../useAsync';
import { ytAuth } from '../../music/auth';
import * as YT from '../../music/youtube';
import { parseYouTubeLink } from '../../core/validate';
import { Artwork, Empty, RowsSkeleton, SectionHead, Skeleton, openMenuAt } from '../common';
import { TrackList } from '../TrackList';
import { LinkBox, playFromLink } from './Home';
import { addToQueue, playTracks } from '../../music/controller';
import { createPlaylist } from '../../music/library';
import { copyText, playlistUrl, sharePlaylistToDiscord, artistUrl } from '../../social/share';
import { recentTracks } from '../../music/library';
import { IPlay, IShuffle, IMore, IDiscord, ILink, IExternal, IPlus, ISearch, IYouTube } from '../Icons';
import { cls } from '../util';
import type { PlaylistSummary } from '../../music/types';

function NeedsKey() {
  return (
    <Empty
      icon={<IYouTube size={28} />}
      title="Connect YouTube to search"
      body="Searching and browsing use the official YouTube Data API. Add your own free API key or sign in with Google in Settings. You can still paste any YouTube link to play it."
    >
      <button className="btn primary" onClick={() => navigate('/settings')}>
        Open settings
      </button>
    </Empty>
  );
}

export default function Music() {
  const { params } = useLocation();
  const artist = params.get('artist');
  const playlist = params.get('playlist');
  const q = params.get('q');
  if (artist) return <ArtistView id={artist} />;
  if (playlist) return <PlaylistView id={playlist} />;
  return <SearchView q={q ?? ''} />;
}

function SearchView({ q }: { q: string }) {
  const hasKey = useApp((s) => s.secrets.ytApiKey || s.google.status === 'connected');
  const [tab, setTab] = useState<'all' | 'songs' | 'artists' | 'playlists'>('all');
  const [input, setInput] = useState(q);
  useEffect(() => setInput(q), [q]);
  // Pasted links in the search box play directly.
  useEffect(() => {
    if (q && parseYouTubeLink(q)) playFromLink(q).then(() => navigate('/music', true));
  }, [q]);
  const res = useAsync(async (signal) => {
    if (!q || parseYouTubeLink(q)) return null;
    const auth = await ytAuth();
    if (!auth) return 'nokey' as const;
    return YT.search(q, auth, signal);
  }, [q, hasKey]);

  return (
    <div className="page">
      <div className="kicker">Music</div>
      <h1 className="page-title">{q ? `Results for “${q}”` : 'Discover music'}</h1>
      <form
        className="big-search"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (input.trim()) navigate(`/music?q=${encodeURIComponent(input.trim())}`);
        }}
      >
        <ISearch size={20} />
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Songs, artists, playlists — or paste a link" aria-label="Search" autoFocus={!q} />
        <button className="btn primary small">Search</button>
      </form>

      {!q && (
        <>
          {!hasKey && <NeedsKey />}
          <LinkBox />
          <MoreFromYourArtists />
        </>
      )}

      {q && res.data === 'nokey' && <NeedsKey />}
      {q && res.loading && <RowsSkeleton rows={8} />}
      {q && res.error && (
        <Empty title="Search didn’t work" body={res.error}>
          <button className="btn" onClick={res.reload}>
            Try again
          </button>
        </Empty>
      )}
      {q && res.data && res.data !== 'nokey' && (
        <>
          <div className="tabs" role="tablist">
            {(['all', 'songs', 'artists', 'playlists'] as const).map((t) => (
              <button key={t} role="tab" aria-selected={tab === t} className={cls('tab', tab === t && 'on')} onClick={() => setTab(t)}>
                {t[0].toUpperCase() + t.slice(1)}
              </button>
            ))}
          </div>
          {(tab === 'all' || tab === 'artists') && res.data.artists.length > 0 && (
            <section>
              <SectionHead title="Artists" />
              <div className="card-row">
                {res.data.artists.slice(0, tab === 'all' ? 6 : 20).map((a) => (
                  <button key={a.id} className="card artist-card" onClick={() => navigate(`/music?artist=${a.id}`)}>
                    <Artwork src={a.artwork} seed={a.name} className="card-art round" radius={999} />
                    <span className="card-title">{a.name}</span>
                    <span className="card-sub">Artist</span>
                  </button>
                ))}
              </div>
            </section>
          )}
          {(tab === 'all' || tab === 'songs') && (
            <section>
              <SectionHead title="Songs" />
              {res.data.tracks.length ? <TrackList tracks={tab === 'all' ? res.data.tracks.slice(0, 10) : res.data.tracks} /> : <p className="muted">No playable songs found.</p>}
            </section>
          )}
          {(tab === 'all' || tab === 'playlists') && res.data.playlists.length > 0 && (
            <section>
              <SectionHead title="Albums & playlists" />
              <PlaylistCards lists={res.data.playlists} />
            </section>
          )}
        </>
      )}
    </div>
  );
}

export function PlaylistCards({ lists }: { lists: PlaylistSummary[] }) {
  return (
    <div className="card-row">
      {lists.map((p) => (
        <button key={p.id} className="card" onClick={() => navigate(`/music?playlist=${p.id}`)}>
          <Artwork src={p.artwork} seed={p.title} className="card-art" radius={16} />
          <span className="card-title">{p.title}</span>
          <span className="card-sub">{p.count ? `${p.count} songs · ` : ''}{p.owner}</span>
        </button>
      ))}
    </div>
  );
}

/** Recommendations computed locally: fresh songs by the artists you play most. */
function MoreFromYourArtists() {
  const hasKey = useApp((s) => s.secrets.ytApiKey || s.google.status === 'connected');
  const recent = recentTracks(30);
  const artist = (() => {
    const counts = new Map<string, number>();
    recent.forEach((t) => t.source === 'youtube' && counts.set(t.artist, (counts.get(t.artist) ?? 0) + 1));
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  })();
  const res = useAsync(async (signal) => {
    if (!artist || !hasKey) return null;
    const auth = await ytAuth();
    if (!auth) return null;
    const r = await YT.search(artist, auth, signal);
    const known = new Set(recent.map((t) => t.id));
    return r.tracks.filter((t) => !known.has(t.id)).slice(0, 8);
  }, [artist, hasKey]);
  if (!artist || !hasKey) return null;
  return (
    <section>
      <SectionHead kicker="Based on your listening" title={`More from ${artist}`} />
      {res.loading ? <RowsSkeleton rows={4} /> : res.data?.length ? <TrackList tracks={res.data} /> : <p className="muted">{res.error ?? 'No new songs found.'}</p>}
    </section>
  );
}

function ArtistView({ id }: { id: string }) {
  const res = useAsync(async (signal) => {
    const auth = await ytAuth();
    if (!auth) return 'nokey' as const;
    const info = await YT.channel(id, auth, signal);
    if (!info) throw new Error('Artist not found.');
    const [tracks, lists] = await Promise.all([
      info.uploadsPlaylistId ? YT.playlistTracks(info.uploadsPlaylistId, auth, 25, signal) : Promise.resolve([]),
      YT.channelPlaylists(id, auth, signal).catch(() => []),
    ]);
    return { info, tracks, lists };
  }, [id]);
  if (res.data === 'nokey') return <div className="page"><NeedsKey /></div>;
  const d = res.data;
  return (
    <div className="page">
      <section className="hero glass-strong artist-hero">
        <div className="hero-bg" style={d?.info.artwork ? { backgroundImage: `url("${d.info.artwork}")` } : undefined} />
        <div className="hero-content">
          <div className="kicker">Artist</div>
          {d ? <h1 className="hero-title">{d.info.name}</h1> : <Skeleton w={280} h={44} />}
          {d?.info.subscribers && <p className="hero-sub">{Intl.NumberFormat(undefined, { notation: 'compact' }).format(d.info.subscribers)} subscribers on YouTube</p>}
          <div className="hero-actions">
            <button className="btn primary" disabled={!d?.tracks.length} onClick={() => d && playTracks(d.tracks)}>
              <IPlay size={16} /> Play
            </button>
            <button className="btn ghost" disabled={!d?.tracks.length} onClick={() => d && playTracks([...d.tracks].sort(() => Math.random() - 0.5))}>
              <IShuffle size={16} /> Shuffle
            </button>
            <button className="btn ghost icon" aria-label="More" onClick={(e) => openMenuAt(e.currentTarget, [
              { label: 'Copy channel link', icon: <ILink size={16} />, onSelect: () => copyText(artistUrl(id)) },
              { label: 'Open on YouTube', icon: <IExternal size={16} />, onSelect: () => window.open(artistUrl(id), '_blank', 'noopener') },
            ])}>
              <IMore size={16} />
            </button>
          </div>
        </div>
        {d?.info.artwork && <Artwork src={d.info.artwork} seed={d.info.name} className="hero-art round" radius={999} />}
      </section>
      {res.loading && <RowsSkeleton rows={8} />}
      {res.error && <Empty title="Couldn’t load this artist" body={res.error}><button className="btn" onClick={res.reload}>Try again</button></Empty>}
      {d && (
        <>
          <section>
            <SectionHead title="Latest releases" />
            {d.tracks.length ? <TrackList tracks={d.tracks} /> : <p className="muted">No playable uploads.</p>}
          </section>
          {d.lists.length > 0 && (
            <section>
              <SectionHead title="Albums & playlists" />
              <PlaylistCards lists={d.lists} />
            </section>
          )}
          {d.info.description && (
            <section className="about glass-soft">
              <SectionHead title="About" />
              <p>{d.info.description.slice(0, 900)}</p>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function PlaylistView({ id }: { id: string }) {
  const res = useAsync(async (signal) => {
    const auth = await ytAuth();
    if (!auth) return 'nokey' as const;
    const [info, tracks] = await Promise.all([YT.playlistInfo(id, auth, signal), YT.playlistTracks(id, auth, 200, signal)]);
    return { info, tracks };
  }, [id]);
  if (res.data === 'nokey') return <div className="page"><NeedsKey /></div>;
  const d = res.data;
  const info: PlaylistSummary = d?.info ?? { id, title: 'Playlist', owner: '' };
  return (
    <div className="page">
      <section className="hero glass-strong">
        <div className="hero-bg" style={d?.info?.artwork ? { backgroundImage: `url("${d.info.artwork}")` } : undefined} />
        <div className="hero-content">
          <div className="kicker">Playlist · {info.owner}</div>
          {d ? <h1 className="hero-title">{info.title}</h1> : <Skeleton w={300} h={44} />}
          {d && <p className="hero-sub">{d.tracks.length} playable songs</p>}
          <div className="hero-actions">
            <button className="btn primary" disabled={!d?.tracks.length} onClick={() => d && playTracks(d.tracks)}>
              <IPlay size={16} /> Play
            </button>
            <button className="btn ghost" disabled={!d?.tracks.length} onClick={() => d && addToQueue(d.tracks)}>
              <IPlus size={16} /> Queue all
            </button>
            <button className="btn ghost icon" aria-label="More" disabled={!d} onClick={(e) => d && openMenuAt(e.currentTarget, [
              { label: 'Save to my library', icon: <IPlus size={16} />, onSelect: () => createPlaylist(info.title, d.tracks, id) },
              { label: 'Share to Discord', icon: <IDiscord size={16} />, onSelect: () => sharePlaylistToDiscord(info) },
              { label: 'Copy link', icon: <ILink size={16} />, onSelect: () => copyText(playlistUrl(id)) },
              { label: 'Open on YouTube Music', icon: <IExternal size={16} />, onSelect: () => window.open(playlistUrl(id), '_blank', 'noopener') },
            ])}>
              <IMore size={16} />
            </button>
          </div>
        </div>
        {d?.info?.artwork && <Artwork src={d.info.artwork} seed={info.title} className="hero-art" radius={22} />}
      </section>
      {res.loading && <RowsSkeleton rows={10} />}
      {res.error && <Empty title="Couldn’t load this playlist" body={res.error}><button className="btn" onClick={res.reload}>Try again</button></Empty>}
      {d && (d.tracks.length ? <TrackList tracks={d.tracks} /> : <p className="muted">This playlist has no songs that can be played here.</p>)}
    </div>
  );
}
