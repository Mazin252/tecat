// Listening-room model: a deterministic reducer over validated events.
// Every peer applies the same events, so the room converges without a server
// owning the state. Only *control messages* travel — never audio. Each listener
// plays the track in their own authorised YouTube player.
import type { Track } from '../music/types';
import { cleanText, isAllowedReaction, isVideoId, safeImageUrl } from '../core/validate';

export interface Member {
  id: string;
  name: string;
  avatar?: string;
  joinedAt: number;
  lastSeen: number;
  isDj?: boolean;
}

export interface RoomItem {
  uid: string;
  track: Track;
  addedBy: string;
  addedAt: number;
  votes: Record<string, 1 | -1>;
}

export interface Playback {
  playing: boolean;
  positionSec: number;
  /** Local clock time when positionSec was true. */
  updatedAt: number;
}

export interface ChatMessage {
  id: string;
  from: string;
  name: string;
  text: string;
  at: number;
  kind: 'chat' | 'system';
}

export interface RoomState {
  code: string;
  name: string;
  description: string;
  hostId: string;
  guildId?: string;
  guildName?: string;
  openControls: boolean;
  members: Record<string, Member>;
  queue: RoomItem[];
  nowPlaying: RoomItem | null;
  playback: Playback;
  /** Reaction counts per room item uid. */
  reactions: Record<string, Record<string, number>>;
  feed: ChatMessage[];
  version: number;
}

export type RoomEvent =
  | { type: 'join'; member: Member }
  | { type: 'leave'; memberId: string }
  | { type: 'heartbeat'; memberId: string }
  | { type: 'snapshot'; state: RoomState }
  | { type: 'add'; item: RoomItem }
  | { type: 'remove'; uid: string; by: string }
  | { type: 'vote'; uid: string; memberId: string; value: 1 | -1 | 0 }
  | { type: 'react'; uid: string; emoji: string; from: string }
  | { type: 'chat'; id: string; from: string; text: string }
  | { type: 'control'; action: 'play' | 'pause' | 'seek'; positionSec: number; by: string }
  | { type: 'advance'; fromUid: string | null; by: string }
  | { type: 'settings'; by: string; openControls?: boolean; name?: string; description?: string }
  | { type: 'dj'; by: string; memberId: string; isDj: boolean }
  | { type: 'request-state'; memberId: string };

export const MAX_FEED = 120;
export const MAX_QUEUE = 200;
export const MEMBER_TIMEOUT_MS = 45_000;

export function createRoom(code: string, host: Member, name: string, now: number, guild?: { id: string; name: string }): RoomState {
  return {
    code,
    name: cleanText(name, 60) || 'Listening room',
    description: guild ? `Server session for ${cleanText(guild.name, 60)}` : 'Listen together, vote on what plays next.',
    hostId: host.id,
    guildId: guild?.id,
    guildName: guild ? cleanText(guild.name, 60) : undefined,
    openControls: false,
    members: { [host.id]: { ...host, isDj: true, joinedAt: now, lastSeen: now } },
    queue: [],
    nowPlaying: null,
    playback: { playing: false, positionSec: 0, updatedAt: now },
    reactions: {},
    feed: [sys(`${host.name} opened the room`, now)],
    version: 1,
  };
}

let seq = 0;
function sys(text: string, at: number): ChatMessage {
  return { id: `sys-${at}-${seq++}`, from: 'system', name: 'Tecat', text, at, kind: 'system' };
}

export function score(item: RoomItem): number {
  return Object.values(item.votes).reduce<number>((a, v) => a + v, 0);
}

export function voteCounts(item: RoomItem | null): { up: number; down: number } {
  if (!item) return { up: 0, down: 0 };
  const v = Object.values(item.votes);
  return { up: v.filter((x) => x === 1).length, down: v.filter((x) => x === -1).length };
}

/** Upcoming order: highest score first, then first added. */
export function sortedQueue(queue: RoomItem[]): RoomItem[] {
  return queue.slice().sort((a, b) => score(b) - score(a) || a.addedAt - b.addedAt);
}

/** A track is skipped by vote when thumbs-down reach half the room (min 1). */
export function voteSkipReached(s: RoomState): boolean {
  if (!s.nowPlaying) return false;
  const need = Math.max(1, Math.ceil(Object.keys(s.members).length / 2));
  return voteCounts(s.nowPlaying).down >= need;
}

export function canControl(s: RoomState, memberId: string): boolean {
  return s.openControls || s.hostId === memberId || !!s.members[memberId]?.isDj;
}

export function expectedPosition(p: Playback, now: number): number {
  return p.playing ? p.positionSec + Math.max(0, now - p.updatedAt) / 1000 : p.positionSec;
}

/** Pick a new host deterministically: the earliest-joined remaining member. */
function electHost(members: Record<string, Member>): string | null {
  const list = Object.values(members).sort((a, b) => a.joinedAt - b.joinedAt || a.id.localeCompare(b.id));
  return list[0]?.id ?? null;
}

function pushFeed(s: RoomState, m: ChatMessage): ChatMessage[] {
  if (s.feed.some((x) => x.id === m.id)) return s.feed;
  const feed = [...s.feed, m];
  return feed.length > MAX_FEED ? feed.slice(feed.length - MAX_FEED) : feed;
}

export function reduce(s: RoomState, e: RoomEvent, now: number): RoomState {
  const name = (id: string) => s.members[id]?.name ?? 'Someone';
  switch (e.type) {
    case 'join': {
      const existing = s.members[e.member.id];
      const member = { ...e.member, joinedAt: existing?.joinedAt ?? e.member.joinedAt, lastSeen: now, isDj: existing?.isDj ?? false };
      const feed = existing ? s.feed : pushFeed(s, sys(`${member.name} joined the room`, now));
      return { ...s, members: { ...s.members, [member.id]: member }, feed, version: s.version + 1 };
    }
    case 'leave': {
      if (!s.members[e.memberId]) return s;
      const members = { ...s.members };
      delete members[e.memberId];
      const hostId = s.hostId === e.memberId ? electHost(members) ?? s.hostId : s.hostId;
      let feed = pushFeed(s, sys(`${name(e.memberId)} left the room`, now));
      if (hostId !== s.hostId && members[hostId]) {
        members[hostId] = { ...members[hostId], isDj: true };
        feed = [...feed, sys(`${members[hostId].name} is now the host`, now)];
      }
      return { ...s, members, hostId, feed, version: s.version + 1 };
    }
    case 'heartbeat': {
      const m = s.members[e.memberId];
      if (!m) return s;
      return { ...s, members: { ...s.members, [e.memberId]: { ...m, lastSeen: now } } };
    }
    case 'snapshot':
      return e.state.code === s.code && e.state.version >= s.version ? e.state : s;
    case 'add': {
      if (s.queue.length >= MAX_QUEUE || s.queue.some((q) => q.uid === e.item.uid)) return s;
      const feed = pushFeed(s, sys(`${name(e.item.addedBy)} added ${e.item.track.title}`, now));
      const queue = [...s.queue, e.item];
      // Start immediately if nothing is playing.
      if (!s.nowPlaying) {
        return { ...s, queue: [], nowPlaying: e.item, playback: { playing: true, positionSec: 0, updatedAt: now }, feed, version: s.version + 1 };
      }
      return { ...s, queue, feed, version: s.version + 1 };
    }
    case 'remove': {
      const item = s.queue.find((q) => q.uid === e.uid);
      if (!item || (item.addedBy !== e.by && !canControl(s, e.by))) return s;
      return { ...s, queue: s.queue.filter((q) => q.uid !== e.uid), version: s.version + 1 };
    }
    case 'vote': {
      const apply = (item: RoomItem): RoomItem => {
        const votes = { ...item.votes };
        if (e.value === 0) delete votes[e.memberId];
        else votes[e.memberId] = e.value;
        return { ...item, votes };
      };
      if (s.nowPlaying?.uid === e.uid) return { ...s, nowPlaying: apply(s.nowPlaying), version: s.version + 1 };
      if (!s.queue.some((q) => q.uid === e.uid)) return s;
      return { ...s, queue: s.queue.map((q) => (q.uid === e.uid ? apply(q) : q)), version: s.version + 1 };
    }
    case 'react': {
      const counts = { ...(s.reactions[e.uid] ?? {}) };
      counts[e.emoji] = (counts[e.emoji] ?? 0) + 1;
      return { ...s, reactions: { ...s.reactions, [e.uid]: counts }, version: s.version + 1 };
    }
    case 'chat': {
      if (!s.members[e.from]) return s;
      return { ...s, feed: pushFeed(s, { id: e.id, from: e.from, name: name(e.from), text: e.text, at: now, kind: 'chat' }), version: s.version + 1 };
    }
    case 'control': {
      if (!canControl(s, e.by) || !s.nowPlaying) return s;
      const playing = e.action === 'play' ? true : e.action === 'pause' ? false : s.playback.playing;
      return { ...s, playback: { playing, positionSec: Math.max(0, e.positionSec), updatedAt: now }, version: s.version + 1 };
    }
    case 'advance': {
      // Idempotent: ignore if someone already advanced past `fromUid`.
      if ((s.nowPlaying?.uid ?? null) !== e.fromUid) return s;
      if (s.nowPlaying && !canControl(s, e.by) && e.by !== s.nowPlaying.addedBy && !voteSkipReached(s)) return s;
      const [nextItem, ...rest] = sortedQueue(s.queue);
      const feed = nextItem ? pushFeed(s, sys(`Now playing ${nextItem.track.title}`, now)) : s.feed;
      return {
        ...s,
        nowPlaying: nextItem ?? null,
        queue: rest,
        playback: { playing: !!nextItem, positionSec: 0, updatedAt: now },
        feed,
        version: s.version + 1,
      };
    }
    case 'settings': {
      if (s.hostId !== e.by) return s;
      return {
        ...s,
        openControls: e.openControls ?? s.openControls,
        name: e.name !== undefined ? cleanText(e.name, 60) || s.name : s.name,
        description: e.description !== undefined ? cleanText(e.description, 160) : s.description,
        version: s.version + 1,
      };
    }
    case 'dj': {
      if (s.hostId !== e.by || !s.members[e.memberId]) return s;
      const m = { ...s.members[e.memberId], isDj: e.isDj };
      return { ...s, members: { ...s.members, [m.id]: m }, feed: pushFeed(s, sys(`${m.name} ${e.isDj ? 'became a DJ' : 'stepped down'}`, now)), version: s.version + 1 };
    }
    case 'request-state':
      return s;
  }
}

/** Remove members that stopped sending heartbeats. */
export function pruneMembers(s: RoomState, now: number, selfId: string): RoomState {
  let out = s;
  for (const m of Object.values(s.members)) {
    if (m.id !== selfId && now - m.lastSeen > MEMBER_TIMEOUT_MS) out = reduce(out, { type: 'leave', memberId: m.id }, now);
  }
  return out;
}

// ---------- validation of untrusted events from peers ----------

const str = (v: unknown, max = 64) => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function parseTrack(v: any): Track | null {
  if (!v || typeof v !== 'object' || v.source !== 'youtube' || !isVideoId(v.videoId)) return null;
  return {
    id: `yt:${v.videoId}`,
    source: 'youtube',
    videoId: v.videoId,
    title: cleanText(v.title, 200) || 'Untitled',
    artist: cleanText(v.artist, 120) || 'Unknown artist',
    artwork: safeImageUrl(v.artwork),
    durationSec: num(v.durationSec) ?? undefined,
    channelId: str(v.channelId, 40) ?? undefined,
  };
}

function parseMember(v: any, now: number): Member | null {
  const id = str(v?.id);
  if (!id) return null;
  return { id, name: cleanText(v.name, 40) || 'Listener', avatar: safeImageUrl(v.avatar), joinedAt: num(v.joinedAt) ?? now, lastSeen: now };
}

function parseItem(v: any, now: number): RoomItem | null {
  const uid = str(v?.uid);
  const addedBy = str(v?.addedBy);
  const track = parseTrack(v?.track);
  if (!uid || !addedBy || !track) return null;
  const votes: Record<string, 1 | -1> = {};
  if (v.votes && typeof v.votes === 'object') for (const [k, x] of Object.entries(v.votes)) if ((x === 1 || x === -1) && k.length <= 64) votes[k] = x;
  return { uid, addedBy, track, addedAt: num(v.addedAt) ?? now, votes };
}

function parseState(v: any, now: number): RoomState | null {
  if (!v || typeof v !== 'object' || !str(v.code, 6) || !str(v.hostId)) return null;
  const members: Record<string, Member> = {};
  for (const m of Object.values(v.members ?? {})) {
    const pm = parseMember(m, now);
    if (pm) members[pm.id] = { ...pm, isDj: !!(m as any).isDj };
  }
  const queue = Array.isArray(v.queue) ? v.queue.slice(0, MAX_QUEUE).map((x: any) => parseItem(x, now)).filter(Boolean) as RoomItem[] : [];
  const reactions: Record<string, Record<string, number>> = {};
  for (const [uid, counts] of Object.entries(v.reactions ?? {})) {
    const c: Record<string, number> = {};
    for (const [em, n] of Object.entries(counts as object)) if (isAllowedReaction(em) && typeof n === 'number') c[em] = Math.max(0, Math.floor(n));
    reactions[uid.slice(0, 64)] = c;
  }
  const feed: ChatMessage[] = Array.isArray(v.feed)
    ? v.feed.slice(-MAX_FEED).map((m: any) => ({ id: String(m?.id ?? '').slice(0, 64), from: String(m?.from ?? '').slice(0, 64), name: cleanText(m?.name, 40), text: cleanText(m?.text, 500), at: num(m?.at) ?? now, kind: m?.kind === 'system' ? 'system' : 'chat' }))
    : [];
  const pb = v.playback ?? {};
  return {
    code: v.code,
    name: cleanText(v.name, 60) || 'Listening room',
    description: cleanText(v.description, 160),
    hostId: v.hostId,
    guildId: str(v.guildId, 25) ?? undefined,
    guildName: v.guildName ? cleanText(v.guildName, 60) : undefined,
    openControls: !!v.openControls,
    members,
    queue,
    nowPlaying: v.nowPlaying ? parseItem(v.nowPlaying, now) : null,
    playback: { playing: !!pb.playing, positionSec: Math.max(0, num(pb.positionSec) ?? 0), updatedAt: now },
    reactions,
    feed,
    version: Math.max(0, Math.floor(num(v.version) ?? 0)),
  };
}

/**
 * Validate an incoming peer message. `sentAgoMs` lets snapshot playback
 * positions be re-based to the local clock (sender clocks are not trusted).
 */
export function parseEvent(raw: unknown, now: number): RoomEvent | null {
  let v: any = raw;
  if (typeof raw === 'string') {
    if (raw.length > 256_000) return null;
    try {
      v = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!v || typeof v !== 'object') return null;
  switch (v.type) {
    case 'join': {
      const m = parseMember(v.member, now);
      return m ? { type: 'join', member: m } : null;
    }
    case 'leave':
    case 'heartbeat':
    case 'request-state': {
      const id = str(v.memberId);
      return id ? { type: v.type, memberId: id } : null;
    }
    case 'snapshot': {
      const st = parseState(v.state, now);
      if (!st) return null;
      // Re-base position: the sender says `positionSec` was true `elapsedMs` ago.
      const elapsed = Math.min(10_000, Math.max(0, num(v.elapsedMs) ?? 0));
      if (st.playback.playing) st.playback.positionSec += elapsed / 1000;
      return { type: 'snapshot', state: st };
    }
    case 'add': {
      const item = parseItem(v.item, now);
      return item ? { type: 'add', item: { ...item, votes: {} } } : null;
    }
    case 'remove': {
      const uid = str(v.uid);
      const by = str(v.by);
      return uid && by ? { type: 'remove', uid, by } : null;
    }
    case 'vote': {
      const uid = str(v.uid);
      const id = str(v.memberId);
      if (!uid || !id || ![1, -1, 0].includes(v.value)) return null;
      return { type: 'vote', uid, memberId: id, value: v.value };
    }
    case 'react': {
      const uid = str(v.uid);
      const from = str(v.from);
      return uid && from && isAllowedReaction(v.emoji) ? { type: 'react', uid, emoji: v.emoji, from } : null;
    }
    case 'chat': {
      const id = str(v.id);
      const from = str(v.from);
      const text = cleanText(v.text, 500);
      return id && from && text ? { type: 'chat', id, from, text } : null;
    }
    case 'control': {
      const by = str(v.by);
      const pos = num(v.positionSec);
      if (!by || pos === null || !['play', 'pause', 'seek'].includes(v.action)) return null;
      const elapsed = Math.min(10_000, Math.max(0, num(v.elapsedMs) ?? 0));
      return { type: 'control', action: v.action, positionSec: pos + (v.action === 'pause' ? 0 : elapsed / 1000), by };
    }
    case 'advance': {
      const by = str(v.by);
      const fromUid = v.fromUid === null ? null : str(v.fromUid);
      if (!by || fromUid === undefined || (v.fromUid !== null && !fromUid)) return null;
      return { type: 'advance', fromUid, by };
    }
    case 'settings': {
      const by = str(v.by);
      if (!by) return null;
      return {
        type: 'settings',
        by,
        openControls: typeof v.openControls === 'boolean' ? v.openControls : undefined,
        name: typeof v.name === 'string' ? v.name : undefined,
        description: typeof v.description === 'string' ? v.description : undefined,
      };
    }
    case 'dj': {
      const by = str(v.by);
      const id = str(v.memberId);
      return by && id ? { type: 'dj', by, memberId: id, isDj: !!v.isDj } : null;
    }
    default:
      return null;
  }
}

export function makeRoomCode(rand: () => number = Math.random): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) out += alphabet[Math.floor(rand() * alphabet.length)];
  return out;
}
