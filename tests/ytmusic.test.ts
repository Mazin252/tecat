import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { zipSync, strToU8 } from 'fflate';

// The app's modules expect a browser: give them just enough of one.
const memory = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => void memory.set(k, v), removeItem: (k: string) => void memory.delete(k), key: () => null, length: 0, clear: () => memory.clear() });

const { readQueue, readRadio, GET } = await import('../api/music');
const { applyRemote, importFromLink, syncPlaylist } = await import('../src/music/importer');
const { parseCsv, addFile, cleanNames, readTakeout, importTakeout } = await import('../src/music/takeout');
const { getState, setState } = await import('../src/core/store');
type Track = import('../src/music/types').Track;

const id = (n: number | string) => String(n).padStart(11, 'v');
const T = (n: number | string, title = `Song ${n}`): Track => ({ id: `yt:${id(n)}`, videoId: id(n), source: 'youtube', title, artist: 'Artist' });

/** A fake /api/music that knows some songs and playlists. */
function serve(playlists: Record<string, Track[] | null>, notMusic: string[] = []) {
  const seen: URLSearchParams[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    const q = new URL(url, 'http://x').searchParams;
    seen.push(q);
    const j = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
    if (q.get('op') === 'songs') return j({ songs: q.get('ids')!.split(',').filter((x) => !notMusic.includes(x)).map((x) => ({ ...T(x), id: `yt:${x}`, videoId: x })) });
    const tracks = playlists[q.get('id')!];
    return tracks ? j({ id: q.get('id'), title: 'Road trip', owner: 'Sam', tracks, removed: 1, truncated: false }) : j({ error: 'playlist_not_found', message: 'This playlist is private or doesn’t exist.' }, 404);
  });
  return seen;
}

beforeEach(() => setState({ playlists: [], history: [], favorites: [] }));
afterEach(() => vi.stubGlobal('fetch', undefined));

describe('YouTube Music only', () => {
  const panel = (videoId: string, type: string, title?: string) => ({
    content: { playlistPanelVideoRenderer: { videoId, ...(title && { title: { runs: [{ text: title }] }, longBylineText: { runs: [{ text: 'Artist', navigationEndpoint: { browseEndpoint: { browseId: 'UCabc' } } }, { text: ' • ' }, { text: 'Album', navigationEndpoint: { browseEndpoint: { browseId: 'MPREb_1' } } }] }, lengthText: { runs: [{ text: '3:07' }] } }), navigationEndpoint: { watchEndpoint: { watchEndpointMusicSupportedConfigs: { watchEndpointMusicConfig: { musicVideoType: type } } } } } },
  });
  it('reads a song radio: songs only, each once, also when a song is paired with its video', () => {
    const song = panel(id(1), 'MUSIC_VIDEO_TYPE_ATV', 'Audio').content;
    const paired = { playlistPanelVideoWrapperRenderer: { primaryRenderer: panel(id(2), 'MUSIC_VIDEO_TYPE_ATV', 'Paired').content, counterpart: [{ counterpartRenderer: panel(id(9), 'MUSIC_VIDEO_TYPE_OMV', 'Its video').content }] } };
    const r = readRadio({ tab: { playlistPanelRenderer: { contents: [song, song, paired, panel(id(3), 'MUSIC_VIDEO_TYPE_PODCAST_EPISODE', 'Talk').content, { automixPreviewVideoRenderer: {} }] } } });
    expect(r.map((t) => t.title)).toEqual(['Audio', 'Paired']);
  });
  it('refuses malformed radio and mood requests without asking YouTube Music', async () => {
    for (const q of ['op=radio&id=nope', 'op=radio', 'op=mood', 'op=mood&params=../x%20y'])
      expect((await GET(new Request(`http://localhost/api/music?${q}`))).status, q).toBe(400);
  });
  it('keeps official songs, music videos and uploaded songs; drops ordinary videos', () => {
    const r = readQueue({ queueDatas: [panel(id(1), 'MUSIC_VIDEO_TYPE_ATV', 'Audio'), panel(id(2), 'MUSIC_VIDEO_TYPE_OMV', 'Video'), panel(id(3), 'MUSIC_VIDEO_TYPE_UGC', 'Cover'), panel(id(4), 'MUSIC_VIDEO_TYPE_UGC'), panel(id(5), 'MUSIC_VIDEO_TYPE_PODCAST_EPISODE', 'Talk show')] });
    expect(r.songs.map((s) => s.title)).toEqual(['Audio', 'Video', 'Cover']);
    expect(r.notMusic).toEqual([id(4), id(5)]);
    expect(r.songs[0]).toMatchObject({ artist: 'Artist', album: 'Album', channelId: 'UCabc', durationSec: 187 });
  });
  it('uses the main version when a song comes with a video counterpart', () => {
    const inner = panel(id(1), 'MUSIC_VIDEO_TYPE_ATV', 'Song').content;
    const other = panel(id(2), 'MUSIC_VIDEO_TYPE_OMV', 'Song').content;
    const r = readQueue({ queueDatas: [{ content: { playlistPanelVideoWrapperRenderer: { primaryRenderer: inner, counterpart: [{ counterpartRenderer: other }] } } }] });
    expect(r.songs.map((s) => s.videoId)).toEqual([id(1)]);
  });
  it('refuses bad input and other websites before contacting YouTube', async () => {
    const status = async (qs: string, headers = {}) => (await GET(new Request(`http://localhost/api/music?${qs}`, { headers }))).status;
    expect(await status('op=playlist&id=../../etc')).toBe(400);
    expect(await status('op=songs&ids=short')).toBe(400);
    expect(await status(`op=songs&ids=${Array.from({ length: 51 }, (_, i) => id(i)).join(',')}`)).toBe(400);
    expect(await status('op=nope')).toBe(404);
    expect(await status('op=search&q=x', { 'Sec-Fetch-Site': 'cross-site', Origin: 'https://evil.example' })).toBe(403);
  });
});

describe('playlist links', () => {
  it('imports a public or unlisted playlist without any Google permission', async () => {
    const seen = serve({ PLroad1234567: [T(1), T(2)] });
    const r = await importFromLink('https://music.youtube.com/playlist?list=PLroad1234567&si=abc');
    expect(r.playlist).toMatchObject({ name: 'Road trip', remoteId: 'PLroad1234567' });
    expect(r.playlist.tracks).toHaveLength(2);
    expect(seen).toHaveLength(1);
    // same link again: updated, not duplicated
    serve({ PLroad1234567: [T(1), T(2), T(3)] });
    await importFromLink('https://music.youtube.com/playlist?list=PLroad1234567');
    expect(getState().playlists).toHaveLength(1);
    expect(getState().playlists[0].tracks).toHaveLength(3);
  });
  it('explains private playlists and wrong links', async () => {
    serve({});
    await expect(importFromLink('https://music.youtube.com/playlist?list=PLsecret12345')).rejects.toThrow(/private/);
    await expect(importFromLink('https://music.youtube.com/watch?v=aaaaaaaaaaa')).rejects.toThrow(/list=/);
    expect(getState().playlists).toHaveLength(0);
  });
  it('sync adds and removes what changed online, and keeps your own edits', () => {
    const mine = T('own');
    const p = { id: 'p', name: 'x', createdAt: 0, remoteId: 'PL', remoteTracks: [T(1).id, T(2).id, T(3).id], tracks: [T(3), mine, T(1)] }; // you removed 2, moved 3, added one
    const r = applyRemote(p, [T(2), T(3), T(4)]); // online: 1 removed, 4 added
    expect(r.tracks.map((t) => t.title)).toEqual(['Song 3', 'Song own', 'Song 4']);
    expect(r).toMatchObject({ added: 1, removed: 1 });
  });
  it('never empties a saved playlist when the online one comes back empty or missing', async () => {
    serve({ PLroad1234567: [T(1)] });
    const { playlist } = await importFromLink('https://music.youtube.com/playlist?list=PLroad1234567');
    serve({ PLroad1234567: [] });
    await expect(syncPlaylist(playlist.id)).rejects.toThrow(/kept/);
    serve({ PLroad1234567: null });
    await expect(syncPlaylist(playlist.id)).rejects.toThrow(/private/);
    expect(getState().playlists[0].tracks).toHaveLength(1);
    expect(getState().playlists[0].syncError).toMatch(/private/);
  });
});

describe('Google Takeout', () => {
  const empty = () => ({ playlists: [], library: [], history: [] }) as Parameters<typeof addFile>[0];
  it('reads CSV with quotes, commas and line breaks', () => {
    expect(parseCsv('\uFEFFa,"b, ""c""\nd"\r\n1,2\n')).toEqual([['a', 'b, "c"\nd'], ['1', '2']]);
  });
  it('recognises files by content, in any language', () => {
    const t = empty();
    addFile(t, 'Takeout/يوتيوب/قوائم/رحلة-فيديوهات.csv', `معرّف الفيديو,وقت الإضافة\n${id(1)},2025-01-02T10:00:00+00:00\n${id(2)},2025-01-02T10:00:00+00:00\n`);
    addFile(t, 'Takeout/x/playlists/Hip-Hop.csv', `Playlist ID,Channel ID,Time Created,Title\nPLabc,UCabc,2020,Hip-Hop\n\nVideo ID,Time Added\n${id(3)},2025-01-02\n`);
    addFile(t, 'Takeout/x/music library songs.csv', `Video ID,Song Title,Album Title,Artist Name 1\n${id(4)},"Hello, World",Album,Artist\n`);
    addFile(t, 'Takeout/x/comments.csv', `Comment ID,Channel ID,Time,Video ID\nUgx1,UCabc,2025,${id(9)}\n`);
    addFile(t, 'Takeout/x/subscriptions.csv', 'Channel Id,Channel Url,Channel Title\nUCabc,http://x,Someone\n');
    cleanNames(t.playlists);
    expect(t.playlists).toEqual([{ name: 'رحلة', ids: [id(1), id(2)] }, { name: 'Hip-Hop', ids: [id(3)] }]);
    expect(t.library).toEqual([id(4)]);
  });
  it('takes only YouTube Music plays from the watch history (JSON and HTML)', () => {
    const t = empty();
    addFile(t, 'watch-history.json', JSON.stringify([
      { header: 'YouTube Music', title: 'Watched B', titleUrl: `https://www.youtube.com/watch?v=${id(2)}`, time: '2025-03-02T10:00:00Z' },
      { header: 'YouTube', title: 'Watched a video', titleUrl: `https://www.youtube.com/watch?v=${id(8)}`, time: '2025-03-01T10:00:00Z' },
      { header: 'YouTube Music', title: 'Watched A', titleUrl: `https://music.youtube.com/watch?v=${id(1)}`, time: '2025-03-01T09:00:00Z' },
    ]));
    expect(t.history.map((h) => h.id)).toEqual([id(1), id(2)]);
    const cell = (app: string, n: number, when: string) => `<div class="outer-cell mdl-cell"><p class="mdl-typography--title">${app}<br></p><div class="content-cell">Watched <a href="https://www.youtube.com/watch?v=${id(n)}">S</a><br><a href="#">Artist</a><br>${when}<br></div></div>`;
    const h = empty();
    addFile(h, 'watch-history.html', `<html>${cell('YouTube Music', 5, 'Mar 2, 2025, 10:00:00\u202fAM UTC')}${cell('YouTube', 6, 'Mar 1, 2025, 10:00:00 AM UTC')}${cell('YouTube Music', 7, '٢ مارس 2025')}</html>`);
    expect(h.history.map((x) => x.id).sort()).toEqual([id(5), id(7)]);
    expect(h.history.find((x) => x.id === id(5))!.at).toBe(Date.parse('2025-03-02T10:00:00Z'));
  });
  it('imports a whole ZIP, songs only, and importing twice adds nothing twice', async () => {
    const zip = zipSync({
      'Takeout/YouTube and YouTube Music/playlists/Gym-videos.csv': strToU8(`Video ID,Added\n${id(1)},2025-01-01\n${id(2)},2025-01-01\n`),
      'Takeout/YouTube and YouTube Music/playlists/Vlogs-videos.csv': strToU8(`Video ID,Added\n${id(8)},2025-01-01\n`),
      'Takeout/YouTube and YouTube Music/music (library and uploads)/music library songs.csv': strToU8(`Video ID,Song Title,Album Title,Artist Name 1\n${id(3)},S,A,B\n`),
      'Takeout/YouTube and YouTube Music/history/watch-history.json': strToU8(JSON.stringify([{ header: 'YouTube Music', titleUrl: `https://www.youtube.com/watch?v=${id(1)}`, time: '2025-03-01T09:00:00Z' }])),
      'Takeout/YouTube and YouTube Music/videos/holiday.mp4': new Uint8Array(200_000),
    });
    const file = new File([zip as BlobPart], 'takeout.zip');
    serve({}, [id(8)]);
    const t = await readTakeout([file]);
    expect(t.playlists.map((p) => p.name).sort()).toEqual(['Gym', 'Vlogs']);
    expect(await importTakeout(t)).toEqual({ playlists: 2, songs: 3, plays: 1, skipped: 1, overLimit: 0 });
    expect(getState().playlists.map((p) => `${p.name}:${p.tracks.length}`).sort()).toEqual(['Gym:2', 'YouTube Music library:1']);
    await importTakeout(await readTakeout([file]));
    expect(getState().playlists.map((p) => p.tracks.length).sort()).toEqual([1, 2]);
    expect(getState().history).toHaveLength(1);
  });
  it('reports a damaged ZIP instead of importing half of it', async () => {
    await expect(readTakeout([new File([new Uint8Array([0x50, 0x4b, 3, 4, 20, 0, 0, 0, 8, 0, ...new Array(16).fill(9), 5, 0, 0, 0, ...strToU8('a.csv'), 255, 255, 255, 255])], 'x.zip')])).rejects.toThrow();
  });
});
