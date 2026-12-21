// Local listening statistics computed from playback history only (never uploaded).
import type { HistoryEntry } from './types';

export interface ListeningStats {
  plays: number;
  minutes: number;
  uniqueTracks: number;
  topTracks: { title: string; artist: string; artwork?: string; plays: number; id: string }[];
  topArtists: { artist: string; plays: number; minutes: number }[];
  byHour: number[]; // 24 buckets of minutes
  byWeekday: number[]; // 7 buckets of minutes, 0 = Sunday
  streakDays: number;
}

const DAY = 86_400_000;

export function dayKey(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

/** Count only real listens: at least 30 seconds or 50% of a short track. */
export function countsAsPlay(e: HistoryEntry): boolean {
  const d = e.track.durationSec ?? 0;
  return e.listenedSec >= 30 || (d > 0 && e.listenedSec >= d / 2);
}

export function computeStats(history: HistoryEntry[], now = Date.now(), sinceMs = Infinity): ListeningStats {
  const entries = history.filter((e) => now - e.at <= sinceMs);
  const plays = entries.filter(countsAsPlay);
  const trackMap = new Map<string, { title: string; artist: string; artwork?: string; plays: number; id: string }>();
  const artistMap = new Map<string, { artist: string; plays: number; minutes: number }>();
  const byHour = new Array(24).fill(0);
  const byWeekday = new Array(7).fill(0);
  let seconds = 0;
  for (const e of entries) {
    seconds += e.listenedSec;
    const d = new Date(e.at);
    byHour[d.getHours()] += e.listenedSec / 60;
    byWeekday[d.getDay()] += e.listenedSec / 60;
    const a = artistMap.get(e.track.artist) ?? { artist: e.track.artist, plays: 0, minutes: 0 };
    a.minutes += e.listenedSec / 60;
    artistMap.set(e.track.artist, a);
  }
  for (const e of plays) {
    const t = trackMap.get(e.track.id) ?? { title: e.track.title, artist: e.track.artist, artwork: e.track.artwork, plays: 0, id: e.track.id };
    t.plays += 1;
    trackMap.set(e.track.id, t);
    artistMap.get(e.track.artist)!.plays += 1;
  }
  const days = new Set(entries.filter(countsAsPlay).map((e) => dayKey(e.at)));
  let streak = 0;
  for (let t = now; days.has(dayKey(t)); t -= DAY) streak++;
  return {
    plays: plays.length,
    minutes: Math.round(seconds / 60),
    uniqueTracks: trackMap.size,
    topTracks: [...trackMap.values()].sort((a, b) => b.plays - a.plays).slice(0, 10),
    topArtists: [...artistMap.values()].filter((a) => a.plays > 0).sort((a, b) => b.plays - a.plays || b.minutes - a.minutes).slice(0, 8),
    byHour: byHour.map((m) => Math.round(m)),
    byWeekday: byWeekday.map((m) => Math.round(m)),
    streakDays: streak,
  };
}
