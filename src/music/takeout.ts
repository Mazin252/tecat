// Reads a Google Takeout export ("YouTube and YouTube Music") on this device.
// The file is never uploaded: only the video ids found inside are looked up on
// YouTube Music, to keep songs and drop ordinary videos.
//
// Takeout translates file and column names into the account's language, so files
// are recognised by what they contain, not by what they are called.
import { Unzip, UnzipInflate, strFromU8 } from 'fflate';
import { getState, setState } from '../core/store';
import { createPlaylist } from './library';
import { songs } from './ytmusic';
import type { HistoryEntry, Track } from './types';

export interface Takeout {
  playlists: { name: string; ids: string[] }[];
  /** Songs saved to the YouTube Music library. */
  library: string[];
  /** Plays marked "YouTube Music" in the watch history, oldest first. */
  history: { id: string; at: number }[];
}

const VIDEO = /^[A-Za-z0-9_-]{11}$/;
const MAX_FILE = 60 * 1024 * 1024;
const MAX_SONGS = 5000;
const MAX_HISTORY = 1000;

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') (cell += '"'), i++;
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') row.push(cell), (cell = '');
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows.filter((r) => r.some((x) => x.trim()));
}

/** Video ids from the first column, if that is what the file lists. */
function listedVideos(rows: string[][]): { ids: string[]; columns: number } | null {
  // Older exports put a few lines about the playlist above the list itself.
  const first = rows.findIndex((r) => VIDEO.test(r[0]?.trim() ?? ''));
  if (first === -1) return null;
  const body = rows.slice(first);
  const ids = body.map((r) => r[0].trim()).filter((x) => VIDEO.test(x));
  if (ids.length < body.length * 0.8) return null;
  return { ids, columns: Math.max(...body.map((r) => r.length)) };
}

const baseName = (path: string) => path.split('/').pop()!.replace(/\.[^.]+$/, '');

/**
 * "Road trip-videos" → "Road trip". The ending is translated, so it is taken off
 * when every playlist in the export shares it, or when it is a known word.
 */
export function cleanNames(playlists: Takeout['playlists']) {
  const end = (n: string) => /[-–]\s?([^-–]{3,14})$/.exec(n)?.[0];
  const shared = playlists.length > 1 && playlists.every((p) => end(p.name) && end(p.name) === end(playlists[0].name)) ? end(playlists[0].name) : undefined;
  for (const p of playlists) {
    const cut = shared ?? /[-–]\s?(videos?|vídeos|vidéos|video’s|filmy|видео|فيديوهات|مقاطع الفيديو)$/i.exec(p.name)?.[0];
    if (cut) p.name = p.name.slice(0, -cut.length).trim() || p.name;
  }
}

const videoIdOf = (url: string) => /[?&]v=([A-Za-z0-9_-]{11})/.exec(url)?.[1];

function historyFromJson(text: string): Takeout['history'] {
  let list: any;
  try {
    list = JSON.parse(text);
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  return list
    .filter((e) => e?.header === 'YouTube Music' || String(e?.titleUrl ?? '').includes('music.youtube.com'))
    .map((e) => ({ id: videoIdOf(String(e.titleUrl ?? '')) ?? '', at: Date.parse(e.time) }))
    .filter((e) => e.id && Number.isFinite(e.at))
    .reverse();
}

function historyFromHtml(text: string, now = Date.now()): Takeout['history'] {
  const out: Takeout['history'] = [];
  for (const cell of text.split('outer-cell').slice(1)) {
    if (!/>\s*YouTube Music\s*</.test(cell) && !cell.includes('music.youtube.com/watch')) continue;
    const id = videoIdOf(cell.replace(/&amp;/g, '&'));
    if (!id) continue;
    const when = /<br>([^<]*\d{4}[^<]*)<(?:br|\/div)/.exec(cell.slice(cell.indexOf('watch?v=')))?.[1] ?? '';
    // Dates are written in the account's language; unreadable ones keep their order instead.
    const at = Date.parse(when.replace(/[\u202f\u00a0]/g, ' '));
    out.push({ id, at: Number.isFinite(at) ? at : now - out.length * 60_000 });
  }
  return out.reverse();
}

/** Sort one file of the export into the right place. Unknown files are ignored. */
export function addFile(into: Takeout, path: string, text: string) {
  if (/\.json$/i.test(path)) into.history.push(...historyFromJson(text));
  else if (/\.html?$/i.test(path)) into.history.push(...historyFromHtml(text));
  else if (/\.csv$/i.test(path)) {
    const found = listedVideos(parseCsv(text));
    if (!found) return;
    // A playlist lists id + date. The music library also has title, album and artists.
    if (found.columns >= 4) into.library.push(...found.ids);
    else into.playlists.push({ name: baseName(path), ids: [...new Set(found.ids)] });
  }
}

const wanted = (name: string) => /\.(csv|json|html?)$/i.test(name) && !/(^|\/)(__MACOSX|archive_browser)/.test(name);

/** Read ZIP, CSV, JSON or HTML files picked by the person. Large videos inside a ZIP are skipped, not loaded. */
export async function readTakeout(files: Iterable<File>): Promise<Takeout> {
  const out: Takeout = { playlists: [], library: [], history: [] };
  for (const file of files) {
    if (/\.zip$/i.test(file.name)) await readZip(file, (name, text) => addFile(out, name, text));
    else if (wanted(file.name) && file.size <= MAX_FILE) addFile(out, file.name, await file.text());
  }
  cleanNames(out.playlists);
  out.library = [...new Set(out.library)];
  out.history.sort((a, b) => a.at - b.at);
  return out;
}

async function readZip(file: File, found: (name: string, text: string) => void) {
  let failure: Error | null = null;
  const unzip = new Unzip((entry) => {
    if (!wanted(entry.name)) return;
    const parts: Uint8Array[] = [];
    let size = 0;
    entry.ondata = (err, data, final) => {
      if (err) return void (failure = err);
      size += data.length;
      if (size > MAX_FILE) return void entry.terminate();
      parts.push(data);
      if (!final) return;
      const all = new Uint8Array(size);
      let at = 0;
      for (const p of parts) all.set(p, at), (at += p.length);
      found(entry.name, strFromU8(all));
    };
    entry.start();
  });
  unzip.register(UnzipInflate);
  const reader = file.stream().getReader();
  for (;;) {
    const { done, value } = await reader.read();
    unzip.push(value ?? new Uint8Array(), done);
    if (failure) throw new Error('This ZIP file is damaged. Download it from Google again.');
    if (done) break;
  }
}

export interface TakeoutResult {
  playlists: number;
  songs: number;
  plays: number;
  /** Ordinary YouTube videos and unavailable songs that were left out. */
  skipped: number;
  /** Left out because the export is longer than Tecat imports at once. */
  overLimit: number;
}

/** Save an export into the library: playlists, saved songs and YouTube Music plays. */
export async function importTakeout(t: Takeout, onProgress?: (done: number, total: number) => void): Promise<TakeoutResult> {
  const plays = t.history.slice(-MAX_HISTORY);
  const wantedIds = [...new Set([...t.playlists.flatMap((p) => p.ids), ...t.library, ...plays.map((h) => h.id)])];
  const ids = wantedIds.slice(0, MAX_SONGS);
  const map = new Map((await songs(ids, { onProgress })).map((x) => [x.videoId!, x]));
  const pick = (list: string[]) => list.map((id) => map.get(id)).filter((x): x is Track => !!x);

  let playlists = 0;
  const save = (name: string, list: string[]) => {
    const tracks = pick(list);
    if (!tracks.length) return;
    // Importing a newer export updates the playlist made by the last one.
    const old = getState().playlists.find((p) => p.name === name && !p.remoteId);
    if (old) {
      const have = new Set(old.tracks.map((x) => x.id));
      setState((s) => ({ playlists: s.playlists.map((p) => (p.id === old.id ? { ...p, tracks: [...p.tracks, ...tracks.filter((x) => !have.has(x.id))] } : p)) }));
    } else createPlaylist(name, tracks, undefined, true);
    playlists++;
  };
  for (const p of t.playlists) save(p.name, p.ids);
  if (t.library.length) save('YouTube Music library', t.library);

  // Shown in History and used for mixes. Takeout doesn't say how long a song was
  // played, so these don't count towards listening stats.
  const seen = new Set(getState().history.map((h) => `${h.track.id}|${h.at}`));
  const entries: HistoryEntry[] = plays
    .map((h) => ({ track: map.get(h.id)!, at: h.at, listenedSec: 0 }))
    .filter((h) => h.track && !seen.has(`${h.track.id}|${h.at}`));
  if (entries.length) setState((s) => ({ history: [...entries, ...s.history].sort((a, b) => a.at - b.at).slice(-2000) }));
  return { playlists, songs: map.size, plays: entries.length, skipped: ids.length - map.size, overLimit: wantedIds.length - ids.length };
}
