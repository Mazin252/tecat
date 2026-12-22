import { useSyncExternalStore, useRef } from 'react';
import type { QueueState, Track, Playlist, HistoryEntry, PlaylistSummary, ArtistSummary } from '../music/types';
import { emptyQueue } from '../music/queue';
import type { RoomState } from '../social/roomModel';

export type ThemeMode = 'dark' | 'light' | 'system';

export interface Settings {
  theme: ThemeMode;
  accent: string;
  glass: number; // 0..1 panel opacity strength
  blur: number; // px
  reducedMotion: 'system' | 'on' | 'off';
  lowPerf: boolean;
  dynamicColor: boolean;
  notifications: boolean;
  systemNotifications: boolean;
  presence: boolean;
  shareRoomsToWebhook: boolean;
  discordClientId: string;
  googleClientId: string;
  relayUrl: string;
  displayName: string;
  diagnostics: boolean;
  communityPanel: boolean;
  sidebarCollapsed: boolean;
  lyrics: boolean;
  resumeOnReturn: boolean;
  /** Keep playing similar songs when the queue ends. */
  autoplay: boolean;
  trendingRegion: string;
}

export interface PlayerState {
  playing: boolean;
  buffering: boolean;
  position: number;
  duration: number;
  volume: number; // 0..100
  muted: boolean;
  error: string | null;
  expanded: boolean;
  mini: boolean;
  engine: 'youtube' | 'local' | null;
  ytReady: boolean;
}

export interface DiscordUser {
  id: string;
  username: string;
  global_name?: string | null;
  avatar?: string | null;
}

export interface DiscordGuild {
  id: string;
  name: string;
  icon?: string | null;
  owner?: boolean;
}

export type ConnStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface Toast {
  id: number;
  title: string;
  body?: string;
  kind: 'info' | 'success' | 'error';
  art?: string;
}

export interface DiagEntry {
  at: number;
  level: 'error' | 'warn' | 'info';
  message: string;
}

export interface GoogleUser {
  name: string;
  avatar?: string;
  channelId?: string;
}

export interface GoogleState {
  status: ConnStatus;
  user: GoogleUser | null;
  playlists: PlaylistSummary[];
  liked: Track[];
  artists: ArtistSummary[];
  error: string | null;
  /** Signed in before on this device (offer one-click reconnect). */
  remembered: boolean;
}

export interface AppState {
  ready: boolean;
  settings: Settings;
  queue: QueueState;
  player: PlayerState;
  favorites: Track[];
  playlists: Playlist[];
  history: HistoryEntry[];
  profileId: string;
  secrets: { webhook: boolean };
  discord: { status: ConnStatus; user: DiscordUser | null; guilds: DiscordGuild[]; error: string | null; expiresAt: number | null };
  google: GoogleState;
  panelView: 'auto' | 'nowplaying' | 'activity';
  /** Cloud backend: 'server' when the Tecat API is reachable, otherwise browser-only 'local' mode. */
  cloud: { mode: 'unknown' | 'server' | 'local'; me: import('./server').Me | null; syncedAt: number | null; syncError: string | null };
  sleepAt: number | null;
  exTab: 'lyrics' | 'artist' | 'next';
  presence: { status: 'off' | 'active' | 'unavailable' | 'error'; detail: string };
  room: RoomState | null;
  roomStatus: 'idle' | 'connecting' | 'waiting' | 'connected' | 'error';
  roomTransport: 'local' | 'relay';
  roomError: string | null;
  /** Time of the newest room message that has been on screen. */
  chatSeenAt: number;
  toasts: Toast[];
  artColor: string | null;
  diagnostics: DiagEntry[];
}

const LS = 'tecat:v1:';

export const defaultSettings: Settings = {
  theme: 'dark',
  accent: '#9d5cff',
  glass: 0.55,
  blur: 22,
  reducedMotion: 'system',
  lowPerf: false,
  dynamicColor: true,
  notifications: true,
  systemNotifications: false,
  presence: true,
  shareRoomsToWebhook: false,
  discordClientId: '',
  googleClientId: '',
  relayUrl: '',
  displayName: '',
  diagnostics: false,
  communityPanel: true,
  sidebarCollapsed: false,
  lyrics: true,
  resumeOnReturn: true,
  autoplay: true,
  trendingRegion: '',
};

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(LS + key);
    return raw ? { ...(fallback as object), ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}
function loadArr<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(LS + key);
    const v = raw ? JSON.parse(raw) : [];
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function profileId(): string {
  try {
    let id = localStorage.getItem(LS + 'profileId');
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(LS + 'profileId', id);
    }
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

function initial(): AppState {
  const q = load<QueueState>('queue', emptyQueue());
  return {
    ready: false,
    settings: load('settings', defaultSettings),
    queue: { ...q, index: q.tracks.length ? Math.min(Math.max(q.index, 0), q.tracks.length - 1) : -1 },
    player: { playing: false, buffering: false, position: 0, duration: 0, volume: Number(localStorage.getItem(LS + 'volume') ?? 70), muted: false, error: null, expanded: false, mini: false, engine: null, ytReady: false },
    favorites: loadArr('favorites'),
    playlists: loadArr('playlists'),
    history: loadArr('history'),
    profileId: profileId(),
    secrets: { webhook: false },
    discord: { status: 'disconnected', user: null, guilds: [], error: null, expiresAt: null },
    google: { status: 'disconnected', user: null, playlists: [], liked: [], artists: [], error: null, remembered: localStorage.getItem(LS + 'googleRemembered') === '1' },
    panelView: 'auto',
    cloud: { mode: 'unknown', me: null, syncedAt: null, syncError: null },
    sleepAt: null,
    exTab: 'lyrics',
    presence: { status: 'off', detail: '' },
    room: null,
    roomStatus: 'idle',
    roomTransport: 'local',
    roomError: null,
    chatSeenAt: 0,
    toasts: [],
    artColor: null,
    diagnostics: [],
  };
}

type Listener = () => void;
let state: AppState = initial();
const listeners = new Set<Listener>();

export const getState = () => state;

export function setState(patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)) {
  const p = typeof patch === 'function' ? patch(state) : patch;
  state = { ...state, ...p };
  listeners.forEach((l) => l());
  schedulePersist(p);
}

export function subscribe(l: Listener) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Select a slice; re-renders only when the selected value changes (shallow for arrays/objects). */
export function useApp<T>(selector: (s: AppState) => T): T {
  const last = useRef<{ v: T } | null>(null);
  return useSyncExternalStore(subscribe, () => {
    const v = selector(state);
    if (last.current && shallowEqual(last.current.v, v)) return last.current.v;
    last.current = { v };
    return v;
  });
}

function shallowEqual(a: any, b: any): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => Object.is(a[k], b[k]));
}

// ---------- persistence (debounced, non-secret data only) ----------
const persistKeys: (keyof AppState)[] = ['settings', 'queue', 'favorites', 'playlists', 'history'];
let dirty = new Set<string>();
let timer: ReturnType<typeof setTimeout> | null = null;

function schedulePersist(p: Partial<AppState>) {
  for (const k of persistKeys) if (k in p) dirty.add(k);
  if ('player' in p) dirty.add('volume');
  if (!dirty.size || timer) return;
  timer = setTimeout(flush, 400);
}

export function flush() {
  timer = null;
  const keys = dirty;
  dirty = new Set();
  try {
    for (const k of keys) {
      if (k === 'volume') localStorage.setItem(LS + 'volume', String(state.player.volume));
      else if (k === 'history') localStorage.setItem(LS + k, JSON.stringify(state.history.slice(-2000)));
      else localStorage.setItem(LS + k, JSON.stringify((state as any)[k]));
    }
  } catch {
    /* storage full or disabled — keep running in memory */
  }
}

export function wipeLocalStorage() {
  Object.keys(localStorage)
    .filter((k) => k.startsWith(LS))
    .forEach((k) => localStorage.removeItem(k));
}

export function resetState() {
  state = initial();
  listeners.forEach((l) => l());
}

// ---------- small helpers used everywhere ----------
let toastId = 1;
export function toast(title: string, body?: string, kind: Toast['kind'] = 'info', art?: string) {
  if (!state.settings.notifications && kind === 'info') return;
  const t: Toast = { id: toastId++, title, body, kind, art };
  setState((s) => ({ toasts: [...s.toasts.slice(-3), t] }));
  setTimeout(() => setState((s) => ({ toasts: s.toasts.filter((x) => x.id !== t.id) })), kind === 'error' ? 6500 : 4200);
}

export function logDiag(level: DiagEntry['level'], message: string) {
  if (!state.settings.diagnostics && level !== 'error') return;
  setState((s) => ({ diagnostics: [...s.diagnostics.slice(-199), { at: Date.now(), level, message: message.slice(0, 500) }] }));
}

export function updateSettings(p: Partial<Settings>) {
  setState((s) => ({ settings: { ...s.settings, ...p } }));
}

export function displayName(): string {
  const s = state;
  return s.settings.displayName || s.cloud.me?.user?.name || s.google.user?.name || s.discord.user?.global_name || s.discord.user?.username || 'Listener';
}
