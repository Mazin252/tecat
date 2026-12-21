// YouTube Data API v3 client (official, documented endpoints only).
// https://developers.google.com/youtube/v3/docs
// Used only for a person's own private library (their playlists, likes and
// follows), with the read-only permission they gave. Everything public comes from
// YouTube Music instead (ytmusic.ts), which also decides what counts as a song.
import type { ArtistSummary, PlaylistSummary, Track } from './types';

const API = 'https://www.googleapis.com/youtube/v3';

export class YouTubeError extends Error {
  constructor(message: string, public status: number, public reason?: string) {
    super(message);
  }
}

/** A browser-held OAuth token, or the Tecat server proxy (token stays server-side). */
export type Auth = { token: string } | { proxy: true };

async function call<T>(path: string, params: Record<string, string | undefined>, auth: Auth, signal?: AbortSignal): Promise<T> {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') qs.set(k, v);
  const headers: Record<string, string> = { Accept: 'application/json' };
  if ('token' in auth) headers.Authorization = `Bearer ${auth.token}`;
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
    else if (res.status === 401) message = 'Your YouTube sign-in expired. Reconnect in Settings.';
    else if (res.status === 429) message = 'YouTube is rate-limiting requests. Try again in a moment.';
    throw new YouTubeError(message, res.status, reason);
  }
  return res.json() as Promise<T>;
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

export async function myPlaylists(auth: Auth, signal?: AbortSignal): Promise<PlaylistSummary[]> {
  const res = await call<any>('playlists', { part: 'snippet,contentDetails', mine: 'true', maxResults: '50' }, auth, signal);
  return (res.items ?? []).map(toPlaylistSummary);
}

function toPlaylistSummary(p: any): PlaylistSummary {
  return { id: p.id, title: decodeEntities(p.snippet?.title ?? ''), owner: decodeEntities(p.snippet?.channelTitle ?? ''), artwork: thumb(p.snippet?.thumbnails), count: p.contentDetails?.itemCount };
}

export async function playlistInfo(id: string, auth: Auth, signal?: AbortSignal): Promise<PlaylistSummary | null> {
  const res = await call<any>('playlists', { part: 'snippet,contentDetails', id }, auth, signal);
  return res.items?.[0] ? toPlaylistSummary(res.items[0]) : null;
}

/** Video ids in a playlist, following pages up to `limit`. */
export async function playlistVideoIds(id: string, auth: Auth, limit = 1000, signal?: AbortSignal): Promise<string[]> {
  const out: string[] = [];
  let pageToken: string | undefined;
  do {
    const res = await call<any>('playlistItems', { part: 'contentDetails', playlistId: id, maxResults: '50', pageToken }, auth, signal);
    for (const i of res.items ?? []) if (i.contentDetails?.videoId) out.push(i.contentDetails.videoId);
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

/** Ids of liked videos (songs and ordinary videos alike), newest first, up to `limit`. */
export async function myLikedIds(auth: Auth, limit = 1000, signal?: AbortSignal): Promise<string[]> {
  const out: string[] = [];
  let pageToken: string | undefined;
  do {
    const res = await call<any>('videos', { part: 'id', myRating: 'like', maxResults: '50', pageToken }, auth, signal);
    for (const v of res.items ?? []) out.push(v.id);
    pageToken = res.nextPageToken;
  } while (pageToken && out.length < limit);
  return out.slice(0, limit);
}
