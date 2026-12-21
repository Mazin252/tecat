// Brings playlists into Tecat from a YouTube Music link and keeps them in sync.
// Public and unlisted playlists need no sign-in and no Google permission. A
// private one only opens if the person connected their library.
import { getState, setState, toast } from '../core/store';
import { parseYouTubeLink } from '../core/validate';
import * as YTM from './ytmusic';
import * as YT from './youtube';
import { libraryAuth } from './auth';
import { createPlaylist } from './library';
import type { Playlist, Track } from './types';

const SYNC_EVERY = 60 * 60_000; // an hour
const MAX_TRACKS = 1000;

/** A YouTube Music playlist or album: public first, then the person's own private ones. */
export async function loadPlaylist(id: string, signal?: AbortSignal): Promise<YTM.MusicPlaylist> {
  try {
    return await YTM.playlist(id, signal);
  } catch (e) {
    const auth = (e as YTM.MusicError).code === 'playlist_not_found' ? await libraryAuth() : null;
    if (!auth) throw e;
    const [info, ids] = await Promise.all([YT.playlistInfo(id, auth, signal), YT.playlistVideoIds(id, auth, MAX_TRACKS, signal)]);
    if (!info) throw e;
    const tracks = await YTM.songs(ids, { signal });
    return { id, title: info.title, owner: info.owner, artwork: tracks[0]?.artwork ?? info.artwork, tracks, removed: ids.length - tracks.length, truncated: ids.length >= MAX_TRACKS };
  }
}

/**
 * Apply what changed online to the saved copy. Songs added online are added,
 * songs removed online are removed, and your own changes (order, songs you added
 * or took out here) stay as they are.
 */
export function applyRemote(p: Playlist, remote: Track[]): { tracks: Track[]; added: number; removed: number } {
  const before = new Set(p.remoteTracks ?? p.tracks.map((t) => t.id));
  const now = new Set(remote.map((t) => t.id));
  const kept = p.tracks.filter((t) => !before.has(t.id) || now.has(t.id));
  const have = new Set(kept.map((t) => t.id));
  const fresh = remote.filter((t) => !before.has(t.id) && !have.has(t.id));
  return { tracks: [...kept, ...fresh], added: fresh.length, removed: p.tracks.length - kept.length };
}

const patch = (id: string, change: Partial<Playlist>) => setState((s) => ({ playlists: s.playlists.map((p) => (p.id === id ? { ...p, ...change } : p)) }));

/** Bring one playlist up to date with YouTube Music. */
export async function syncPlaylist(id: string): Promise<{ added: number; removed: number } | null> {
  const start = getState().playlists.find((p) => p.id === id);
  if (!start?.remoteId) return null;
  try {
    const remote = await loadPlaylist(start.remoteId);
    const p = getState().playlists.find((x) => x.id === id); // may have changed while loading
    if (!p) return null;
    // An empty or cut-off answer must never delete saved songs.
    if (!remote.tracks.length && p.tracks.length) throw new Error('The online playlist came back empty, so your saved copy was kept.');
    const r = remote.truncated ? applyRemote({ ...p, remoteTracks: remote.tracks.map((t) => t.id).filter((x) => (p.remoteTracks ?? []).includes(x)) }, remote.tracks) : applyRemote(p, remote.tracks);
    patch(id, { tracks: r.tracks, remoteTracks: remote.tracks.map((t) => t.id), syncedAt: Date.now(), syncError: undefined });
    return { added: r.added, removed: r.removed };
  } catch (e) {
    patch(id, { syncError: (e as Error).message, syncedAt: Date.now() });
    throw e;
  }
}

/** Import from a pasted link. Pasting the same link again just syncs it. */
export async function importFromLink(link: string): Promise<{ playlist: Playlist; removed: number; truncated: boolean }> {
  const id = parseYouTubeLink(link)?.playlistId;
  if (!id) throw new Error('Paste a playlist link from YouTube Music (Share → Copy link). It contains “list=”.');
  const existing = getState().playlists.find((p) => p.remoteId === id);
  if (existing) {
    await syncPlaylist(existing.id);
    return { playlist: getState().playlists.find((p) => p.id === existing.id)!, removed: 0, truncated: false };
  }
  const r = await loadPlaylist(id);
  if (!r.tracks.length) throw new Error('No YouTube Music songs were found in that playlist.');
  return { playlist: createPlaylist(r.title, r.tracks, id, true), removed: r.removed, truncated: r.truncated };
}

let running = false;
async function syncDue() {
  if (running || navigator.onLine === false) return;
  running = true;
  try {
    // One at a time, quietly: this runs in the background.
    for (const p of getState().playlists.filter((x) => x.remoteId && Date.now() - (x.syncedAt ?? 0) > SYNC_EVERY)) await syncPlaylist(p.id).catch(() => undefined);
  } finally {
    running = false;
  }
}

/** Keep linked playlists fresh: when Tecat opens, comes back to the front, and hourly. */
export function startPlaylistSync() {
  void syncDue();
  setInterval(syncDue, SYNC_EVERY);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void syncDue());
}

export async function syncNow(p: Playlist) {
  try {
    const r = await syncPlaylist(p.id);
    if (r) toast(r.added || r.removed ? 'Playlist updated' : 'Already up to date', r.added || r.removed ? `${r.added} added, ${r.removed} removed` : p.name, 'success');
  } catch (e) {
    toast('Couldn’t sync this playlist', (e as Error).message, 'error');
  }
}
