// Input validation for everything typed or pasted by the user or received from peers.

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const PLAYLIST_ID = /^(PL|OL|UU|LL|RD|FL|LM)[A-Za-z0-9_-]{2,64}$/;
const CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/;

export const isVideoId = (s: string) => VIDEO_ID.test(s);
export const isPlaylistId = (s: string) => PLAYLIST_ID.test(s);
export const isChannelId = (s: string) => CHANNEL_ID.test(s);

export interface ParsedYouTubeLink {
  videoId?: string;
  playlistId?: string;
  channelId?: string;
}

/** Parse youtube.com / music.youtube.com / youtu.be links, or a bare video id. */
export function parseYouTubeLink(input: string): ParsedYouTubeLink | null {
  const raw = input.trim();
  if (!raw) return null;
  if (isVideoId(raw)) return { videoId: raw };
  let url: URL;
  try {
    url = new URL(raw.startsWith('http') ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\.|^m\./, '');
  const out: ParsedYouTubeLink = {};
  if (host === 'youtu.be') {
    const id = url.pathname.slice(1).split('/')[0];
    if (isVideoId(id)) out.videoId = id;
  } else if (host === 'youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
    const v = url.searchParams.get('v');
    if (v && isVideoId(v)) out.videoId = v;
    const parts = url.pathname.split('/').filter(Boolean);
    if (!out.videoId && (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') && parts[1] && isVideoId(parts[1])) out.videoId = parts[1];
    if (parts[0] === 'channel' && parts[1] && isChannelId(parts[1])) out.channelId = parts[1];
    const list = url.searchParams.get('list');
    if (list && isPlaylistId(list)) out.playlistId = list;
  } else {
    return null;
  }
  return out.videoId || out.playlistId || out.channelId ? out : null;
}

export function isDiscordWebhookUrl(s: string): boolean {
  return /^https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d{5,25}\/[A-Za-z0-9_-]{20,100}$/.test(s.trim());
}

export function isDiscordClientId(s: string): boolean {
  return /^\d{15,25}$/.test(s.trim());
}

export function isGoogleClientId(s: string): boolean {
  return /^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(s.trim());
}

export function isYouTubeApiKey(s: string): boolean {
  return /^AIza[0-9A-Za-z_-]{35}$/.test(s.trim());
}

export function isRelayUrl(s: string): boolean {
  try {
    const u = new URL(s.trim());
    return u.protocol === 'ws:' || u.protocol === 'wss:';
  } catch {
    return false;
  }
}

export function isRoomCode(s: string): boolean {
  return /^[A-Z0-9]{6}$/.test(s.trim().toUpperCase());
}

/** Normalise free text from peers: strip control characters, trim, cap length. */
export function cleanText(s: unknown, max = 300): string {
  if (typeof s !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\u0000-\u001f\u007f​-‏‪-‮]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

const EMOJI_ALLOWED = ['🔥', '❤️', '😮', '😂', '🎉', '👏', '💜', '😢'];
export const REACTIONS = EMOJI_ALLOWED;
export const isAllowedReaction = (e: unknown): e is string => typeof e === 'string' && EMOJI_ALLOWED.includes(e);

/** Only allow https image URLs from known artwork hosts. */
export function safeImageUrl(u: unknown): string | undefined {
  if (typeof u !== 'string') return undefined;
  try {
    const url = new URL(u);
    if (url.protocol !== 'https:') return undefined;
    const ok = ['i.ytimg.com', 'yt3.ggpht.com', 'yt3.googleusercontent.com', 'cdn.discordapp.com'];
    return ok.includes(url.hostname) ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}
