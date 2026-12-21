import { afterEach, describe, expect, it, vi } from 'vitest';
import { computeStats, countsAsPlay } from '../src/music/stats';
import { splitTitle, myPlaylists, YouTubeError } from '../src/music/youtube';
import type { HistoryEntry } from '../src/music/types';

const H = (id: string, artist: string, at: number, sec: number, dur = 200): HistoryEntry => ({ track: { id, source: 'youtube', title: id, artist, durationSec: dur }, at, listenedSec: sec });

describe('listening stats', () => {
  const now = new Date(2026, 11, 17, 20, 0).getTime();
  const day = 86400000;
  const history = [H('a', 'X', now - 1000, 120), H('a', 'X', now - day, 200), H('b', 'Y', now - 2 * day, 40), H('c', 'Y', now - 3 * day, 5), H('d', 'Z', now - 40 * day, 300)];

  it('counts real listens only (30 s or half a short track)', () => {
    expect(countsAsPlay(H('x', 'X', 0, 29))).toBe(false);
    expect(countsAsPlay(H('x', 'X', 0, 30))).toBe(true);
    expect(countsAsPlay(H('x', 'X', 0, 12, 20))).toBe(true);
  });

  it('aggregates plays, minutes, tops and streaks', () => {
    const s = computeStats(history, now, 7 * day);
    expect(s.plays).toBe(3);
    expect(s.minutes).toBe(Math.round((120 + 200 + 40 + 5) / 60));
    expect(s.topTracks[0]).toMatchObject({ id: 'a', plays: 2 });
    expect(s.topArtists.map((a) => a.artist)).toEqual(['X', 'Y']);
    expect(s.streakDays).toBe(3);
    expect(computeStats(history, now).plays).toBe(4);
  });
});

describe('YouTube helpers', () => {
  it('splits titles into song and artist', () => {
    expect(splitTitle('Song Name', 'Artist - Topic')).toEqual({ title: 'Song Name', artist: 'Artist' });
    expect(splitTitle('Band &amp; Co - Track (Official Video)', 'BandVEVO')).toEqual({ artist: 'Band & Co', title: 'Track' });
    expect(splitTitle('Just a title', 'Channel')).toEqual({ title: 'Just a title', artist: 'Channel' });
  });
});

describe('YouTube Data API client (mocked network)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('turns quota errors into a readable message', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ error: { message: 'quota', errors: [{ reason: 'quotaExceeded' }] } }), { status: 403 }));
    await expect(myPlaylists({ token: 'tok' })).rejects.toThrow(/daily quota/);
  });

  it('sends the person’s token, never a key', async () => {
    const seen: RequestInit[] = [];
    vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
      seen.push(init);
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    });
    await myPlaylists({ token: 'tok' });
    expect((seen[0].headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  it('reports network failures', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(myPlaylists({ token: 'tok' })).rejects.toBeInstanceOf(YouTubeError);
  });
});
