// Local library: playlists, favorites and history (stored on this device).
import { getState, setState, toast } from '../core/store';
import { cleanText } from '../core/validate';
import type { Playlist, Track } from './types';

/** With `remoteId` the playlist follows that YouTube Music playlist (see importer.ts). */
export function createPlaylist(name: string, tracks: Track[] = [], remoteId?: string, quiet = false): Playlist {
  const p: Playlist = { id: crypto.randomUUID(), name: cleanText(name, 80) || 'New playlist', tracks, createdAt: Date.now(), ...(remoteId && { remoteId, remoteTracks: tracks.map((t) => t.id), syncedAt: Date.now() }) };
  setState((s) => ({ playlists: [p, ...s.playlists] }));
  if (!quiet) toast('Playlist created', p.name, 'success');
  return p;
}

export function renamePlaylist(id: string, name: string) {
  const n = cleanText(name, 80);
  if (!n) return;
  setState((s) => ({ playlists: s.playlists.map((p) => (p.id === id ? { ...p, name: n } : p)) }));
}

export function deletePlaylist(id: string) {
  const p = getState().playlists.find((x) => x.id === id);
  setState((s) => ({ playlists: s.playlists.filter((x) => x.id !== id) }));
  if (p) toast('Playlist deleted', p.name, 'success');
}

export function addToPlaylist(id: string, tracks: Track[]) {
  const p = getState().playlists.find((x) => x.id === id);
  if (!p) return;
  const fresh = tracks.filter((t) => !p.tracks.some((x) => x.id === t.id));
  setState((s) => ({ playlists: s.playlists.map((x) => (x.id === id ? { ...x, tracks: [...x.tracks, ...fresh] } : x)) }));
  toast(fresh.length ? `Added to ${p.name}` : `Already in ${p.name}`, fresh.length === 1 ? fresh[0].title : fresh.length > 1 ? `${fresh.length} tracks` : undefined, 'success', fresh[0]?.artwork);
}

export function removeFromPlaylist(id: string, index: number) {
  setState((s) => ({ playlists: s.playlists.map((x) => (x.id === id ? { ...x, tracks: x.tracks.filter((_, i) => i !== index) } : x)) }));
}

export function movePlaylistTrack(id: string, from: number, to: number) {
  setState((s) => ({
    playlists: s.playlists.map((x) => {
      if (x.id !== id) return x;
      const t = x.tracks.slice();
      const [m] = t.splice(from, 1);
      t.splice(to, 0, m);
      return { ...x, tracks: t };
    }),
  }));
}

export function clearHistory() {
  setState({ history: [] });
  toast('Listening history cleared', undefined, 'success');
}

/** Most recent unique tracks from history. */
export function recentTracks(limit = 12): Track[] {
  const seen = new Set<string>();
  const out: Track[] = [];
  const h = getState().history;
  for (let i = h.length - 1; i >= 0 && out.length < limit; i--) {
    const t = h[i].track;
    if (!seen.has(t.id)) {
      seen.add(t.id);
      out.push(t);
    }
  }
  return out;
}
