// Home shelves (ideas borrowed from Spotify/Apple Music home screens), built only
// from your history and favorites (on this device), your YouTube Music library if
// you connected or imported it, and YouTube Music's public charts and artists.
import { getState } from '../core/store';
import type { PlaylistSummary, Track } from './types';
import * as YTM from './ytmusic';
import { shuffleArray } from './queue';
import { hashHue } from '../ui/util';

export interface Seed {
  name: string;
  channelId?: string;
  artwork?: string;
  weight: number;
}

export interface Mix {
  id: string;
  kind: 'supermix' | 'artist' | 'discover' | 'liked';
  title: string;
  subtitle: string;
  artist?: string;
  artwork: string[];
  hue: number;
}

const PREFIX = 'tecat:v1:shelf2:';

function cacheGet<T>(key: string, maxAgeMs: number): T | null {
  try {
    const v = JSON.parse(localStorage.getItem(PREFIX + key) ?? 'null');
    return v && Date.now() - v.at < maxAgeMs ? (v.data as T) : null;
  } catch {
    return null;
  }
}
function cacheSet(key: string, data: unknown) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify({ at: Date.now(), data }));
  } catch {
    /* full */
  }
}
export function clearShelfCache() {
  Object.keys(localStorage)
    .filter((k) => k.startsWith(PREFIX))
    .forEach((k) => localStorage.removeItem(k));
}

const uniq = (list: Track[]) => {
  const seen = new Set<string>();
  return list.filter((t) => !seen.has(t.id) && seen.add(t.id));
};

/** Artists you care about, weighted: plays ×2, likes/favorites ×1, subscriptions ×1. */
export function seedArtists(limit = 8): Seed[] {
  const s = getState();
  const map = new Map<string, Seed>();
  const add = (name: string, w: number, channelId?: string, artwork?: string) => {
    if (!name || name === 'Unknown artist' || name === 'Local file' || name === 'YouTube') return;
    const key = name.toLowerCase();
    const cur = map.get(key) ?? { name, weight: 0 };
    cur.weight += w;
    cur.channelId ??= channelId;
    cur.artwork ??= artwork;
    map.set(key, cur);
  };
  for (const h of s.history.slice(-500)) if (h.track.source === 'youtube') add(h.track.artist, 2, h.track.channelId, h.track.artwork);
  for (const t of s.google.liked) add(t.artist, 1, t.channelId, t.artwork);
  for (const t of s.favorites) add(t.artist, 1.5, t.channelId, t.artwork);
  for (const a of s.google.artists.slice(0, 40)) add(a.name, 1, a.id, a.artwork);
  return [...map.values()].sort((a, b) => b.weight - a.weight).slice(0, limit);
}

export function listenAgain(limit = 16): Track[] {
  const s = getState();
  const recent: Track[] = [];
  for (let i = s.history.length - 1; i >= 0 && recent.length < limit * 2; i--) recent.push(s.history[i].track);
  return uniq([...recent, ...s.favorites, ...s.google.liked]).slice(0, limit);
}

function knownTracks(): Track[] {
  const s = getState();
  return uniq([...s.history.map((h) => h.track), ...s.favorites, ...s.google.liked]).filter((t) => t.source === 'youtube');
}

export function mixes(): Mix[] {
  const known = knownTracks();
  const out: Mix[] = [];
  if (known.length >= 3)
    out.push({ id: 'supermix', kind: 'supermix', title: 'Your Supermix', subtitle: 'Everything you love, shuffled', artwork: shuffleArray(known).slice(0, 4).map((t) => t.artwork ?? ''), hue: 275 });
  const seeds = seedArtists(7);
  seeds.slice(0, 6).forEach((seed, i) => {
    const others = seeds.filter((x) => x.name !== seed.name).slice(i % 3, (i % 3) + 2).map((x) => x.name);
    const arts = known.filter((t) => t.artist === seed.name).slice(0, 4).map((t) => t.artwork ?? '');
    out.push({ id: `artist:${seed.name}`, kind: 'artist', artist: seed.name, title: `${seed.name} Mix`, subtitle: [seed.name, ...others].join(', '), artwork: arts.length ? arts : [seed.artwork ?? ''], hue: hashHue(seed.name) });
  });
  if (getState().google.liked.length) out.push({ id: 'liked', kind: 'liked', title: 'Liked Songs Mix', subtitle: 'Your YouTube Music likes', artwork: getState().google.liked.slice(0, 4).map((t) => t.artwork ?? ''), hue: 300 });
  out.push({ id: 'discover', kind: 'discover', title: 'Discover Mix', subtitle: 'Popular songs you haven’t played', artwork: [], hue: 255 });
  return out;
}

/** Resolve a mix to a playable list. */
export async function mixTracks(mix: Mix): Promise<Track[]> {
  const known = knownTracks();
  if (mix.kind === 'supermix') return shuffleArray(known).slice(0, 60);
  if (mix.kind === 'liked') return shuffleArray(getState().google.liked);
  if (mix.kind === 'discover') {
    const played = new Set(known.map((t) => t.id));
    const t = await trendingForYou();
    return shuffleArray(t.filter((x) => !played.has(x.id)));
  }
  const artist = mix.artist!;
  const local = known.filter((t) => t.artist === artist);
  let remote = cacheGet<Track[]>(`songs:${artist}`, 12 * 3600_000);
  if (!remote) {
    remote = (await artistInfo({ name: artist, weight: 1 }).catch(() => null))?.tracks.slice(0, 20) ?? [];
    if (remote.length) cacheSet(`songs:${artist}`, remote);
  }
  // Mix the artist with a sprinkle of your other favourites (like Spotify's Daily Mix).
  const others = shuffleArray(known.filter((t) => t.artist !== artist)).slice(0, 8);
  return shuffleArray(uniq([...local, ...remote, ...others]));
}

export function regionCode(): string {
  const set = getState().settings.trendingRegion.trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(set)) return set;
  const m = /-([A-Z]{2})\b/i.exec(navigator.language || '');
  return m ? m[1].toUpperCase() : 'US';
}

/** Songs, albums and singles of an artist (cached for half a day). */
async function artistInfo(seed: Seed, signal?: AbortSignal): Promise<YTM.MusicArtist> {
  const key = `artist:${seed.name.toLowerCase()}`;
  const cached = cacheGet<YTM.MusicArtist>(key, 12 * 3600_000);
  if (cached) return cached;
  // The saved channel can be an uploader rather than the artist: fall back to the name.
  const a = seed.channelId ? await YTM.artist(seed.channelId, signal).catch(() => YTM.artistByName(seed.name, signal)) : await YTM.artistByName(seed.name, signal);
  cacheSet(key, a);
  return a;
}

/** YouTube Music's chart for your region, ordered so artists you like come first. */
export async function trendingForYou(signal?: AbortSignal): Promise<Track[]> {
  const region = regionCode();
  let list = cacheGet<Track[]>(`trending:${region}`, 3 * 3600_000);
  if (!list) {
    list = (await YTM.charts(region, signal)).tracks;
    cacheSet(`trending:${region}`, list);
  }
  const liked = new Set(seedArtists(20).map((s) => s.name.toLowerCase()));
  return list.slice().sort((a, b) => Number(liked.has(b.artist.toLowerCase())) - Number(liked.has(a.artist.toLowerCase())));
}

const uniqLists = (lists: PlaylistSummary[]) => {
  const seen = new Set<string>();
  return lists.filter((l) => !seen.has(l.id) && seen.add(l.id));
};

export async function albumsForYou(signal?: AbortSignal): Promise<PlaylistSummary[]> {
  const artists = await Promise.all(seedArtists(4).map((s) => artistInfo(s, signal).catch(() => null)));
  return uniqLists(artists.flatMap((a) => (a?.albums ?? []).slice(0, 4).map((l) => ({ ...l, owner: l.owner || a!.info.name }))));
}

/** Albums and singles from this year and last by the artists you play and follow. */
export async function newReleases(signal?: AbortSignal): Promise<PlaylistSummary[]> {
  const since = new Date().getFullYear() - 1;
  const artists = await Promise.all(seedArtists(8).map((s) => artistInfo(s, signal).catch(() => null)));
  const all = artists.flatMap((a) => [...(a?.singles ?? []).slice(0, 3), ...(a?.albums ?? []).slice(0, 2)].map((l) => ({ ...l, owner: l.owner || a!.info.name })));
  return uniqLists(all.filter((l) => (l.year ?? 0) >= since)).sort((a, b) => (b.year ?? 0) - (a.year ?? 0)).slice(0, 24);
}
