import { describe, expect, it } from 'vitest';
import * as Q from '../src/music/queue';
import type { Track } from '../src/music/types';

const t = (n: number): Track => ({ id: `yt:${String(n).padStart(11, 'a')}`, source: 'youtube', title: `Song ${n}`, artist: 'A', videoId: String(n).padStart(11, 'a') });
const list = [1, 2, 3, 4, 5].map(t);
const seeded = () => {
  let s = 42;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
};

describe('queue', () => {
  it('plays a list from a start index', () => {
    const q = Q.playList(Q.emptyQueue(), list, 2);
    expect(Q.current(q)?.title).toBe('Song 3');
  });

  it('advances and stops at the end with repeat off', () => {
    let q = Q.playList(Q.emptyQueue(), list, 4);
    const r = Q.next(q, true);
    expect(r.ended).toBe(true);
    q = { ...q, repeat: 'all' };
    expect(Q.current(Q.next(q, true).queue)?.title).toBe('Song 1');
  });

  it('repeat one keeps the same track on auto-advance but skips on manual next', () => {
    const q = { ...Q.playList(Q.emptyQueue(), list, 1), repeat: 'one' as const };
    expect(Q.current(Q.next(q, true).queue)?.title).toBe('Song 2');
    expect(Q.current(Q.next(q, false).queue)?.title).toBe('Song 3');
  });

  it('shuffle keeps the current track first and restores order when turned off', () => {
    let q = Q.playList(Q.emptyQueue(), list, 2);
    q = Q.setShuffle(q, true, seeded());
    expect(Q.current(q)?.title).toBe('Song 3');
    expect(q.tracks.slice(0, 3).map((x) => x.title)).toEqual(['Song 1', 'Song 2', 'Song 3']);
    expect(new Set(q.tracks.map((x) => x.id)).size).toBe(5);
    q = Q.setShuffle(q, false);
    expect(q.tracks.map((x) => x.title)).toEqual(list.map((x) => x.title));
    expect(Q.current(q)?.title).toBe('Song 3');
  });

  it('removing the current or earlier tracks keeps the index consistent', () => {
    let q = Q.playList(Q.emptyQueue(), list, 2);
    q = Q.removeAt(q, 0);
    expect(Q.current(q)?.title).toBe('Song 3');
    q = Q.removeAt(q, q.index);
    expect(Q.current(q)?.title).toBe('Song 4');
    q = Q.removeAt(Q.removeAt(Q.removeAt(q, 0), 0), 0);
    q = Q.removeAt(q, 0);
    expect(q.index).toBe(-1);
  });

  it('move follows the current track', () => {
    let q = Q.playList(Q.emptyQueue(), list, 1);
    q = Q.move(q, 1, 4);
    expect(Q.current(q)?.title).toBe('Song 2');
    expect(q.index).toBe(4);
    q = Q.move(q, 0, 4);
    expect(Q.current(q)?.title).toBe('Song 2');
  });

  it('playNext inserts after the current track and enqueue appends', () => {
    let q = Q.playList(Q.emptyQueue(), list, 0);
    q = Q.playNext(q, t(9));
    expect(q.tracks[1].title).toBe('Song 9');
    q = Q.enqueue(q, [t(8)]);
    expect(q.tracks.at(-1)?.title).toBe('Song 8');
    expect(Q.enqueue(Q.emptyQueue(), [t(1)]).index).toBe(0);
  });

  it('cycles repeat modes', () => {
    expect(Q.cycleRepeat('off')).toBe('all');
    expect(Q.cycleRepeat('all')).toBe('one');
    expect(Q.cycleRepeat('one')).toBe('off');
  });
});
