// Keeps the personal library in the cloud database when signed in on the Tecat
// server: favorites, playlists, listening history and appearance settings follow
// the person to every device. Secrets (keys, webhooks) are never synced.
import { getState, setState, subscribe, type Settings, type AppState } from './store';
import { api, isServerMode, serverMe } from './server';
import type { HistoryEntry, Playlist, Track } from '../music/types';

const SYNCED_SETTINGS: (keyof Settings)[] = ['theme', 'accent', 'glass', 'blur', 'reducedMotion', 'lowPerf', 'dynamicColor', 'lyrics', 'resumeOnReturn', 'autoplay', 'trendingRegion', 'displayName', 'communityPanel', 'notifications'];

interface CloudData {
  favorites: Track[];
  playlists: Playlist[];
  history: HistoryEntry[];
  settings: Partial<Settings>;
}

let started = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let last: { f: unknown; p: unknown; h: unknown; s: unknown } | null = null;

function snapshot(s: AppState = getState()): CloudData {
  const settings: Partial<Settings> = {};
  for (const k of SYNCED_SETTINGS) (settings as any)[k] = s.settings[k];
  return { favorites: s.favorites, playlists: s.playlists, history: s.history.slice(-1000), settings };
}

/** Merge cloud data into this device (union of both, nothing is lost). */
export function mergeCloud(local: CloudData, cloud: Partial<CloudData>): CloudData {
  const favIds = new Set(local.favorites.map((t) => t.id));
  const favorites = [...local.favorites, ...(cloud.favorites ?? []).filter((t) => t?.id && !favIds.has(t.id))];
  const plIds = new Set(local.playlists.map((p) => p.id));
  const followed = new Set(local.playlists.map((p) => p.remoteId).filter(Boolean)); // the same link imported on two devices is one playlist
  const playlists = [...local.playlists, ...(cloud.playlists ?? []).filter((p) => p?.id && !plIds.has(p.id) && !(p.remoteId && followed.has(p.remoteId)))];
  const seen = new Set<string>();
  const history = [...(cloud.history ?? []), ...local.history]
    .filter((h) => h?.track?.id && typeof h.at === 'number')
    .filter((h) => {
      const k = `${h.track.id}|${h.at}`;
      return !seen.has(k) && seen.add(k);
    })
    .sort((a, b) => a.at - b.at)
    .slice(-2000);
  return { favorites, playlists, history, settings: { ...local.settings, ...(cloud.settings ?? {}) } };
}

async function push() {
  timer = null;
  if (!isServerMode() || !serverMe()?.user) return;
  try {
    const r = await api<{ updatedAt: number }>('/api/sync', { method: 'PUT', body: JSON.stringify({ data: snapshot() }) });
    setState((s) => ({ cloud: { ...s.cloud, syncedAt: r.updatedAt, syncError: null } }));
  } catch (e) {
    setState((s) => ({ cloud: { ...s.cloud, syncError: (e as Error).message } }));
  }
}

export async function startCloudSync() {
  if (started || !isServerMode() || !serverMe()?.user) return;
  started = true;
  try {
    const r = await api<{ data: Partial<CloudData> | null; updatedAt: number }>('/api/sync');
    if (r.data) {
      const merged = mergeCloud(snapshot(), r.data);
      const settings = { ...getState().settings };
      for (const k of SYNCED_SETTINGS) if (merged.settings[k] !== undefined) (settings as any)[k] = merged.settings[k];
      setState({ favorites: merged.favorites, playlists: merged.playlists, history: merged.history, settings });
    }
    setState((s) => ({ cloud: { ...s.cloud, syncedAt: r.updatedAt || null, syncError: null } }));
    await push(); // upload anything this device had that the cloud didn't
  } catch (e) {
    setState((s) => ({ cloud: { ...s.cloud, syncError: (e as Error).message } }));
  }
  const s0 = getState();
  last = { f: s0.favorites, p: s0.playlists, h: s0.history, s: s0.settings };
  // Cheap change detection (reference checks) — the store also changes every playback tick.
  subscribe(() => {
    const s = getState();
    if (!last || (s.favorites === last.f && s.playlists === last.p && s.history === last.h && s.settings === last.s)) return;
    last = { f: s.favorites, p: s.playlists, h: s.history, s: s.settings };
    if (timer) clearTimeout(timer);
    timer = setTimeout(push, 4000);
  });
}
