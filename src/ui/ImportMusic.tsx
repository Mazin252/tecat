import { useRef, useState } from 'react';
import { useApp, toast } from '../core/store';
import { isServerMode, startServerLogin } from '../core/server';
import { connectGoogle, googleSignInAvailable } from '../music/google';
import { importFromLink } from '../music/importer';
import { importTakeout, readTakeout } from '../music/takeout';
import { Badge, Modal, count } from './common';
import { IExternal, ILink, IUpload, IYouTube } from './Icons';
import { navigate } from './router';

/** Says up front that a feature waits for Google's review of Tecat. */
export function NeedsGoogleReview() {
  return (
    <span title="Google must review and verify Tecat before everyone can use this. Until then it only works for invited test accounts (up to 100).">
      <Badge tone="warn">Needs Google’s verification</Badge>
    </span>
  );
}
export const NoGooglePermission = () => <Badge tone="ok">No Google permission needed</Badge>;

/** Optional: read the private library directly. Separate from signing in. */
export function ConnectLibrary() {
  const g = useApp((s) => s.google);
  const signedOut = useApp((s) => s.cloud.mode === 'server' && !s.cloud.me?.user);
  return (
    <button className="btn" disabled={g.status === 'connecting' || !googleSignInAvailable()} onClick={() => (signedOut ? startServerLogin('google') : connectGoogle())}>
      <IYouTube size={16} /> {g.status === 'connecting' ? 'Connecting…' : signedOut ? 'Sign in first' : 'Connect my YouTube Music library'}
    </button>
  );
}

export function PlaylistLinkForm({ onDone }: { onDone?: () => void }) {
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy || !link.trim()) return;
        setBusy(true);
        setError('');
        try {
          const r = await importFromLink(link);
          const notes = [r.removed && `${count(r.removed, 'item')} left out (not a song available on YouTube Music)`, r.truncated && 'only the first 1,000 were read'].filter(Boolean).join(', ');
          toast(`${r.playlist.name}: ${count(r.playlist.tracks.length, 'song')}`, notes || 'It will stay in sync with YouTube Music.', 'success', r.playlist.tracks[0]?.artwork);
          onDone?.();
          navigate(`/library?playlist=${r.playlist.id}`);
        } catch (err) {
          setError((err as Error).message);
          setBusy(false);
        }
      }}
    >
      <div className="linkbox">
        <ILink size={18} />
        <input value={link} onChange={(e) => (setLink(e.target.value), setError(''))} placeholder="https://music.youtube.com/playlist?list=…" aria-label="YouTube Music playlist link" />
        <button className="btn small primary" disabled={busy || !link.trim()}>
          {busy ? 'Importing…' : 'Import'}
        </button>
      </div>
      {error && <p className="warn small" role="alert">{error}</p>}
    </form>
  );
}

function TakeoutPicker({ onDone }: { onDone?: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const run = async (files: FileList | null) => {
    if (!files?.length) return;
    setError('');
    setStatus('Reading the file…');
    try {
      const t = await readTakeout([...files]);
      if (!t.playlists.length && !t.library.length && !t.history.length) throw new Error('No YouTube Music data was found in that file. In Google Takeout, choose “YouTube and YouTube Music”.');
      const r = await importTakeout(t, (d, n) => setStatus(`Finding songs on YouTube Music… ${Math.round((d / n) * 100)}%`));
      if (!r.songs) throw new Error('The file has no songs that are available on YouTube Music.');
      toast(
        `${count(r.songs, 'song')} imported`,
        [count(r.playlists, 'playlist'), r.plays && count(r.plays, 'play'), r.skipped && `${count(r.skipped, 'video')} left out (not music, or no longer available)`, r.overLimit && `${r.overLimit} over the limit of 5,000 not imported`].filter(Boolean).join(', '),
        'success',
      );
      onDone?.();
      navigate('/library?tab=playlists');
    } catch (e) {
      setError((e as Error).message);
    }
    setStatus('');
    if (input.current) input.current.value = '';
  };
  return (
    <>
      <input ref={input} type="file" multiple hidden accept=".zip,.csv,.json,.html,application/zip" onChange={(e) => run(e.target.files)} aria-label="Google Takeout file" />
      <div className="row-gap wrap">
        <button className="btn" disabled={!!status} onClick={() => input.current?.click()}>
          <IUpload size={16} /> {status || 'Choose Takeout file'}
        </button>
        <a className="link-btn inline" href="https://takeout.google.com/settings/takeout/custom/youtube" target="_blank" rel="noopener noreferrer">
          Open Google Takeout <IExternal size={12} />
        </a>
      </div>
      {error && <p className="warn small" role="alert">{error}</p>}
    </>
  );
}

/** The three ways to bring music in, with what each one needs from Google. */
export function ImportOptions({ onDone }: { onDone?: () => void }) {
  const connected = useApp((s) => s.google.status === 'connected');
  return (
    <div className="import-options">
      <section>
        <div className="import-head">
          <b>Playlist link</b> <NoGooglePermission />
        </div>
        <p className="muted small">In YouTube Music open a playlist, choose Share → Copy link, and paste it here. It must be Public or Unlisted. Tecat keeps it in sync.</p>
        <PlaylistLinkForm onDone={onDone} />
      </section>
      <section>
        <div className="import-head">
          <b>Google Takeout file</b> <NoGooglePermission />
        </div>
        <p className="muted small">For private playlists, saved songs and listening history. In Takeout keep “YouTube and YouTube Music” ticked, download the ZIP and choose it here. The file stays on your device.</p>
        <TakeoutPicker onDone={onDone} />
      </section>
      {!connected && (
        <section>
          <div className="import-head">
            <b>Connect directly</b> <NeedsGoogleReview />
          </div>
          <p className="muted small">
            Loads your private playlists, liked songs and artists automatically (read-only). {isServerMode() ? 'This is separate from signing in, and you can turn it off in Settings.' : ''} Until Google has verified Tecat, only invited test accounts can use it.
          </p>
          <ConnectLibrary />
        </section>
      )}
    </div>
  );
}

export function ImportMusicModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Bring in your YouTube Music" onClose={onClose} width={600}>
      <ImportOptions onDone={onClose} />
    </Modal>
  );
}
