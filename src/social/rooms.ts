// Listening-room client. Transports:
//  • local  — BroadcastChannel: rooms between windows/tabs on this device (no server).
//  • relay  — WebSocket to a Tecat relay (server/relay.mjs) for rooms across devices.
// Only small JSON control messages are exchanged; each listener streams the
// track from YouTube in their own player.
import { getState, setState, toast, displayName, logDiag } from '../core/store';
import type { Track } from '../music/types';
import { isRelayUrl } from '../core/validate';
import {
  createRoom, expectedPosition, makeRoomCode, parseEvent, pruneMembers, reduce, canControl,
  type Member, type RoomEvent, type RoomState,
} from './roomModel';
import { roomHooks } from './roomBridge';
import { isServerMode, serverMe } from '../core/server';
import { loadRoomTrack } from '../music/controller';
import { engine } from '../music/engine';
import { updatePresence } from './presence';

interface Transport {
  send(msg: object): void;
  close(): void;
}

/** How many chat views are on screen right now. */
export const chatView = { open: 0 };

let transport: Transport | null = null;
let heartbeat: ReturnType<typeof setInterval> | null = null;
let waitTimer: ReturnType<typeof setTimeout> | null = null;
let loadedUid: string | null = null;
let reconnectAttempts = 0;

// One member id per window, so two windows on the same device are two listeners.
const windowId = crypto.randomUUID().slice(0, 8);
export const selfId = () => `${getState().profileId.slice(0, 8)}-${windowId}`;

function me(): Member {
  const s = getState();
  const u = s.discord.user;
  const avatar = u?.avatar ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=128` : undefined;
  return { id: selfId(), name: displayName(), avatar, joinedAt: Date.now(), lastSeen: Date.now() };
}

function openLocal(code: string, onMessage: (raw: unknown) => void): Transport {
  const ch = new BroadcastChannel(`tecat-room-${code}`);
  ch.onmessage = (e) => onMessage(e.data);
  return { send: (m) => ch.postMessage(JSON.stringify(m)), close: () => ch.close() };
}

function openRelay(url: string, code: string, onMessage: (raw: unknown) => void, onOpen: () => void, onDrop: () => void): Transport {
  const u = new URL(url);
  u.searchParams.set('room', code);
  const ws = new WebSocket(u.toString());
  const outbox: string[] = [];
  ws.onopen = () => {
    reconnectAttempts = 0;
    outbox.splice(0).forEach((m) => ws.send(m));
    onOpen();
  };
  ws.onmessage = (e) => typeof e.data === 'string' && onMessage(e.data);
  ws.onclose = () => onDrop();
  ws.onerror = () => logDiag('warn', 'room relay socket error');
  return {
    send: (m) => {
      const s = JSON.stringify(m);
      if (ws.readyState === WebSocket.OPEN) ws.send(s);
      else if (outbox.length < 50) outbox.push(s);
    },
    close: () => {
      ws.onclose = null;
      ws.close();
    },
  };
}

// ---------------- state application ----------------
function apply(e: RoomEvent, broadcast: boolean) {
  const s = getState();
  if (!s.room) return;
  const next = reduce(s.room, e, Date.now());
  if (broadcast) send(e);
  if (next !== s.room) {
    setState({ room: next });
    followPlayback(next);
  }
}

function send(e: RoomEvent | object) {
  const withTiming = { ...e, elapsedMs: 0 };
  transport?.send(withTiming);
}

function onRaw(raw: unknown) {
  const now = Date.now();
  const e = parseEvent(raw, now);
  if (!e) return;
  const s = getState();
  if (!s.room) return;
  if (e.type === 'request-state') {
    if (s.room.hostId === selfId()) sendSnapshot();
    return;
  }
  if (e.type === 'snapshot') {
    if (waitTimer) {
      clearTimeout(waitTimer);
      waitTimer = null;
    }
    const merged = { ...e.state, members: { ...e.state.members, [selfId()]: { ...(e.state.members[selfId()] ?? me()), lastSeen: now } } };
    const was = s.roomStatus;
    setState({ room: merged, roomStatus: 'connected' });
    if (!e.state.members[selfId()]) apply({ type: 'join', member: me() }, true);
    if (was === 'waiting') toast(`Joined ${merged.name}`, `${Object.keys(merged.members).length} listening`, 'success');
    loadedUid = null;
    followPlayback(getState().room!);
    return;
  }
  // New member joined: host answers with the full state so they can catch up.
  if (e.type === 'join' && !s.room.members[e.member.id] && s.room.hostId === selfId()) setTimeout(sendSnapshot, 50);
  apply(e, false);
  if (e.type === 'chat' && !chatView.open && s.room.members[e.from]) toast(s.room.members[e.from].name, e.text.slice(0, 140));
}

function sendSnapshot() {
  const r = getState().room;
  if (!r) return;
  const position = expectedPosition(r.playback, Date.now());
  transport?.send({ type: 'snapshot', state: { ...r, playback: { ...r.playback, positionSec: position } }, elapsedMs: 0 });
}

/** Make the local player follow the room's track and position. */
function followPlayback(r: RoomState) {
  const item = r.nowPlaying;
  const target = expectedPosition(r.playback, Date.now());
  if ((item?.uid ?? null) !== loadedUid) {
    loadedUid = item?.uid ?? null;
    loadRoomTrack(item?.track ?? null, r.playback.playing, Math.max(0, target));
    return;
  }
  if (!item) return;
  const pos = engine.position();
  if (Math.abs(pos - target) > 2.5) engine.seek(target);
  const playing = getState().player.playing;
  if (r.playback.playing && !playing) engine.play();
  if (!r.playback.playing && playing) engine.pause();
  updatePresence();
}

// ---------------- public API ----------------
function start(code: string, initial: RoomState | null) {
  leaveRoom(true);
  const s = getState();
  // Own relay if set; otherwise the Tecat cloud relay when hosted; otherwise this device only.
  const relay = s.settings.relayUrl && isRelayUrl(s.settings.relayUrl) ? s.settings.relayUrl : isServerMode() ? (serverMe()?.rooms ?? `${location.origin.replace(/^http/, 'ws')}/api/rooms/ws`) : '';
  setState({ room: initial ?? { ...createRoom(code, me(), 'Joining…', Date.now()), hostId: '' }, roomStatus: initial ? 'connected' : 'waiting', roomTransport: relay ? 'relay' : 'local', roomError: null, chatSeenAt: Date.now() });
  loadedUid = null;
  const connect = () => {
    transport = relay
      ? openRelay(relay, code, onRaw, () => {
          setState({ roomStatus: getState().room?.hostId ? 'connected' : 'waiting' });
          send({ type: 'join', member: me() });
          if (!initial) send({ type: 'request-state', memberId: selfId() });
        }, () => {
          if (!getState().room) return;
          setState({ roomStatus: 'connecting', roomError: 'Connection to the room relay dropped — reconnecting…' });
          const delay = Math.min(30_000, 1000 * 2 ** reconnectAttempts++);
          setTimeout(() => getState().room?.code === code && connect(), delay);
        })
      : openLocal(code, onRaw);
    if (!relay) {
      send({ type: 'join', member: me() });
      if (!initial) send({ type: 'request-state', memberId: selfId() });
    }
  };
  connect();
  if (!initial) {
    // Nobody answered: the room doesn't exist yet here, so open it with this code.
    waitTimer = setTimeout(() => {
      if (getState().roomStatus !== 'waiting') return;
      setState({ room: createRoom(code, me(), `Room ${code}`, Date.now()), roomStatus: 'connected' });
      toast('No one is in this room yet', 'You opened it — share the invite so friends can join.', 'info');
    }, relay ? 4000 : 1500);
  }
  heartbeat = setInterval(() => {
    const r = getState().room;
    if (!r) return;
    send({ type: 'heartbeat', memberId: selfId() });
    const pruned = pruneMembers(r, Date.now(), selfId());
    if (pruned !== r) setState({ room: pruned });
  }, 15_000);
  installHooks();
}

export function createListeningRoom(name: string, guild?: { id: string; name: string }) {
  const code = makeRoomCode();
  start(code, createRoom(code, me(), name, Date.now(), guild));
  toast('Room created', `Invite code ${code}`, 'success');
  return code;
}

export function joinListeningRoom(code: string) {
  start(code.trim().toUpperCase(), null);
}

export function leaveRoom(silent = false) {
  const r = getState().room;
  if (r && transport) send({ type: 'leave', memberId: selfId() });
  transport?.close();
  transport = null;
  if (heartbeat) clearInterval(heartbeat);
  heartbeat = null;
  if (waitTimer) clearTimeout(waitTimer);
  waitTimer = null;
  loadedUid = null;
  if (r) {
    setState({ room: null, roomStatus: 'idle', roomError: null });
    engine.stop();
    setState((s) => ({ player: { ...s.player, playing: false, buffering: false, error: null, engine: null, position: 0 } }));
    updatePresence();
    if (!silent) toast('Left the room', r.name);
  }
}

export const roomActions = {
  add(track: Track) {
    if (track.source !== 'youtube') {
      toast('Only YouTube tracks can be shared', 'Local files stay on your device — Tecat never redistributes audio.', 'error');
      return;
    }
    apply({ type: 'add', item: { uid: crypto.randomUUID(), track, addedBy: selfId(), addedAt: Date.now(), votes: {} } }, true);
    toast('Added to room queue', track.title, 'success', track.artwork);
  },
  vote(uid: string, value: 1 | -1 | 0) {
    apply({ type: 'vote', uid, memberId: selfId(), value }, true);
  },
  react(uid: string, emoji: string) {
    apply({ type: 'react', uid, emoji, from: selfId() }, true);
    window.dispatchEvent(new CustomEvent('tecat:reaction', { detail: { emoji } }));
  },
  chat(text: string) {
    apply({ type: 'chat', id: crypto.randomUUID(), from: selfId(), text }, true);
  },
  remove(uid: string) {
    apply({ type: 'remove', uid, by: selfId() }, true);
  },
  control(action: 'play' | 'pause' | 'seek', positionSec: number) {
    const r = getState().room;
    if (!r || !canControl(r, selfId())) {
      toast('Only DJs control playback here', 'Ask the host to make you a DJ, or vote the track down to skip it.');
      return;
    }
    apply({ type: 'control', action, positionSec, by: selfId() }, true);
  },
  skip() {
    const r = getState().room;
    if (!r) return;
    apply({ type: 'advance', fromUid: r.nowPlaying?.uid ?? null, by: selfId() }, true);
  },
  settings(p: { openControls?: boolean; name?: string; description?: string }) {
    apply({ type: 'settings', by: selfId(), ...p }, true);
  },
  setDj(memberId: string, isDj: boolean) {
    apply({ type: 'dj', by: selfId(), memberId, isDj }, true);
  },
  /** Re-sync after the browser blocked autoplay. */
  resync() {
    const r = getState().room;
    if (!r) return;
    loadedUid = null;
    followPlayback(r);
  },
};

// Remote reaction bursts for the animation layer.
export function inviteLink(code: string): string {
  const u = new URL('/rooms', window.location.origin);
  u.searchParams.set('join', code);
  return u.toString();
}

function installHooks() {
  roomHooks.inRoom = () => !!getState().room;
  roomHooks.current = () => getState().room?.nowPlaying?.track ?? null;
  roomHooks.onEnded = () => {
    const r = getState().room;
    // Host (or anyone if the host's player lags) advances; the reducer dedupes.
    if (r && (r.hostId === selfId() || canControl(r, selfId()))) roomActions.skip();
  };
  roomHooks.togglePlay = () => {
    const r = getState().room;
    if (!r?.nowPlaying) return;
    const pos = engine.position();
    roomActions.control(r.playback.playing ? 'pause' : 'play', pos);
  };
  roomHooks.skip = () => roomActions.skip();
  roomHooks.seek = (sec) => roomActions.control('seek', sec);
  roomHooks.addTrack = (t) => roomActions.add(t);
}

window.addEventListener('beforeunload', () => leaveRoom(true));
