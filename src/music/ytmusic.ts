// The public YouTube Music catalogue: search, artists, albums, playlists, charts.
// Served by Tecat's own endpoint (api/music.ts), so it needs no sign-in, no API
// key and no Google permission. Only YouTube Music songs come back; ordinary
// YouTube videos are filtered out there.
import { isNativeApp } from '../core/platform';
import type { ArtistSummary, PlaylistSummary, SearchResults, Track } from './types';

const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
const SITE = 'https://tecat-one.vercel.app';
const base = () => (env.VITE_MUSIC_URL ?? '').trim() || (isNativeApp() ? SITE : '');

export class MusicError extends Error {
  constructor(message: string, public code: string) {
    super(message);
  }
}

async function get<T>(params: Record<string, string>, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${base()}/api/music?${new URLSearchParams(params)}`, { signal, credentials: 'omit', headers: { Accept: 'application/json' } });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new MusicError('Could not reach YouTube Music. Check your connection.', 'offline');
  }
  const json = (res.headers.get('Content-Type') ?? '').includes('application/json');
  const body: any = json ? await res.json().catch(() => null) : null;
  if (!res.ok || !body) throw new MusicError(body?.message ?? 'YouTube Music isn’t available right now. Please try again in a moment.', body?.error ?? 'unavailable');
  return body as T;
}

export interface MusicPlaylist {
  id: string;
  title: string;
  owner: string;
  artwork?: string;
  tracks: Track[];
  /** Items left out: ordinary videos, duplicates and songs that are no longer available. */
  removed: number;
  /** Longer than Tecat reads in one go. */
  truncated: boolean;
}
export interface MusicArtist {
  info: ArtistSummary;
  tracks: Track[];
  albums: PlaylistSummary[];
  singles: PlaylistSummary[];
}

export const search = (q: string, signal?: AbortSignal) => get<SearchResults>({ op: 'search', q }, signal);
export const playlist = (id: string, signal?: AbortSignal) => get<MusicPlaylist>({ op: 'playlist', id }, signal);
export const artist = (id: string, signal?: AbortSignal) => get<MusicArtist>({ op: 'artist', id }, signal);
export const artistByName = (name: string, signal?: AbortSignal) => get<MusicArtist>({ op: 'artist', name }, signal);
export const charts = (region: string, signal?: AbortSignal) => get<MusicPlaylist>({ op: 'charts', region }, signal);

/** Answers kept while the app is open, so going back to a page is instant. */
const kept = new Map<string, Promise<unknown>>();
function keep<T>(params: Record<string, string>): Promise<T> {
  const key = JSON.stringify(params);
  let p = kept.get(key) as Promise<T> | undefined;
  if (!p) {
    p = get<T>(params);
    if (kept.size > 60) kept.clear();
    kept.set(key, p);
    p.catch(() => kept.delete(key));
  }
  return p;
}
export interface Mood {
  title: string;
  params: string;
  color: string;
}
/** Songs like this one, starting with the song itself. */
export const radio = (videoId: string) => keep<{ tracks: Track[] }>({ op: 'radio', id: videoId });
export const moods = () => keep<{ groups: { title: string; items: Mood[] }[] }>({ op: 'moods' });
export const mood = (params: string) => keep<{ sections: { title: string; lists: PlaylistSummary[] }[] }>({ op: 'mood', params });
export const newAlbums = () => keep<{ lists: PlaylistSummary[] }>({ op: 'new' });

/** Run `job` over chunks of a list, a few at a time. */
async function inChunks<T, R>(list: T[], size: number, job: (chunk: T[]) => Promise<R>, onDone?: (done: number) => void): Promise<R[]> {
  const chunks: T[][] = [];
  for (let i = 0; i < list.length; i += size) chunks.push(list.slice(i, i + size));
  const out: R[] = new Array(chunks.length);
  let next = 0;
  let done = 0;
  await Promise.all(
    Array.from({ length: Math.min(4, chunks.length) }, async () => {
      while (next < chunks.length) {
        const i = next++;
        out[i] = await job(chunks[i]);
        done += chunks[i].length;
        onDone?.(done);
      }
    }),
  );
  return out;
}

/** Look up video ids on YouTube Music. Only real songs are in the answer, in the order asked. */
export async function songs(videoIds: string[], opts: { signal?: AbortSignal; onProgress?: (done: number, total: number) => void } = {}): Promise<Track[]> {
  const ids = [...new Set(videoIds)];
  const parts = await inChunks(ids, 50, (c) => get<{ songs: Track[] }>({ op: 'songs', ids: c.join(',') }, opts.signal), (d) => opts.onProgress?.(d, ids.length));
  const map = new Map(parts.flatMap((p) => p.songs).map((t) => [t.videoId, t]));
  return ids.map((id) => map.get(id)).filter((t): t is Track => !!t);
}

/** Of these YouTube channels, the ones that are artists on YouTube Music. */
export async function onlyArtists(channelIds: string[]): Promise<Set<string>> {
  const parts = await inChunks([...new Set(channelIds)], 10, (c) => get<{ artists: string[] }>({ op: 'artists', ids: c.join(',') }));
  return new Set(parts.flatMap((p) => p.artists));
}
