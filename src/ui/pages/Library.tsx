import { ImportMusicModal, ImportOptions } from '../ImportMusic';
import { useState } from 'react';
import { useApp } from '../../core/store';
import { useLocation, navigate } from '../router';
import { count, Artwork, Empty, SectionHead, openMenuAt, Modal } from '../common';
import { TrackList } from '../TrackList';
import { createPlaylist, deletePlaylist, removeFromPlaylist, renamePlaylist, clearHistory } from '../../music/library';
import { playTracks, addToQueue } from '../../music/controller';
import { connectGoogle, loadGoogle } from '../../music/google';
import { syncNow } from '../../music/importer';
import { playlistUrl } from '../../social/share';
import { PlaylistCards } from './Music';
import { IPlay, IPlus, IMore, IEdit, ITrash, IShuffle, IHeart, IClock, IUpload, IRepeat, IExternal } from '../Icons';
import { cls, timeAgo } from '../util';

type Tab = 'playlists' | 'favorites' | 'history' | 'youtube';

export default function Library() {
  const { params } = useLocation();
  const pid = params.get('playlist');
  const signedIn = useApp((s) => s.google.status === 'connected' || s.google.liked.length > 0);
  const tab = (params.get('tab') as Tab) || (signedIn ? 'youtube' : 'playlists');
  if (pid) return <PlaylistDetail id={pid} />;
  return (
    <div className="page">
      <div className="kicker">Library</div>
      <h1 className="page-title">Your collection</h1>
      <div className="tabs" role="tablist">
        {(
          [
            ['youtube', 'YouTube Music'],
            ['playlists', 'Playlists'],
            ['favorites', 'Favorites'],
            ['history', 'History'],
          ] as [Tab, string][]
        ).map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={cls('tab', tab === k && 'on')} onClick={() => navigate(`/library?tab=${k}`, true)}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'playlists' && <Playlists />}
      {tab === 'favorites' && <Favorites />}
      {tab === 'history' && <History />}
      {tab === 'youtube' && <YouTubeAccount />}
    </div>
  );
}

function Playlists() {
  const playlists = useApp((s) => s.playlists);
  const [importing, setImporting] = useState(false);
  return (
    <section>
      <div className="card-row wrap">
        <button className="card new-card" onClick={() => createPlaylist(`Playlist ${playlists.length + 1}`)}>
          <span className="card-art new-art">
            <IPlus size={30} />
          </span>
          <span className="card-title">New playlist</span>
          <span className="card-sub">Stored on this device</span>
        </button>
        <button className="card new-card" onClick={() => setImporting(true)}>
          <span className="card-art new-art">
            <IUpload size={28} />
          </span>
          <span className="card-title">Import</span>
          <span className="card-sub">Playlist link or Takeout file</span>
        </button>
        {playlists.map((p, i) => (
          <button key={p.id} className="card" onClick={() => navigate(`/library?playlist=${p.id}`)} style={{ animationDelay: `${i * 30}ms` }}>
            <Mosaic tracks={p.tracks} seed={p.name} />
            <span className="card-title">{p.name}</span>
            <span className="card-sub">{count(p.tracks.length, 'song')}{p.remoteId ? ' · synced' : ''}</span>
          </button>
        ))}
      </div>
      {importing && <ImportMusicModal onClose={() => setImporting(false)} />}
    </section>
  );
}

function Mosaic({ tracks, seed }: { tracks: { artwork?: string; title: string }[]; seed: string }) {
  const arts = tracks.filter((t) => t.artwork).slice(0, 4);
  if (arts.length < 4) return <Artwork src={arts[0]?.artwork} seed={seed} className="card-art" radius={16} />;
  return (
    <span className="card-art mosaic">
      {arts.map((a, i) => (
        <Artwork key={i} src={a.artwork} seed={a.title} radius={0} />
      ))}
    </span>
  );
}

function Favorites() {
  const favorites = useApp((s) => s.favorites);
  if (!favorites.length) return <Empty icon={<IHeart size={26} />} title="No favorites yet" body="Tap the heart on any song to keep it here." />;
  return (
    <section>
      <div className="row-gap">
        <button className="btn primary" onClick={() => playTracks(favorites)}>
          <IPlay size={16} /> Play all
        </button>
        <button className="btn ghost" onClick={() => playTracks([...favorites].sort(() => Math.random() - 0.5))}>
          <IShuffle size={16} /> Shuffle
        </button>
      </div>
      <TrackList tracks={favorites} />
    </section>
  );
}

function History() {
  const history = useApp((s) => s.history);
  const items = history.slice(-200).reverse();
  if (!items.length) return <Empty icon={<IClock size={26} />} title="No history yet" body="What you listen to is kept on this device for your stats." />;
  return (
    <section>
      <div className="row-gap">
        <button className="btn ghost" onClick={clearHistory}>
          <ITrash size={15} /> Clear history
        </button>
      </div>
      <TrackList tracks={items.map((h) => h.track)} meta={(_, i) => <span className="muted">{timeAgo(items[i].at)}</span>} />
    </section>
  );
}

function YouTubeAccount() {
  const g = useApp((s) => s.google);
  if (g.status !== 'connected' && !g.liked.length && !g.playlists.length)
    return (
      <section className="glass-soft pad-lg">
        <SectionHead title="Bring in your YouTube Music" />
        {g.error && <p className="warn small">{g.error}</p>}
        <ImportOptions />
      </section>
    );
  return (
    <>
      {g.status !== 'connected' && (
        <p className="warn small">
          Showing your saved copy. {g.error}{' '}
          <button className="link-btn inline" onClick={connectGoogle}>Continue with Google</button>
        </p>
      )}
      <section className="liked-hero glass-strong">
        <div className="liked-cover" aria-hidden>♥</div>
        <div className="hero-content">
          <div className="kicker">Playlist · from YouTube Music</div>
          <h2 className="hero-title">Liked songs</h2>
          <p className="hero-sub">{g.user ? `${g.user.name} · ` : ''}{count(g.liked.length, 'song')}</p>
          <div className="hero-actions">
            <button className="btn primary" onClick={() => playTracks(g.liked)} disabled={!g.liked.length}>
              <IPlay size={16} /> Play
            </button>
            <button className="btn ghost" onClick={() => playTracks([...g.liked].sort(() => Math.random() - 0.5))} disabled={!g.liked.length}>
              <IShuffle size={16} /> Shuffle
            </button>
            <button className="btn ghost" onClick={() => loadGoogle(true)}>
              Refresh
            </button>
          </div>
        </div>
      </section>
      {g.artists.length > 0 && (
        <section>
          <SectionHead title="Artists you follow" />
          <div className="card-row">
            {g.artists.map((a) => (
              <button key={a.id} className="card artist-card" onClick={() => navigate(`/music?artist=${a.id}`)}>
                <Artwork src={a.artwork} seed={a.name} className="card-art round" radius={999} />
                <span className="card-title">{a.name}</span>
                <span className="card-sub">Artist</span>
              </button>
            ))}
          </div>
        </section>
      )}
      <section>
        <SectionHead title="Your YouTube Music playlists" />
        {g.playlists.length ? <PlaylistCards lists={g.playlists} /> : <p className="muted">No music playlists on this account.</p>}
      </section>
      <section>
        <SectionHead title="All liked songs" />
        {g.liked.length ? <TrackList tracks={g.liked} /> : <p className="muted">No liked songs yet.</p>}
      </section>
    </>
  );
}

function PlaylistDetail({ id }: { id: string }) {
  const p = useApp((s) => s.playlists.find((x) => x.id === id));
  const [renaming, setRenaming] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [name, setName] = useState('');
  if (!p)
    return (
      <div className="page">
        <Empty title="Playlist not found" body="It may have been deleted.">
          <button className="btn" onClick={() => navigate('/library')}>
            Back to library
          </button>
        </Empty>
      </div>
    );
  const minutes = Math.round(p.tracks.reduce((a, t) => a + (t.durationSec ?? 0), 0) / 60);
  return (
    <div className="page">
      <section className="hero glass-strong">
        <div className="hero-bg" style={p.tracks[0]?.artwork ? { backgroundImage: `url("${p.tracks[0].artwork}")` } : undefined} />
        <div className="hero-content">
          <div className="kicker">Playlist</div>
          <h1 className="hero-title">{p.name}</h1>
          <p className="hero-sub">
            {count(p.tracks.length, 'song')}{minutes ? ` · ${minutes} min` : ''} · {p.remoteId && p.syncedAt ? `synced with YouTube Music ${timeAgo(p.syncedAt)}` : `created ${timeAgo(p.createdAt)}`}
          </p>
          {p.syncError && <p className="warn small">Last sync didn’t work: {p.syncError}</p>}
          <div className="hero-actions">
            <button className="btn primary" onClick={() => playTracks(p.tracks)} disabled={!p.tracks.length}>
              <IPlay size={16} /> Play
            </button>
            <button className="btn ghost" onClick={() => addToQueue(p.tracks)} disabled={!p.tracks.length}>
              <IPlus size={16} /> Queue
            </button>
            {p.remoteId && (
              <button
                className="btn ghost"
                disabled={syncing}
                onClick={async () => {
                  setSyncing(true);
                  await syncNow(p);
                  setSyncing(false);
                }}
              >
                <IRepeat size={16} /> {syncing ? 'Syncing…' : 'Sync now'}
              </button>
            )}
            <button
              className="btn ghost icon"
              aria-label="Playlist options"
              onClick={(e) =>
                openMenuAt(e.currentTarget, [
                  { label: 'Rename', icon: <IEdit size={16} />, onSelect: () => (setName(p.name), setRenaming(true)) },
                  ...(p.remoteId ? [{ label: 'Open on YouTube Music', icon: <IExternal size={16} />, onSelect: () => window.open(playlistUrl(p.remoteId!), '_blank', 'noopener') }] : []),
                  { label: 'Delete playlist', icon: <ITrash size={16} />, danger: true, onSelect: () => (deletePlaylist(p.id), navigate('/library')) },
                ])
              }
            >
              <IMore size={16} />
            </button>
          </div>
        </div>
        <Mosaic tracks={p.tracks} seed={p.name} />
      </section>
      {p.tracks.length ? (
        <TrackList tracks={p.tracks} onRemove={(i) => removeFromPlaylist(p.id, i)} removeLabel="Remove from playlist" />
      ) : (
        <Empty title="This playlist is empty" body="Use “Add to playlist” from any song’s menu." />
      )}
      {renaming && (
        <Modal title="Rename playlist" onClose={() => setRenaming(false)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              renamePlaylist(p.id, name);
              setRenaming(false);
            }}
          >
            <input className="field" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus aria-label="Playlist name" />
            <div className="row-gap end">
              <button type="button" className="btn ghost" onClick={() => setRenaming(false)}>
                Cancel
              </button>
              <button className="btn primary">Save</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
