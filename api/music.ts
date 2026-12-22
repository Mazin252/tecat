// Public YouTube Music catalogue for Tecat (Vercel Function, free Hobby plan).
//
// Built on YouTube.js (https://github.com/LuanRT/YouTube.js, MIT). The song/video
// rules follow ytmusicapi (https://github.com/sigma67/ytmusicapi, MIT):
//   ATV = official audio, OMV = official music video, OFFICIAL_SOURCE_MUSIC =
//   other official music video, UGC = uploaded by a user.
// Ordinary YouTube videos have no music details on YouTube Music, so they are
// dropped here and never reach the app.
//
// It only reads public data: no account, cookie, key or token is ever sent, and
// no audio passes through (songs play in YouTube's own embedded player).
import { Innertube, Log } from 'youtubei.js';

Log.setLevel(Log.Level.NONE); // new page parts it doesn't know yet are not errors for us

export interface MusicTrack {
  id: string;
  source: 'youtube';
  videoId: string;
  title: string;
  artist: string;
  album?: string;
  artwork?: string;
  durationSec?: number;
  channelId?: string;
}
interface Summary {
  id: string;
  title: string;
  owner: string;
  artwork?: string;
  count?: number;
  year?: number;
}

const OFFICIAL = new Set(['MUSIC_VIDEO_TYPE_ATV', 'MUSIC_VIDEO_TYPE_OMV', 'MUSIC_VIDEO_TYPE_OFFICIAL_SOURCE_MUSIC']);
const UGC = 'MUSIC_VIDEO_TYPE_UGC';
const MAX_TRACKS = 1000;

class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// ---------------- session (anonymous, reused while the function is warm) ----------------
let session: { at: number; yt: Promise<Innertube> } | null = null;
function client(): Promise<Innertube> {
  if (!session || Date.now() - session.at > 3 * 3600_000) {
    const yt = Innertube.create({ retrieve_player: false, lang: 'en', location: 'US' });
    session = { at: Date.now(), yt };
    yt.catch(() => (session = null));
  }
  return session.yt;
}

// ---------------- helpers ----------------
/** Every value stored under `key`, anywhere in a raw response. */
export function walk(o: any, key: string, out: any[] = [], depth = 0): any[] {
  if (!o || typeof o !== 'object' || depth > 40) return out;
  for (const k of Object.keys(o)) {
    if (k === key) out.push(o[k]);
    walk(o[k], key, out, depth + 1);
  }
  return out;
}
const text = (t: any): string => (t == null ? '' : typeof t === 'string' ? t : t.runs ? t.runs.map((r: any) => r.text).join('') : (t.text ?? t.toString?.() ?? ''));
const seconds = (s: string | undefined): number | undefined => {
  if (!s || !/^\d+(:\d\d){1,2}$/.test(s)) return undefined;
  return s.split(':').reduce((a, x) => a * 60 + Number(x), 0);
};
function art(thumbs: any): string | undefined {
  const list: any[] = Array.isArray(thumbs) ? thumbs : (thumbs?.contents ?? thumbs?.thumbnails ?? []);
  const best = [...list].sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0]?.url as string | undefined;
  return best?.replace(/=w\d+-h\d+/, '=w544-h544');
}
const bare = (id: string) => id.replace(/^VL/, '');

/** Official artist name(s) and channel from the byline runs YouTube Music shows. */
function byline(runs: any[] | undefined): { artist: string; album?: string; channelId?: string } {
  const parts: { text: string; id?: string }[] = (runs ?? []).map((r) => ({ text: r.text ?? '', id: r.navigationEndpoint?.browseEndpoint?.browseId }));
  const cut = parts.findIndex((p) => p.text.trim() === '•');
  const who = cut === -1 ? parts : parts.slice(0, cut);
  return {
    artist: who.map((p) => p.text).join('').trim(),
    album: parts.find((p) => p.id?.startsWith('MPREb'))?.text,
    channelId: who.find((p) => p.id?.startsWith('UC'))?.id,
  };
}

/**
 * Ask YouTube Music about up to 50 video ids. Songs come back with their music
 * details; ordinary videos come back empty, and removed ones not at all.
 */
export function readQueue(data: any): { songs: MusicTrack[]; notMusic: string[] } {
  const songs: MusicTrack[] = [];
  const notMusic: string[] = [];
  const seen = new Set<string>();
  // A song that also has a video version is wrapped with its counterpart: use the primary one.
  for (const q of walk(data, 'queueDatas').flat()) {
    const c = q?.content ?? {};
    const v = c.playlistPanelVideoRenderer ?? c.playlistPanelVideoWrapperRenderer?.primaryRenderer?.playlistPanelVideoRenderer;
    if (!v?.videoId || seen.has(v.videoId)) continue;
    seen.add(v.videoId);
    const song = readSong(v);
    if (song) songs.push(song);
    else notMusic.push(v.videoId);
  }
  return { songs, notMusic };
}

/** A song in a YouTube Music queue, or null for an ordinary video. */
function readSong(v: any): MusicTrack | null {
  const type = walk(v.navigationEndpoint, 'musicVideoType')[0];
  const title = text(v.title);
  const by = byline(v.longBylineText?.runs);
  if (!title || !(OFFICIAL.has(type) || type === UGC)) return null;
  return { id: `yt:${v.videoId}`, source: 'youtube', videoId: v.videoId, title, artist: by.artist || 'Unknown artist', album: by.album, channelId: by.channelId, artwork: art(v.thumbnail), durationSec: seconds(text(v.lengthText)) };
}

async function classify(ids: string[]): Promise<{ songs: MusicTrack[]; notMusic: string[]; missing: string[] }> {
  const yt = await client();
  let answered = false;
  let broken = 0;
  const ask = async (list: string[], retry = true): Promise<{ songs: MusicTrack[]; notMusic: string[] }> => {
    try {
      const r = await yt.actions.execute('/music/get_queue', { videoIds: list, client: 'YTMUSIC', parse: false } as any);
      answered = true;
      return readQueue((r as any).data);
    } catch (e) {
      // One deleted video makes the whole batch fail: split until it is isolated.
      // On its own such an id gets "404", or "500" however often it is asked.
      const status = Number(/status code (\d{3})/.exec(String((e as Error).message))?.[1]);
      if (status >= 500 && retry) return ask(list, false);
      if (status !== 404 && status !== 400 && !(status >= 500 && ++broken <= 12)) throw e;
      if (list.length === 1) return { songs: [], notMusic: [] };
      const mid = list.length >> 1;
      const [a, b] = await Promise.all([ask(list.slice(0, mid)), ask(list.slice(mid))]);
      return { songs: [...a.songs, ...b.songs], notMusic: [...a.notMusic, ...b.notMusic] };
    }
  };
  const r = await ask(ids);
  // Nothing at all came back: that is an outage, not a list of deleted videos.
  if (!answered && broken && ids.length > 1) throw new Error('get_queue unavailable');
  const known = new Set([...r.songs.map((s) => s.videoId), ...r.notMusic]);
  return { ...r, missing: ids.filter((id) => !known.has(id)) };
}

async function classifyAll(ids: string[]) {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += 50) chunks.push(ids.slice(i, i + 50));
  const map = new Map<string, MusicTrack>();
  for (let i = 0; i < chunks.length; i += 4) for (const r of await Promise.all(chunks.slice(i, i + 4).map(classify))) for (const s of r.songs) map.set(s.videoId, s);
  return map;
}

/** A row of a song list → track, plus its YouTube Music type. */
function fromItem(i: any, fallback: { artist?: string; artwork?: string; album?: string } = {}): { track: MusicTrack; type?: string } | null {
  if (!i?.id || !/^[\w-]{11}$/.test(i.id)) return null;
  const type = walk(i.overlay, 'musicVideoType')[0] ?? walk(i.flex_columns?.[0]?.title?.endpoint, 'musicVideoType')[0] ?? walk(i.endpoint, 'musicVideoType')[0];
  const people: any[] = i.artists?.length ? i.artists : (i.authors ?? []);
  return {
    type,
    track: {
      id: `yt:${i.id}`,
      source: 'youtube',
      videoId: i.id,
      title: text(i.title) || 'Untitled',
      artist: people.map((a) => a.name).join(', ') || fallback.artist || 'Unknown artist',
      album: i.album?.name ?? fallback.album,
      artwork: art(i.thumbnail) ?? fallback.artwork,
      durationSec: i.duration?.seconds,
      channelId: people.find((a) => a.channel_id?.startsWith('UC'))?.channel_id,
    },
  };
}

/** Keep songs only. User uploads are checked one step further with YouTube Music itself. */
async function musicOnly(rows: ({ track: MusicTrack; type?: string } | null)[]): Promise<{ tracks: MusicTrack[]; removed: number }> {
  const list = rows.filter((r): r is { track: MusicTrack; type?: string } => !!r);
  const unsure = [...new Set(list.filter((r) => r.type === UGC).map((r) => r.track.videoId))];
  const ok = unsure.length ? await classifyAll(unsure) : new Map<string, MusicTrack>();
  const seen = new Set<string>();
  const tracks = list.filter((r) => (OFFICIAL.has(r.type ?? '') || ok.has(r.track.videoId)) && !seen.has(r.track.id) && seen.add(r.track.id)).map((r) => r.track);
  return { tracks, removed: rows.length - tracks.length };
}

const card = (c: any, owner = ''): Summary | null => {
  const id = bare(c?.id ?? '');
  const title = text(c?.title);
  if (!id || !title) return null;
  const year = Number(c.year ?? /\b(19|20)\d\d\b/.exec(text(c.subtitle))?.[0]) || undefined;
  return { id, title, owner: named(c.author?.name ?? c.artists?.map((a: any) => a.name).join(', ')) || owner, artwork: art(c.thumbnail), year };
};
const named = (s: string | undefined) => (s && s !== 'N/A' ? s : '');
const cards = (list: any, owner?: string) => ((list ?? []) as any[]).map((c) => card(c, owner)).filter((c): c is Summary => !!c);

// ---------------- operations ----------------
async function search(q: string) {
  const { music } = await client();
  const get = (type: 'song' | 'artist' | 'album' | 'playlist') => music.search(q, { type }).catch(() => null);
  const [songs, artists, albums, lists] = await Promise.all([music.search(q, { type: 'song' }), get('artist'), get('album'), get('playlist')]);
  return {
    tracks: (await musicOnly(((songs.songs?.contents ?? []) as any[]).map((i) => fromItem(i)))).tracks,
    artists: ((artists?.artists?.contents ?? []) as any[]).filter((a) => a.id?.startsWith('UC')).map((a) => ({ id: a.id, name: a.name ?? text(a.title), artwork: art(a.thumbnail) })),
    playlists: [...cards(albums?.albums?.contents).slice(0, 12), ...cards(lists?.playlists?.contents).slice(0, 8)],
  };
}

async function playlist(id: string) {
  const { music } = await client();
  if (id.startsWith('MPREb')) {
    const a: any = await music.getAlbum(id);
    const h = a.header ?? {};
    const artwork = art(h.thumbnail);
    const owner = named(h.author?.name) || named(text(h.strapline_text_one)) || a.contents?.[0]?.artists?.[0]?.name || '';
    const { tracks, removed } = await musicOnly((a.contents ?? []).map((i: any) => fromItem(i, { artist: owner, artwork, album: text(h.title) })));
    return { id: /list=([\w-]+)/.exec(a.url ?? '')?.[1] ?? id, title: text(h.title) || 'Album', owner, artwork, tracks, removed, truncated: false };
  }
  let p: any = await music.getPlaylist(id);
  const h = p.header ?? {};
  const rows: any[] = [...p.items];
  // Playlists that don't exist and private ones look the same from outside.
  if (!rows.length && !text(h.title)) throw new ApiError(404, 'playlist_not_found', 'This playlist is private or doesn’t exist. Set it to Public or Unlisted in YouTube Music, then try again.');
  while (p.has_continuation && rows.length < MAX_TRACKS) {
    p = await p.getContinuation();
    if (!p.items.length) break;
    rows.push(...p.items);
  }
  const { tracks, removed } = await musicOnly(rows.map((i) => fromItem(i)));
  return { id, title: text(h.title) || 'Playlist', owner: named(h.author?.name) || named(text(h.strapline_text_one)) || named(h.facepile?.text?.toString?.()), artwork: art(h.thumbnail) ?? tracks[0]?.artwork, tracks, removed, truncated: !!p.has_continuation && rows.length >= MAX_TRACKS };
}

async function artist(id: string) {
  const { music } = await client();
  const a: any = await music.getArtist(id);
  const h = a.header ?? {};
  if (h.type !== 'MusicImmersiveHeader') throw new ApiError(404, 'not_an_artist', 'That channel isn’t an artist on YouTube Music.');
  const name = text(h.title);
  const section = (re: RegExp) => (a.sections as any[]).find((s) => re.test(text(s.title ?? s.header?.title)))?.contents;
  const top = section(/^(top )?songs$/i) ?? [];
  const all: any = await a.getAllSongs().catch(() => null);
  const { tracks } = await musicOnly(((all?.contents?.length ? all.contents : top) as any[]).slice(0, 50).map((i) => fromItem(i, { artist: name })));
  return {
    info: { id, name, artwork: art(h.thumbnail), description: text(h.description) || undefined },
    tracks: tracks.map((t) => ({ ...t, channelId: t.channelId ?? id })),
    albums: cards(section(/^albums$/i), name),
    singles: cards(section(/^singles/i), name),
  };
}

async function findArtist(name: string) {
  const { music } = await client();
  const r = await music.search(name, { type: 'artist' });
  const hit = ((r.artists?.contents ?? []) as any[]).find((a) => a.id?.startsWith('UC'));
  if (!hit) throw new ApiError(404, 'not_an_artist', 'No artist with that name on YouTube Music.');
  return artist(hit.id);
}

/** Which of these channels are artists on YouTube Music (others are ordinary YouTube channels). */
async function artistsAmong(ids: string[]) {
  const yt = await client();
  const hits = await Promise.all(
    ids.map(async (id) => {
      try {
        const r: any = await yt.actions.execute('/browse', { browseId: id, client: 'YTMUSIC', parse: false } as any);
        return r.data?.header?.musicImmersiveHeaderRenderer ? id : null;
      } catch (e) {
        if (/404|400/.test(String((e as Error).message))) return null;
        throw e;
      }
    }),
  );
  return { artists: hits.filter(Boolean) };
}

async function charts(region: string) {
  const yt = await client();
  const lists = async (cc: string) => {
    const r: any = await yt.actions.execute('/browse', { browseId: 'FEmusic_charts', formData: { selectedValues: [cc] }, client: 'YTMUSIC', parse: false } as any);
    return walk(r.data, 'musicTwoRowItemRenderer').map((c) => ({ title: text(c.title), id: bare(walk(c.navigationEndpoint, 'browseId')[0] ?? '') })).filter((c) => c.id);
  };
  let all = await lists(region);
  if (!all.length) all = await lists('ZZ'); // no chart for this country: worldwide
  const pick = all.find((c) => /^trending/i.test(c.title)) ?? all.find((c) => /daily top/i.test(c.title)) ?? all[0];
  if (!pick) throw new ApiError(404, 'no_charts', 'No music chart for this country.');
  return playlist(pick.id);
}

/** Songs like this one: the radio YouTube Music itself builds from a song. */
async function radio(id: string) {
  const yt = await client();
  const r: any = await yt.actions.execute('/next', { videoId: id, playlistId: `RDAMVM${id}`, isAudioOnly: true, client: 'YTMUSIC', parse: false } as any);
  return { tracks: readRadio(r.data) };
}
export function readRadio(data: any): MusicTrack[] {
  const seen = new Set<string>();
  const out: MusicTrack[] = [];
  for (const c of walk(data, 'playlistPanelRenderer').flatMap((p) => p?.contents ?? [])) {
    const v = c.playlistPanelVideoRenderer ?? c.playlistPanelVideoWrapperRenderer?.primaryRenderer?.playlistPanelVideoRenderer;
    if (!v?.videoId || seen.has(v.videoId)) continue;
    seen.add(v.videoId);
    const song = readSong(v);
    if (song) out.push(song);
  }
  return out;
}

const browse = async (body: object): Promise<any> => ((await (await client()).actions.execute('/browse', { ...body, client: 'YTMUSIC', parse: false } as any)) as any).data;

/** An album or playlist tile. */
function tile(c: any): Summary | null {
  const id = bare(c?.navigationEndpoint?.browseEndpoint?.browseId ?? '');
  const title = text(c?.title);
  if (!title || !LIST.test(id)) return null;
  const by = text(c.subtitle).split(' • ').slice(1).join(' • ');
  return { id, title, owner: by, artwork: art(walk(c.thumbnailRenderer, 'thumbnails')[0]) };
}
const tiles = (data: any) => {
  const seen = new Set<string>();
  return walk(data, 'musicTwoRowItemRenderer').map(tile).filter((t): t is Summary => !!t && !seen.has(t.id) && !!seen.add(t.id));
};

/** Moods and genres, in the groups YouTube Music uses. */
async function moods() {
  const groups = walk(await browse({ browseId: 'FEmusic_moods_and_genres' }), 'gridRenderer').map((g) => ({
    title: text(walk(g.header, 'title')[0]),
    items: walk(g.items, 'musicNavigationButtonRenderer')
      .map((b) => ({ title: text(b.buttonText), params: String(b.clickCommand?.browseEndpoint?.params ?? ''), color: `#${((b.solid?.leftStripeColor ?? 0x7c3aed) & 0xffffff).toString(16).padStart(6, '0')}` }))
      .filter((b) => b.title && MOOD.test(b.params)),
  }));
  return { groups: groups.filter((g) => g.items.length) };
}

async function mood(params: string) {
  const data = await browse({ browseId: 'FEmusic_moods_and_genres_category', params });
  const shelves = [...walk(data, 'musicCarouselShelfRenderer'), ...walk(data, 'gridRenderer')];
  const sections = shelves.map((s) => ({ title: text(walk(s.header, 'title')[0]) || 'Playlists', lists: tiles(s) })).filter((s) => s.lists.length);
  if (!sections.length) throw new ApiError(404, 'no_mood', 'Nothing to show here right now.');
  return { sections };
}

const newAlbums = async () => ({ lists: tiles(await browse({ browseId: 'FEmusic_new_releases_albums' })).slice(0, 60) });

// ---------------- HTTP ----------------
const NATIVE_APPS = ['tauri://localhost', 'http://tauri.localhost', 'https://tauri.localhost'];
const VIDEO = /^[\w-]{11}$/;
const CHANNEL = /^UC[\w-]{22}$/;
const MOOD = /^[\w-]{8,80}={0,2}$/;
const LIST = /^(?:(?:PL|OL|UU|RD|VL)[\w-]{2,80}|MPREb_[\w-]{5,40})$/;

function ids(raw: string | null, re: RegExp, max: number): string[] {
  const list = [...new Set((raw ?? '').split(',').filter(Boolean))];
  if (!list.length || list.length > max || !list.every((x) => re.test(x))) throw new ApiError(400, 'bad_ids', 'Invalid list of ids.');
  return list;
}

/** Runs one request. Returns the data and how long shared caches may keep it (seconds). */
async function run(q: URLSearchParams): Promise<[unknown, number]> {
  switch (q.get('op')) {
    case 'search': {
      const s = (q.get('q') ?? '').trim().slice(0, 120);
      if (!s) throw new ApiError(400, 'no_query', 'Type something to search for.');
      return [await search(s), 3600];
    }
    case 'playlist': {
      const id = q.get('id') ?? '';
      if (!LIST.test(id)) throw new ApiError(400, 'bad_playlist', 'That isn’t a playlist link Tecat can read.');
      return [await playlist(bare(id)), 300];
    }
    case 'artist': {
      const name = (q.get('name') ?? '').trim().slice(0, 120);
      return [name ? await findArtist(name) : await artist(ids(q.get('id'), CHANNEL, 1)[0]), 6 * 3600];
    }
    case 'artists':
      return [await artistsAmong(ids(q.get('ids'), CHANNEL, 10)), 86400];
    case 'songs': {
      const r = await classify(ids(q.get('ids'), VIDEO, 50));
      return [r, r.missing.length ? 3600 : 86400];
    }
    case 'charts': {
      const r = (q.get('region') ?? 'US').toUpperCase();
      if (!/^[A-Z]{2}$/.test(r)) throw new ApiError(400, 'bad_region', 'Use a two-letter country code.');
      return [await charts(r), 3 * 3600];
    }
    case 'radio':
      return [await radio(ids(q.get('id'), VIDEO, 1)[0]), 6 * 3600];
    case 'moods':
      return [await moods(), 86400];
    case 'mood': {
      const p = q.get('params') ?? '';
      if (!MOOD.test(p)) throw new ApiError(400, 'bad_mood', 'That category doesn’t exist.');
      return [await mood(p), 6 * 3600];
    }
    case 'new':
      return [await newAlbums(), 6 * 3600];
    default:
      throw new ApiError(404, 'unknown_op', 'Unknown request.');
  }
}

export async function GET(req: Request): Promise<Response> {
  const origin = req.headers.get('Origin') ?? '';
  const native = NATIVE_APPS.includes(origin);
  const headers: Record<string, string> = { 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', Vary: 'Origin' };
  if (native) headers['Access-Control-Allow-Origin'] = origin;
  const fail = (status: number, code: string, message: string) => new Response(JSON.stringify({ error: code, message }), { status, headers });
  // Only Tecat itself (website, desktop and Android apps) may use this from a browser.
  if (req.headers.get('Sec-Fetch-Site') === 'cross-site' && !native) return fail(403, 'forbidden', 'Not available to other sites.');
  try {
    const [data, ttl] = await run(new URL(req.url, 'http://localhost').searchParams);
    headers['Cache-Control'] = `public, max-age=60, s-maxage=${ttl}, stale-while-revalidate=${ttl}`;
    return new Response(JSON.stringify(data), { status: 200, headers });
  } catch (e) {
    if (e instanceof ApiError) return fail(e.status, e.code, e.message);
    console.error('music api', (e as Error).message?.slice(0, 300));
    session = null; // start with a fresh anonymous session next time
    return fail(502, 'music_unavailable', 'YouTube Music didn’t answer. Please try again in a moment.');
  }
}
