// Pure playback-queue logic (no side effects) so it can be unit tested.
import type { QueueState, RepeatMode, Track } from './types';

export const emptyQueue = (): QueueState => ({ tracks: [], index: -1, shuffle: false, repeat: 'off', unshuffled: null });

export function shuffleArray<T>(items: T[], rand: () => number = Math.random): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Replace the queue with `tracks` and start at `start`. */
export function playList(q: QueueState, tracks: Track[], start = 0, rand?: () => number): QueueState {
  if (!tracks.length) return { ...q, tracks: [], index: -1, unshuffled: null };
  const startIdx = Math.max(0, Math.min(start, tracks.length - 1));
  if (!q.shuffle) return { ...q, tracks: tracks.slice(), index: startIdx, unshuffled: null };
  const first = tracks[startIdx];
  const rest = shuffleArray(tracks.filter((_, i) => i !== startIdx), rand);
  return { ...q, tracks: [first, ...rest], index: 0, unshuffled: tracks.slice() };
}

export function current(q: QueueState): Track | null {
  return q.index >= 0 && q.index < q.tracks.length ? q.tracks[q.index] : null;
}

export function enqueue(q: QueueState, tracks: Track[]): QueueState {
  const next = { ...q, tracks: [...q.tracks, ...tracks], unshuffled: q.unshuffled ? [...q.unshuffled, ...tracks] : null };
  if (next.index < 0 && next.tracks.length) next.index = 0;
  return next;
}

export function playNext(q: QueueState, track: Track): QueueState {
  const at = q.index + 1;
  const tracks = [...q.tracks.slice(0, at), track, ...q.tracks.slice(at)];
  return { ...q, tracks, index: q.index < 0 ? 0 : q.index, unshuffled: q.unshuffled ? [...q.unshuffled, track] : null };
}

export function removeAt(q: QueueState, i: number): QueueState {
  if (i < 0 || i >= q.tracks.length) return q;
  const removed = q.tracks[i];
  const tracks = q.tracks.filter((_, k) => k !== i);
  let index = q.index;
  if (i < q.index) index -= 1;
  else if (i === q.index) index = Math.min(index, tracks.length - 1);
  const unshuffled = q.unshuffled ? removeFirst(q.unshuffled, removed) : null;
  return { ...q, tracks, index: tracks.length ? index : -1, unshuffled };
}

function removeFirst(list: Track[], t: Track) {
  const k = list.findIndex((x) => x.id === t.id);
  return k < 0 ? list : list.filter((_, i) => i !== k);
}

export function move(q: QueueState, from: number, to: number): QueueState {
  if (from === to || from < 0 || to < 0 || from >= q.tracks.length || to >= q.tracks.length) return q;
  const tracks = q.tracks.slice();
  const [t] = tracks.splice(from, 1);
  tracks.splice(to, 0, t);
  let index = q.index;
  if (from === q.index) index = to;
  else if (from < q.index && to >= q.index) index -= 1;
  else if (from > q.index && to <= q.index) index += 1;
  return { ...q, tracks, index };
}

export function jump(q: QueueState, i: number): QueueState {
  if (i < 0 || i >= q.tracks.length) return q;
  return { ...q, index: i };
}

/**
 * Advance after a track ends (`auto`) or the user presses next.
 * Returns null index (-1) semantics through `ended` flag when playback should stop.
 */
export function next(q: QueueState, auto: boolean): { queue: QueueState; ended: boolean } {
  if (!q.tracks.length) return { queue: q, ended: true };
  if (auto && q.repeat === 'one') return { queue: q, ended: false };
  if (q.index + 1 < q.tracks.length) return { queue: { ...q, index: q.index + 1 }, ended: false };
  if (q.repeat === 'all' || (!auto && q.repeat === 'one')) return { queue: { ...q, index: 0 }, ended: false };
  return { queue: q, ended: true };
}

export function prev(q: QueueState): QueueState {
  if (!q.tracks.length) return q;
  if (q.index > 0) return { ...q, index: q.index - 1 };
  if (q.repeat === 'all') return { ...q, index: q.tracks.length - 1 };
  return q;
}

export function setShuffle(q: QueueState, on: boolean, rand?: () => number): QueueState {
  if (on === q.shuffle) return q;
  const cur = current(q);
  if (on) {
    const original = q.tracks.slice();
    const head = q.tracks.slice(0, q.index + 1);
    const tail = shuffleArray(q.tracks.slice(q.index + 1), rand);
    return { ...q, shuffle: true, tracks: [...head, ...tail], unshuffled: original };
  }
  const restored = q.unshuffled ?? q.tracks;
  const index = cur ? Math.max(0, restored.findIndex((t) => t.id === cur.id)) : -1;
  return { ...q, shuffle: false, tracks: restored.slice(), index: restored.length ? index : -1, unshuffled: null };
}

export function cycleRepeat(mode: RepeatMode): RepeatMode {
  return mode === 'off' ? 'all' : mode === 'all' ? 'one' : 'off';
}
