// Lyrics from LRCLIB (https://lrclib.net) — a free, open lyrics database with a
// public API (no key). Synced (LRC) lyrics are highlighted line by line.
import type { Track } from './types';

export interface LyricLine {
  time: number; // seconds
  text: string;
}
export interface Lyrics {
  synced: LyricLine[] | null;
  plain: string | null;
  instrumental: boolean;
  source: 'LRCLIB';
}

const cache = new Map<string, Lyrics | null>();

export function parseLrc(lrc: string): LyricLine[] {
  const out: LyricLine[] = [];
  for (const line of lrc.split(/\r?\n/)) {
    const stamps = [...line.matchAll(/\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g)];
    if (!stamps.length) continue;
    const text = line.replace(/\[[^\]]*\]/g, '').trim();
    for (const m of stamps) out.push({ time: Number(m[1]) * 60 + Number(m[2].replace(':', '.')), text });
  }
  return out.sort((a, b) => a.time - b.time);
}

/** Index of the line being sung at `position` (−1 before the first line). */
export function activeLine(lines: LyricLine[], position: number): number {
  let lo = 0, hi = lines.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].time <= position + 0.25) (ans = mid), (lo = mid + 1);
    else hi = mid - 1;
  }
  return ans;
}

function toLyrics(j: any): Lyrics | null {
  if (!j || typeof j !== 'object') return null;
  const synced = typeof j.syncedLyrics === 'string' && j.syncedLyrics.trim() ? parseLrc(j.syncedLyrics) : null;
  const plain = typeof j.plainLyrics === 'string' && j.plainLyrics.trim() ? j.plainLyrics.trim() : null;
  if (!synced?.length && !plain && !j.instrumental) return null;
  return { synced: synced?.length ? synced : null, plain, instrumental: !!j.instrumental, source: 'LRCLIB' };
}

export async function fetchLyrics(t: Track, signal?: AbortSignal): Promise<Lyrics | null> {
  if (cache.has(t.id)) return cache.get(t.id)!;
  const title = t.title.replace(/\s*[([](feat|ft|with)[^)\]]*[)\]]/gi, '').trim();
  const base = 'https://lrclib.net/api';
  let result: Lyrics | null = null;
  const exact = new URLSearchParams({ track_name: title, artist_name: t.artist });
  if (t.durationSec) exact.set('duration', String(Math.round(t.durationSec)));
  const r1 = await fetch(`${base}/get?${exact}`, { signal });
  if (r1.ok) result = toLyrics(await r1.json());
  if (!result) {
    const r2 = await fetch(`${base}/search?${new URLSearchParams({ track_name: title, artist_name: t.artist })}`, { signal });
    if (r2.ok) {
      const list = (await r2.json()) as any[];
      const best = Array.isArray(list) ? list.find((x) => x.syncedLyrics) ?? list[0] : null;
      result = toLyrics(best);
    }
  }
  cache.set(t.id, result);
  return result;
}
