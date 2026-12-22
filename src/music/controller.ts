// Playback controller: connects the queue (pure logic), the audio engine,
// history/stats, desktop media controls (Media Session API), notifications,
// Discord presence and listening rooms.
import { engine } from './engine';
import * as Q from './queue';
import type { Track, HistoryEntry } from './types';
import { getState, setState, toast, logDiag } from '../core/store';
import { updatePresence } from '../social/presence';
import { roomHooks } from '../social/roomBridge';
import { radio } from './ytmusic';

let tickTimer: ReturnType<typeof setInterval> | null = null;
let listenedThisTrack = 0;
let lastTickAt = 0;
let historyTrack: Track | null = null;
let historyStartedAt = 0;
/** Songs in a row that would not play. */
let failures = 0;

function setPlayer(p: Partial<ReturnType<typeof getState>['player']>) {
  setState((s) => ({ player: { ...s.player, ...p } }));
}

// ---------------- engine events ----------------
engine.bind({
  onReady: () => setPlayer({ ytReady: true }),
  onPlaying: (playing) => {
    setPlayer({ playing, error: null });
    if (playing) failures = 0;
    if (playing) startTick();
    else stopTick();
    syncMediaSession();
    updatePresence();
    roomHooks.onLocalPlayState?.(playing);
  },
  onBuffering: (buffering) => setPlayer({ buffering }),
  onDuration: (duration) => setPlayer({ duration }),
  onEnded: () => {
    commitHistory();
    if (getState().sleepAt === -1) {
      setState({ sleepAt: null });
      setPlayer({ playing: false });
      toast('Sleep timer', 'Stopped at the end of the song. Good night!');
      return;
    }
    if (roomHooks.inRoom()) return roomHooks.onEnded();
    advance(true);
  },
  onError: (message, fatal) => {
    logDiag('error', `player: ${message}`);
    setPlayer({ error: message, playing: false, buffering: false });
    toast('Playback problem', message, 'error');
    // Move on to the next song, but never go round and round a list that can't play.
    const failed = Q.current(getState().queue)?.id;
    if (fatal && !roomHooks.inRoom() && getState().queue.tracks.length > 1 && ++failures <= 5)
      setTimeout(() => !roomHooks.inRoom() && Q.current(getState().queue)?.id === failed && advance(), 1500);
  },
});
// The player starts at the volume that was saved last time.
engine.setVolume(getState().player.volume);

function startTick() {
  if (tickTimer) return;
  lastTickAt = performance.now();
  // Hidden windows update less often to keep background CPU minimal.
  const interval = document.hidden ? 2000 : 500;
  tickTimer = setInterval(() => {
    const now = performance.now();
    if (getState().player.playing) listenedThisTrack += (now - lastTickAt) / 1000;
    lastTickAt = now;
    const position = engine.position();
    const duration = engine.duration() || getState().player.duration;
    setPlayer({ position, duration });
    if ('mediaSession' in navigator && duration > 0 && navigator.mediaSession.setPositionState) {
      try {
        navigator.mediaSession.setPositionState({ duration, position: Math.min(position, duration), playbackRate: 1 });
      } catch {
        /* ignore */
      }
    }
  }, interval);
}
function stopTick() {
  if (tickTimer) clearInterval(tickTimer);
  tickTimer = null;
}
document.addEventListener('visibilitychange', () => {
  if (tickTimer) {
    stopTick();
    startTick();
  }
  // Background playback: PCs and local files keep playing. On some phones YouTube's
  // own player pauses while the app is hidden (YouTube's rule - not bypassed here);
  // when the person comes back, Tecat continues the song automatically.
  if (!document.hidden && engine.pausedInBackground) {
    engine.pausedInBackground = false;
    if (getState().settings.resumeOnReturn) {
      engine.play();
      toast('Continuing where you left off', 'YouTube paused the song while Tecat was in the background.');
    } else toast('Paused in the background', 'YouTube paused the song while Tecat was hidden. Tap play to continue.');
  }
});

// ---------------- history ----------------
function commitHistory() {
  if (historyTrack && listenedThisTrack >= 5) {
    const entry: HistoryEntry = { track: historyTrack, at: historyStartedAt, listenedSec: Math.round(listenedThisTrack) };
    setState((s) => ({ history: [...s.history, entry].slice(-2000) }));
  }
  historyTrack = null;
  listenedThisTrack = 0;
}
window.addEventListener('beforeunload', commitHistory);

// ---------------- core actions ----------------
export async function loadCurrent(autoplay: boolean, startSec = 0) {
  const t = Q.current(getState().queue);
  commitHistory();
  if (!t) {
    engine.stop();
    setPlayer({ playing: false, position: 0, duration: 0, engine: null });
    syncMediaSession();
    updatePresence();
    return;
  }
  historyTrack = t;
  historyStartedAt = Date.now();
  setPlayer({ position: startSec, duration: t.durationSec ?? 0, engine: t.source, error: null, buffering: autoplay });
  syncMediaSession();
  notifyTrack(t);
  try {
    await engine.load(t, autoplay, startSec);
  } catch (e) {
    setPlayer({ error: String((e as Error).message ?? e) });
  }
  updatePresence();
}

/** Load a specific track for a listening room (outside the personal queue). */
export async function loadRoomTrack(t: Track | null, autoplay: boolean, startSec: number) {
  commitHistory();
  if (!t) {
    engine.stop();
    setPlayer({ playing: false, position: 0, duration: 0, engine: null });
    updatePresence();
    return;
  }
  historyTrack = t;
  historyStartedAt = Date.now();
  setPlayer({ position: startSec, duration: t.durationSec ?? 0, engine: t.source, error: null });
  notifyTrack(t);
  await engine.load(t, autoplay, startSec).catch(() => undefined);
  syncMediaSession(t);
  updatePresence();
}

export function playTracks(tracks: Track[], start = 0) {
  if (roomHooks.inRoom()) {
    toast('You are in a listening room', 'Add songs to the room queue instead, or leave the room to play on your own.');
    return;
  }
  failures = 0;
  setState((s) => ({ queue: Q.playList(s.queue, tracks, start) }));
  loadCurrent(true);
}

export function togglePlay() {
  if (roomHooks.inRoom()) return roomHooks.togglePlay();
  const { player, queue } = getState();
  if (!Q.current(queue)) return;
  if (!player.engine) return loadCurrent(true, player.position);
  player.playing ? engine.pause() : engine.play();
}

export function advance(auto = false) {
  if (roomHooks.inRoom()) return roomHooks.skip();
  const { queue, ended } = Q.next(getState().queue, auto);
  if (ended) {
    commitHistory();
    engine.pause();
    setPlayer({ playing: false });
    if (getState().settings.autoplay) keepPlaying();
    return;
  }
  setState({ queue });
  if (auto && queue.repeat === 'one') {
    engine.seek(0);
    engine.play();
    return;
  }
  loadCurrent(true);
}

/** Songs like this one from YouTube Music's own radio. */
async function similarTo(t: Track | null): Promise<Track[]> {
  return t?.source === 'youtube' && t.videoId ? (await radio(t.videoId)).tracks : [];
}

/** The queue ran out: carry on with songs like the last one. */
async function keepPlaying() {
  const last = Q.current(getState().queue);
  const more = await similarTo(last).catch(() => []);
  const { queue } = getState();
  // Something else may have started, or been queued, in the meantime.
  if (!last || Q.current(queue)?.id !== last.id || queue.index !== queue.tracks.length - 1 || getState().player.playing || roomHooks.inRoom()) return;
  const have = new Set(queue.tracks.map((t) => t.id));
  const fresh = more.filter((t) => !have.has(t.id));
  if (!fresh.length) return;
  setState({ queue: Q.enqueue(queue, fresh) });
  advance(true);
}

/** Play a song and fill the queue with songs like it. */
export async function startRadio(t: Track) {
  const inRoom = roomHooks.inRoom();
  if (!inRoom && Q.current(getState().queue)?.id === t.id && getState().player.playing) setState((s) => ({ queue: Q.playList(s.queue, [t], 0) }));
  else playTracks([t]);
  if (inRoom) return;
  const more = await similarTo(t).catch((e) => (toast('Radio didn’t start', (e as Error).message, 'error'), []));
  const { queue } = getState();
  if (Q.current(queue)?.id !== t.id || queue.tracks.length !== 1) return; // the person moved on
  const fresh = more.filter((x) => x.id !== t.id);
  if (!fresh.length) return;
  setState({ queue: Q.enqueue(queue, fresh) });
  toast('Radio started', `${fresh.length} songs like ${t.title}`, 'success', t.artwork);
}

export function previous() {
  if (roomHooks.inRoom()) return;
  if (engine.position() > 4) return seek(0);
  setState((s) => ({ queue: Q.prev(s.queue) }));
  loadCurrent(true);
}

export function seek(sec: number) {
  if (roomHooks.inRoom()) return roomHooks.seek(sec);
  engine.seek(sec);
  setPlayer({ position: sec });
}

export function setVolume(v: number) {
  engine.setVolume(v);
  setPlayer({ volume: Math.round(v), muted: v === 0 ? true : false });
  engine.setMuted(v === 0);
}

export function toggleMute() {
  const m = !getState().player.muted;
  engine.setMuted(m);
  setPlayer({ muted: m });
}

export function toggleShuffle() {
  setState((s) => ({ queue: Q.setShuffle(s.queue, !s.queue.shuffle) }));
}
export function cycleRepeat() {
  setState((s) => ({ queue: { ...s.queue, repeat: Q.cycleRepeat(s.queue.repeat) } }));
}

export function addToQueue(tracks: Track[]) {
  if (roomHooks.inRoom()) {
    tracks.forEach((t) => roomHooks.addTrack(t));
    return;
  }
  const wasEmpty = !Q.current(getState().queue);
  setState((s) => ({ queue: Q.enqueue(s.queue, tracks) }));
  toast(tracks.length === 1 ? 'Added to queue' : `${tracks.length} tracks added to queue`, tracks.length === 1 ? tracks[0].title : undefined, 'success', tracks[0]?.artwork);
  if (wasEmpty) loadCurrent(false);
}

export function playNextTrack(t: Track) {
  if (roomHooks.inRoom()) return roomHooks.addTrack(t);
  setState((s) => ({ queue: Q.playNext(s.queue, t) }));
  toast('Playing next', t.title, 'success', t.artwork);
}

export function jumpTo(i: number) {
  setState((s) => ({ queue: Q.jump(s.queue, i) }));
  loadCurrent(true);
}

export function removeFromQueue(i: number) {
  const wasCurrent = i === getState().queue.index;
  setState((s) => ({ queue: Q.removeAt(s.queue, i) }));
  if (wasCurrent) loadCurrent(getState().player.playing);
}

export function moveInQueue(from: number, to: number) {
  setState((s) => ({ queue: Q.move(s.queue, from, to) }));
}

export function clearQueue() {
  setState((s) => ({ queue: { ...Q.emptyQueue(), shuffle: s.queue.shuffle, repeat: s.queue.repeat } }));
  loadCurrent(false);
}

export function isFavorite(id: string) {
  return getState().favorites.some((f) => f.id === id);
}

export function toggleFavorite(t: Track) {
  const fav = isFavorite(t.id);
  setState((s) => ({ favorites: fav ? s.favorites.filter((f) => f.id !== t.id) : [t, ...s.favorites] }));
  toast(fav ? 'Removed from favorites' : 'Added to favorites', t.title, 'success', t.artwork);
}

export function nowPlaying(): Track | null {
  return roomHooks.inRoom() ? roomHooks.current() : Q.current(getState().queue);
}

// ---------------- media session (OS media keys & controls) ----------------
function syncMediaSession(override?: Track) {
  if (!('mediaSession' in navigator)) return;
  const t = override ?? nowPlaying();
  const ms = navigator.mediaSession;
  ms.metadata = t ? new MediaMetadata({ title: t.title, artist: t.artist, album: 'Tecat', artwork: t.artwork ? [{ src: t.artwork, sizes: '480x360', type: 'image/jpeg' }] : [] }) : null;
  ms.playbackState = getState().player.playing ? 'playing' : t ? 'paused' : 'none';
}

export function installMediaSession() {
  if (!('mediaSession' in navigator)) return;
  const ms = navigator.mediaSession;
  const set = (a: MediaSessionAction, h: MediaSessionActionHandler) => {
    try {
      ms.setActionHandler(a, h);
    } catch {
      /* unsupported action */
    }
  };
  set('play', () => !getState().player.playing && togglePlay());
  set('pause', () => getState().player.playing && togglePlay());
  set('nexttrack', () => advance());
  set('previoustrack', () => previous());
  set('seekto', (d) => d.seekTime !== undefined && seek(d.seekTime));
}

// ---------------- notifications ----------------
let lastNotified = '';
function notifyTrack(t: Track) {
  if (lastNotified === t.id) return;
  lastNotified = t.id;
  const s = getState().settings;
  if (s.systemNotifications && document.hidden && 'Notification' in window && Notification.permission === 'granted') {
    try {
      new Notification(t.title, { body: t.artist, icon: t.artwork, silent: true, tag: 'now-playing' });
    } catch {
      /* ignore */
    }
  }
}

// Restore the last queue (cued, not autoplaying) once the UI is ready.
export function restoreSession() {
  if (Q.current(getState().queue)) loadCurrent(false);
}

// ---------------- sleep timer ----------------
let sleepTimer: ReturnType<typeof setTimeout> | null = null;
/** minutes > 0: pause after that many minutes; -1: at the end of the current song; 0: off. */
export function setSleepTimer(minutes: number) {
  if (sleepTimer) clearTimeout(sleepTimer);
  sleepTimer = null;
  if (minutes === 0) {
    setState({ sleepAt: null });
    toast('Sleep timer off');
    return;
  }
  if (minutes < 0) {
    setState({ sleepAt: -1 });
    toast('Sleep timer set', 'Music stops at the end of this song.', 'success');
    return;
  }
  setState({ sleepAt: Date.now() + minutes * 60_000 });
  sleepTimer = setTimeout(() => {
    setState({ sleepAt: null });
    if (getState().player.playing) engine.pause();
    toast('Sleep timer', 'Music paused. Good night!');
  }, minutes * 60_000);
  toast('Sleep timer set', `Music stops in ${minutes} minutes.`, 'success');
}
