// YouTube Data API v3 client (official, documented endpoints only).
// https://developers.google.com/youtube/v3/docs
// Public data uses the user's own API key; account data (their playlists and
// liked videos) uses an OAuth token with the read-only scope.
import type { ArtistSummary, PlaylistSummary, SearchResults, Track } from './types';

const API = 'https://www.googleapis.com/youtube/v3';

export class YouTubeError extends Error {
  constructor(message: string, public status: number, public reason?: string) {
    super(message);
  }
}

/** API key, a browser-held OAuth token, or the Tecat server proxy (token stays server-side). */
export type Auth = { key: string } | { token: string } | { proxy: true };

async function call<T>(path: string, params: Record<string, string | undefined>, auth: Auth, signal?: AbortSignal): Promise<T> {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') qs.set(k, v);
  const headers: Record<string, string> = { Accept: 'application/json' };
  if ('key' in auth) qs.set('key', auth.key);
  else if ('token' in auth) headers.Authorization = `Bearer ${auth.token}`;
  const target = 'proxy' in auth ? `/api/youtube/${path}?${qs}` : `${API}/${path}?${qs}`;
  let res: Response;
  try {
    res = await fetch(target, { headers, signal, credentials: 'same-origin' });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new YouTubeError('Could not reach YouTube. Check your connection.', 0);
  }
  if (!res.ok) {
    let reason: string | undefined;
    let message = `YouTube request failed (${res.status})`;
    try {
      const body = await res.json();
      reason = body?.error?.errors?.[0]?.reason;
      if (body?.error?.message) message = String(body.error.message).replace(/<[^>]+>/g, '');
      else if (typeof body?.message === 'string') {
        // Tecat server errors (e.g. sign-in needed again)
        message = body.message;
        reason = typeof body.error === 'string' ? body.error : reason;
      }
    } catch {
      /* ignore */
    }
    if (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded') message = 'Your YouTube API key has used its daily quota. Search will work again after the quota resets.';
    else if (reason === 'keyInvalid' || res.status === 400 && /API key/i.test(message)) message = 'The YouTube API key was rejected. Check it in Settings.';
    else if (res.status === 401) message = 'Your YouTube sign-in expired. Reconnect in Settings.';
    else if (res.status === 429) message = 'YouTube is rate-limiting requests. Try again in a moment.';
    throw new YouTubeError(message, res.status, reason);
  }
  return res.json() as Promise<T>;
}

export function parseDuration(iso: string | undefined): number | undefined {
  if (!iso) return undefined;
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso);
  if (!m) return undefined;
  const [, d, h, mi, s] = m.map((x) => Number(x ?? 0));
  return d * 86400 + h * 3600 + mi * 60 + s;
}

const decodeEntities = (s: string) =>
  s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

/** Turn a video title + channel into song title / artist. */
export function splitTitle(rawTitle: string, channel: string): { title: string; artist: string } {
  const title = decodeEntities(rawTitle);
  const ch = decodeEntities(channel || '');
  if (/ - Topic$/.test(ch)) return { title, artist: ch.replace(/ - Topic$/, '') };
  const cleaned = title.replace(/\s*[([](official|lyric|audio|music|video|visualizer|hd|4k)[^)\]]*[)\]]/gi, '').trim();
  const dash = cleaned.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (dash) return { artist: dash[1].trim(), title: dash[2].trim() };
  return { title: cleaned || title, artist: ch.replace(/VEVO$/i, '').trim() || 'Unknown artist' };
}

const thumb = (t: any): string | undefined => t?.maxres?.url ?? t?.high?.url ?? t?.medium?.url ?? t?.default?.url;

export const thumbFor = (videoId: string) => `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

export function trackFromVideo(videoId: string, snippet: any, durationIso?: string): Track {
  const { title, artist } = splitTitle(snippet?.title ?? 'Untitled', snippet?.videoOwnerChannelTitle ?? snippet?.channelTitle ?? '');
  return {
    id: `yt:${videoId}`,
    source: 'youtube',
    videoId,
    title,
    artist,
    artwork: thumb(snippet?.thumbnails) ?? thumbFor(videoId),
    durationSec: parseDuration(durationIso),
    channelId: snippet?.videoOwnerChannelId ?? snippet?.channelId,
  };
}

/** Fetch details (duration, embeddability) for up to 50 ids, preserving order. */
export async function videos(ids: string[], auth: Auth, signal?: AbortSignal): Promise<Track[]> {
  if (!ids.length) return [];
  const res = await call<any>('videos', { part: 'snippet,contentDetails,status', id: ids.slice(0, 50).join(','), maxResults: '50' }, auth, signal);
  const map = new Map<string, Track>();
  for (const v of res.items ?? []) {
    if (v.status && v.status.embeddable === false) continue; // can't be played in an embedded player
    map.set(v.id, trackFromVideo(v.id, v.snippet, v.contentDetails?.duration));
  }
  return ids.map((id) => map.get(id)).filter(Boolean) as Track[];
}

export async function search(q: string, auth: Auth, signal?: AbortSignal): Promise<SearchResults> {
  const [songs, channels, lists] = await Promise.all([
    call<any>('search', { part: 'snippet', q, type: 'video', videoCategoryId: '10', videoEmbeddable: 'true', maxResults: '20', safeSearch: 'moderate' }, auth, signal),
    call<any>('search', { part: 'snippet', q, type: 'channel', maxResults: '8' }, auth, signal),
    call<any>('search', { part: 'snippet', q, type: 'playlist', maxResults: '10' }, auth, signal),
  ]);
  const ids = (songs.items ?? []).map((i: any) => i.id?.videoId).filter(Boolean);
  const tracks = await videos(ids, auth, signal);
  return {
    tracks,
    artists: (channels.items ?? []).map(
      (c: any): ArtistSummary => ({ id: c.id?.channelId ?? c.snippet?.channelId, name: decodeEntities(c.snippet?.title ?? '').replace(/ - Topic$/, ''), artwork: thumb(c.snippet?.thumbnails), description: decodeEntities(c.snippet?.description ?? '') }),
    ),
    playlists: (lists.items ?? []).map(
      (p: any): PlaylistSummary => ({ id: p.id?.playlistId, title: decodeEntities(p.snippet?.title ?? ''), owner: decodeEntities(p.snippet?.channelTitle ?? ''), artwork: thumb(p.snippet?.thumbnails) }),
    ),
    nextPageToken: songs.nextPageToken,
  };
}

export interface ChannelInfo extends ArtistSummary {
  banner?: string;
  subscribers?: number;
  uploadsPlaylistId?: string;
}

export async function channel(id: string, auth: Auth, signal?: AbortSignal): Promise<ChannelInfo | null> {
  const res = await call<any>('channels', { part: 'snippet,contentDetails,statistics,brandingSettings', id }, auth, signal);
  const c = res.items?.[0];
  if (!c) return null;
  return {
    id: c.id,
    name: decodeEntities(c.snippet?.title ?? '').replace(/ - Topic$/, ''),
    artwork: thumb(c.snippet?.thumbnails),
    description: decodeEntities(c.snippet?.description ?? ''),
    subscribers: c.statistics?.hiddenSubscriberCount ? undefined : Number(c.statistics?.subscriberCount ?? 0) || undefined,
    uploadsPlaylistId: c.contentDetails?.relatedPlaylists?.uploads,
  };
}

export async function channelPlaylists(channelId: string, auth: Auth, signal?: AbortSignal): Promise<PlaylistSummary[]> {
  const res = await call<any>('playlists', { part: 'snippet,contentDetails', channelId, maxResults: '25' }, auth, signal);
  return (res.items ?? []).map(toPlaylistSummary);
}

export async function myPlaylists(auth: Auth, signal?: AbortSignal): Promise<PlaylistSummary[]> {
  const res = await call<any>('playlists', { part: 'snippet,contentDetails', mine: 'true', maxResults: '50' }, auth, signal);
  return (res.items ?? []).map(toPlaylistSummary);
}

export async function myLiked(auth: Auth, signal?: AbortSignal): Promise<Track[]> {
  const res = await call<any>('videos', { part: 'snippet,contentDetails', myRating: 'like', maxResults: '50' }, auth, signal);
  return (res.items ?? []).map((v: any) => trackFromVideo(v.id, v.snippet, v.contentDetails?.duration));
}

function toPlaylistSummary(p: any): PlaylistSummary {
  return { id: p.id, title: decodeEntities(p.snippet?.title ?? ''), owner: decodeEntities(p.snippet?.channelTitle ?? ''), artwork: thumb(p.snippet?.thumbnails), count: p.contentDetails?.itemCount };
}

export async function playlistInfo(id: string, auth: Auth, signal?: AbortSignal): Promise<PlaylistSummary | null> {
  const res = await call<any>('playlists', { part: 'snippet,contentDetails', id }, auth, signal);
  return res.items?.[0] ? toPlaylistSummary(res.items[0]) : null;
}

/** Playlist tracks, following pages up to `limit` items. */
export async function playlistTracks(id: string, auth: Auth, limit = 200, signal?: AbortSignal): Promise<Track[]> {
  const out: Track[] = [];
  let pageToken: string | undefined;
  do {
    const res = await call<any>('playlistItems', { part: 'snippet,contentDetails', playlistId: id, maxResults: '50', pageToken }, auth, signal);
    const ids = (res.items ?? []).map((i: any) => i.contentDetails?.videoId).filter(Boolean);
    out.push(...(await videos(ids, auth, signal)));
    pageToken = res.nextPageToken;
  } while (pageToken && out.length < limit);
  return out.slice(0, limit);
}

/**
 * Basic info for a pasted link without an API key, via YouTube's public oEmbed
 * endpoint. Falls back to a generic title if the browser blocks the request.
 */
export async function oembedTrack(videoId: string): Promise<Track> {
  const base: Track = { id: `yt:${videoId}`, source: 'youtube', videoId, title: 'YouTube track', artist: 'YouTube', artwork: thumbFor(videoId) };
  try {
    const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}`);
    if (!res.ok) return base;
    const j = await res.json();
    const { title, artist } = splitTitle(String(j.title ?? ''), String(j.author_name ?? ''));
    return { ...base, title: title || base.title, artist: artist || base.artist };
  } catch {
    return base;
  }
}

// ---------------- personalised data (Google sign-in) & charts ----------------

/** Most popular music videos in a region — YouTube's official chart (videos?chart=mostPopular). */
export async function trending(auth: Auth, regionCode: string, signal?: AbortSignal): Promise<Track[]> {
  const res = await call<any>('videos', { part: 'snippet,contentDetails,status', chart: 'mostPopular', videoCategoryId: '10', regionCode, maxResults: '30' }, auth, signal);
  return (res.items ?? []).filter((v: any) => v.status?.embeddable !== false).map((v: any) => trackFromVideo(v.id, v.snippet, v.contentDetails?.duration));
}

/** The signed-in user's YouTube channel (name + avatar). */
export async function myChannel(auth: Auth, signal?: AbortSignal): Promise<{ id: string; name: string; avatar?: string } | null> {
  const res = await call<any>('channels', { part: 'snippet', mine: 'true' }, auth, signal);
  const c = res.items?.[0];
  return c ? { id: c.id, name: decodeEntities(c.snippet?.title ?? ''), avatar: thumb(c.snippet?.thumbnails) } : null;
}

/** Channels the user subscribes to (their followed artists), up to `limit`. */
export async function mySubscriptions(auth: Auth, limit = 100, signal?: AbortSignal): Promise<ArtistSummary[]> {
  const out: ArtistSummary[] = [];
  let pageToken: string | undefined;
  do {
    const res = await call<any>('subscriptions', { part: 'snippet', mine: 'true', maxResults: '50', order: 'relevance', pageToken }, auth, signal);
    for (const s of res.items ?? [])
      out.push({ id: s.snippet?.resourceId?.channelId, name: decodeEntities(s.snippet?.title ?? '').replace(/ - Topic$/, ''), artwork: thumb(s.snippet?.thumbnails), description: decodeEntities(s.snippet?.description ?? '') });
    pageToken = res.nextPageToken;
  } while (pageToken && out.length < limit);
  return out.filter((a) => a.id).slice(0, limit);
}

/** All liked videos (pages through the list), up to `limit`. */
export async function myLikedAll(auth: Auth, limit = 250, signal?: AbortSignal): Promise<Track[]> {
  const out: Track[] = [];
  let pageToken: string | undefined;
  do {
    const res = await call<any>('videos', { part: 'snippet,contentDetails,status', myRating: 'like', maxResults: '50', pageToken }, auth, signal);
    for (const v of res.items ?? []) if (v.status?.embeddable !== false) out.push(trackFromVideo(v.id, v.snippet, v.contentDetails?.duration));
    pageToken = res.nextPageToken;
  } while (pageToken && out.length < limit);
  return out.slice(0, limit);
}

/** Uploads-playlist ids for up to 50 channels in one call (1 quota unit). */
export async function uploadsPlaylists(channelIds: string[], auth: Auth, signal?: AbortSignal): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (!channelIds.length) return map;
  const res = await call<any>('channels', { part: 'contentDetails', id: channelIds.slice(0, 50).join(','), maxResults: '50' }, auth, signal);
  for (const c of res.items ?? []) if (c.contentDetails?.relatedPlaylists?.uploads) map.set(c.id, c.contentDetails.relatedPlaylists.uploads);
  return map;
}

/** Newest items of a playlist with their publish dates (cheap: 1 unit). */
export async function latestItems(playlistId: string, auth: Auth, max = 6, signal?: AbortSignal): Promise<{ videoId: string; publishedAt: number }[]> {
  const res = await call<any>('playlistItems', { part: 'contentDetails', playlistId, maxResults: String(max) }, auth, signal);
  return (res.items ?? [])
    .map((i: any) => ({ videoId: i.contentDetails?.videoId, publishedAt: Date.parse(i.contentDetails?.videoPublishedAt ?? '') || 0 }))
    .filter((i: any) => i.videoId);
}

/** Album-like playlists for an artist (YouTube's auto-generated albums use OLAK5uy_ ids). */
export async function albumsFor(artist: string, auth: Auth, signal?: AbortSignal): Promise<PlaylistSummary[]> {
  const res = await call<any>('search', { part: 'snippet', q: `${artist} album`, type: 'playlist', maxResults: '8' }, auth, signal);
  const lists: PlaylistSummary[] = (res.items ?? []).map((p: any) => ({ id: p.id?.playlistId, title: decodeEntities(p.snippet?.title ?? ''), owner: decodeEntities(p.snippet?.channelTitle ?? '').replace(/ - Topic$/, ''), artwork: thumb(p.snippet?.thumbnails) }));
  return lists.filter((l) => l.id).sort((a, b) => Number(b.id.startsWith('OLAK5uy_')) - Number(a.id.startsWith('OLAK5uy_')));
}

/** Songs by an artist name (used to build mixes). */
export async function songsBy(artist: string, auth: Auth, max = 15, signal?: AbortSignal): Promise<Track[]> {
  const res = await call<any>('search', { part: 'snippet', q: artist, type: 'video', videoCategoryId: '10', videoEmbeddable: 'true', maxResults: String(max) }, auth, signal);
  return videos((res.items ?? []).map((i: any) => i.id?.videoId).filter(Boolean), auth, signal);
}
