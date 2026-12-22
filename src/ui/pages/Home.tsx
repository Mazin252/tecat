import { GoogleSignInButton } from '../GoogleSignIn';
import { useRef, useState } from 'react';
import { useApp, displayName, toast } from '../../core/store';
import { count, Artwork, SectionHead, Skeleton, openMenu } from '../common';
import { navigate } from '../router';
import { playTracks, togglePlay, toggleFavorite } from '../../music/controller';
import { parseYouTubeLink } from '../../core/validate';
import { oembedTrack } from '../../music/youtube';
import { songs } from '../../music/ytmusic';
import { ImportMusicModal, NeedsGoogleReview } from '../ImportMusic';
import { isServerMode } from '../../core/server';
import { listenAgain, mixes, mixTracks, trendingForYou, albumsForYou, newReleases, regionCode, type Mix } from '../../music/recommend';
import { useAsync } from '../useAsync';
import { trackMenu } from '../TrackList';
import { useNowPlaying } from '../shell/Player';
import { IPlay, IPause, IRooms, ILink, IHeart, IHeartFill, IChevronL, IChevronR } from '../Icons';
import { cls } from '../util';
import type { PlaylistSummary, Track } from '../../music/types';

/** Plays or opens a pasted link. Ordinary YouTube videos are refused: Tecat is for YouTube Music. */
export async function playFromLink(input: string): Promise<boolean> {
  const p = parseYouTubeLink(input);
  if (!p) return false;
  if (p.videoId) {
    let track: Track | undefined;
    try {
      [track] = await songs([p.videoId]);
    } catch {
      track = await oembedTrack(p.videoId); // YouTube Music can't be asked right now
    }
    if (track) playTracks([track]);
    else toast('That’s not a song on YouTube Music', 'Tecat only plays music, so ordinary YouTube videos are left out.', 'error');
    return true;
  }
  if (p.playlistId) return navigate(`/music?playlist=${p.playlistId}`), true;
  if (p.channelId) return navigate(`/music?artist=${p.channelId}`), true;
  return false;
}

export function LinkBox({ compact }: { compact?: boolean }) {
  const [v, setV] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form
      className={cls('linkbox', compact && 'compact')}
      onSubmit={async (e) => {
        e.preventDefault();
        if (!v.trim()) return;
        setBusy(true);
        const ok = await playFromLink(v);
        setBusy(false);
        if (ok) setV('');
        else toast('That doesn’t look like a YouTube Music link', 'Paste a link copied from YouTube Music.', 'error');
      }}
    >
      <ILink size={18} />
      <input value={v} onChange={(e) => setV(e.target.value)} placeholder="Paste a YouTube Music link to play it" aria-label="YouTube Music link" />
      <button className="btn small" disabled={busy || !v.trim()}>
        {busy ? 'Opening…' : 'Play'}
      </button>
    </form>
  );
}

/** Horizontal shelf with scroll buttons (Apple Music style). */
export function Shelf({ kicker, title, action, onAction, children, loading }: { kicker?: string; title: string; action?: string; onAction?: () => void; children: React.ReactNode; loading?: boolean }) {
  const row = useRef<HTMLDivElement>(null);
  const by = (d: number) => row.current?.scrollBy({ left: d * row.current.clientWidth * 0.8, behavior: 'smooth' });
  return (
    <section className="shelf">
      <div className="section-head">
        <div>
          {kicker && <div className="kicker">{kicker}</div>}
          <h2>{title}</h2>
        </div>
        <div className="row-gap">
          {action && (
            <button className="link-btn" onClick={onAction}>
              {action}
            </button>
          )}
          <button className="icon-btn round small" onClick={() => by(-1)} aria-label={`Scroll ${title} left`}>
            <IChevronL size={15} />
          </button>
          <button className="icon-btn round small" onClick={() => by(1)} aria-label={`Scroll ${title} right`}>
            <IChevronR size={15} />
          </button>
        </div>
      </div>
      <div className="card-row" ref={row}>
        {loading
          ? Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="card">
                <Skeleton h={148} r={16} />
                <Skeleton w="80%" style={{ marginTop: 10 }} />
                <Skeleton w="50%" h={11} style={{ marginTop: 6 }} />
              </div>
            ))
          : children}
      </div>
    </section>
  );
}

export function TrackCard({ t, list, i, rank }: { t: Track; list: Track[]; i: number; rank?: number }) {
  return (
    <button className="card" onClick={() => playTracks(list, i)} onContextMenu={(e) => openMenu(e, trackMenu(t))} style={{ animationDelay: `${Math.min(i, 10) * 35}ms` }}>
      <Artwork src={t.artwork} seed={t.title} className="card-art" radius={16} />
      <span className="card-play">
        <IPlay size={18} />
      </span>
      {rank !== undefined && <span className="card-rank">{rank}</span>}
      <span className="card-title">{t.title}</span>
      <span className="card-sub">{t.artist}</span>
    </button>
  );
}

export function AlbumCard({ p }: { p: PlaylistSummary }) {
  return (
    <button className="card" onClick={() => navigate(`/music?playlist=${p.id}`)}>
      <Artwork src={p.artwork} seed={p.title} className="card-art" radius={16} />
      <span className="card-title">{p.title}</span>
      <span className="card-sub">{/^(OLAK5uy_|MPREb)/.test(p.id) ? 'Album' : 'Playlist'}{p.owner ? ` · ${p.owner}` : ''}</span>
    </button>
  );
}

function MixCard({ mix }: { mix: Mix }) {
  const [busy, setBusy] = useState(false);
  const arts = mix.artwork.filter(Boolean);
  return (
    <button
      className="card mix-card"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        const tracks = await mixTracks(mix).catch(() => []);
        setBusy(false);
        if (tracks.length) playTracks(tracks);
        else toast('This mix needs more to work with', 'Play a few songs or import a playlist first.', 'error');
      }}
    >
      <span className="card-art mix-art" style={{ ['--mix-h' as string]: String(mix.hue) }}>
        {arts.length >= 4 ? (
          <span className="mix-grid">
            {arts.slice(0, 4).map((a, i) => (
              <Artwork key={i} src={a} seed={mix.title + i} radius={0} />
            ))}
          </span>
        ) : arts[0] ? (
          <Artwork src={arts[0]} seed={mix.title} radius={0} className="mix-single" />
        ) : null}
        <span className="mix-label">{mix.title}</span>
      </span>
      <span className="card-play">{busy ? <span className="spinner" /> : <IPlay size={18} />}</span>
      <span className="card-title">{mix.title}</span>
      <span className="card-sub">{mix.subtitle}</span>
    </button>
  );
}

/** Signed out: sign in (identity only). Otherwise: bring in your music. */
function WelcomeCard() {
  const g = useApp((s) => s.google);
  const me = useApp((s) => s.cloud.me?.user ?? null);
  const [importing, setImporting] = useState(false);
  const server = isServerMode();
  const title = server ? (me ? 'Bring in your YouTube Music' : 'Sign in to keep your music everywhere') : g.remembered ? 'Continue with your Google account' : 'Bring your YouTube Music';
  return (
    <section className="signin glass-strong">
      <div className="signin-glow" aria-hidden />
      <div className="signin-text">
        <div className="kicker">{g.remembered ? 'Welcome back' : 'Your music, in one place'}</div>
        <h2>{title}</h2>
        <p>
          {server && !me
            ? 'Signing in only shares your name, picture and email. Your library, playlists and settings then follow you on every device. Free, always.'
            : 'Paste a playlist link or import a Google Takeout file to get your playlists and songs, music only. Your mixes, albums and new releases build from it. Free, always.'}
        </p>
        {g.error && <p className="warn small">{g.error}</p>}
        {!server && (
          <p className="muted small">
            Loading your library with Google sign-in: <NeedsGoogleReview />
          </p>
        )}
      </div>
      <div className="row-gap wrap">
        <button className={server && !me ? 'btn' : 'btn primary'} onClick={() => setImporting(true)}>
          <ILink size={16} /> Import my music
        </button>
        {(!server || !me) && <GoogleSignInButton />}
      </div>
      {importing && <ImportMusicModal onClose={() => setImporting(false)} />}
    </section>
  );
}

export default function Home() {
  const t = useNowPlaying();
  const playing = useApp((s) => s.player.playing);
  const g = useApp((s) => s.google);
  const signedOut = useApp((s) => s.cloud.mode === 'server' && !s.cloud.me?.user);
  const playlists = useApp((s) => s.playlists);
  const historyLen = useApp((s) => s.history.length);
  const favLen = useApp((s) => s.favorites.length);
  const fav = useApp((s) => !!t && s.favorites.some((f) => f.id === t.id));
  const dataKey = `${g.status}|${g.liked.length}|${g.artists.length}`;

  const again = listenAgain(16);
  const myMixes = mixes();
  const trending = useAsync((s) => trendingForYou(s), [dataKey]);
  const albums = useAsync((s) => albumsForYou(s), [dataKey, Math.floor(historyLen / 10), favLen]);
  const fresh = useAsync((s) => newReleases(s), [dataKey]);

  const hour = new Date().getHours();
  const greeting = hour < 5 ? 'Good night' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const heroTrack = trending.data?.[0];

  return (
    <div className="page home">
      <div className="kicker">{greeting}</div>
      <h1 className="page-title">{displayName() === 'Listener' ? 'Welcome to Tecat' : `Hi, ${displayName()}`}</h1>

      {(signedOut || (g.status !== 'connected' && !playlists.length)) && <WelcomeCard />}

      {again.length > 0 && (
        <section className="quick-picks">
          {again.slice(0, 8).map((x, i) => (
            <button key={x.id} className="qp-tile" onClick={() => playTracks(again, i)} onContextMenu={(e) => openMenu(e, trackMenu(x))}>
              <Artwork src={x.artwork} seed={x.title} size={56} radius={10} />
              <span className="tl-text">
                <span className="tl-name">{x.title}</span>
                <span className="tl-sub">{x.artist}</span>
              </span>
              <span className="qp-play">
                <IPlay size={14} />
              </span>
            </button>
          ))}
        </section>
      )}

      {(t || heroTrack) && (
        <section className="hero glass-strong">
          {(() => {
            const h = t ?? heroTrack!;
            const isNow = !!t;
            return (
              <>
                <div className="hero-bg" style={h.artwork ? { backgroundImage: `url("${h.artwork}")` } : undefined} />
                <div className="hero-content">
                  <div className="kicker">{isNow ? 'Now playing' : `Trending now · ${regionCode()}`}</div>
                  <h2 className="hero-title">{h.title}</h2>
                  <p className="hero-sub">{h.artist}</p>
                  <div className="hero-actions">
                    <button className="btn primary" onClick={() => (isNow ? togglePlay() : playTracks(trending.data ?? [h], 0))}>
                      {isNow && playing ? <IPause size={16} /> : <IPlay size={16} />} {isNow && playing ? 'Pause' : 'Play'}
                    </button>
                    <button className="btn ghost" onClick={() => toggleFavorite(h)}>
                      {isNow && fav ? <IHeartFill size={16} /> : <IHeart size={16} />} Save
                    </button>
                  </div>
                </div>
                <Artwork key={h.id} src={h.artwork} seed={h.title} className="hero-art art-swap" radius={22} />
              </>
            );
          })()}
        </section>
      )}

      {again.length > 0 && (
        <Shelf kicker="Jump back in" title="Listen again" action="History" onAction={() => navigate('/library?tab=history')}>
          {again.map((x, i) => (
            <TrackCard key={x.id} t={x} list={again} i={i} />
          ))}
        </Shelf>
      )}

      {myMixes.length > 1 && (
        <Shelf kicker="Made for you" title="Your song mixes">
          {myMixes.map((m) => (
            <MixCard key={m.id} mix={m} />
          ))}
        </Shelf>
      )}

      <Shelf kicker={`Popular in ${regionCode()} · artists you like first`} title="Trending songs for you" loading={trending.loading}>
        {(trending.data ?? []).slice(0, 20).map((x, i, arr) => (
          <TrackCard key={x.id} t={x} list={arr} i={i} rank={i + 1} />
        ))}
      </Shelf>
      {trending.error && <p className="warn small">{trending.error}</p>}

      {(albums.loading || (albums.data?.length ?? 0) > 0) && (
        <Shelf kicker="Based on your artists" title="Albums for you" loading={albums.loading}>
          {(albums.data ?? []).map((p) => (
            <AlbumCard key={p.id} p={p} />
          ))}
        </Shelf>
      )}

      {(fresh.loading || (fresh.data?.length ?? 0) > 0) && (
        <Shelf kicker="From artists you follow and play" title="New releases" loading={fresh.loading}>
          {(fresh.data ?? []).map((p) => (
            <AlbumCard key={p.id} p={p} />
          ))}
        </Shelf>
      )}

      {g.liked.length > 0 && (
        <Shelf kicker="From YouTube Music" title="Your liked songs" action="See all" onAction={() => navigate('/library?tab=youtube')}>
          {g.liked.slice(0, 20).map((x, i) => (
            <TrackCard key={x.id} t={x} list={g.liked} i={i} />
          ))}
        </Shelf>
      )}

      {(g.playlists.length > 0 || playlists.length > 0) && (
        <Shelf kicker="Library" title="Your playlists" action="Library" onAction={() => navigate('/library')}>
          {playlists.map((p) => (
            <button key={p.id} className="card" onClick={() => navigate(`/library?playlist=${p.id}`)}>
              <Artwork src={p.tracks[0]?.artwork} seed={p.name} className="card-art" radius={16} />
              <span className="card-title">{p.name}</span>
              <span className="card-sub">{count(p.tracks.length, 'song')} · Tecat</span>
            </button>
          ))}
          {g.playlists.map((p) => (
            <AlbumCard key={p.id} p={p} />
          ))}
        </Shelf>
      )}

      {!again.length && (
        <section className="glass-soft pad-lg">
          <SectionHead kicker="Or start right away" title="Play any YouTube Music link" />
          <LinkBox />
          <div className="row-gap wrap">
            <button className="btn ghost" onClick={() => navigate('/rooms?new=1')}>
              <IRooms size={16} /> Start a listening room
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
