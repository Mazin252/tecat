import { discordClientId } from '../config';
// Presence manager: shows the current track on the user's Discord profile.
// Discord Rich Presence is only reachable through the *local Discord client's
// IPC socket*, which a web page cannot open. The Tauri desktop build talks to
// it from Rust; the web build reports presence as unavailable (never faked).
import { getState, setState } from '../core/store';
import { isDesktop, nativePresence } from '../core/platform';
import { roomHooks } from './roomBridge';
import * as Q from '../music/queue';

let timer: ReturnType<typeof setTimeout> | null = null;
let lastKey = '';

export function updatePresence() {
  if (timer) clearTimeout(timer);
  // Debounce: Discord rate-limits activity updates (roughly one per 15 s is safe).
  timer = setTimeout(push, 1200);
}

async function push() {
  const s = getState();
  if (!s.settings.presence) {
    if (s.presence.status === 'active') await nativePresence.clear().catch(() => undefined);
    setState({ presence: { status: 'off', detail: 'Turned off in Settings' } });
    lastKey = '';
    return;
  }
  if (!isDesktop()) {
    setState({ presence: { status: 'unavailable', detail: 'Rich Presence needs the Tecat desktop app and the Discord app running on this computer.' } });
    return;
  }
  if (!discordClientId()) {
    setState({ presence: { status: 'unavailable', detail: 'Add your Discord application ID in Settings → Accounts.' } });
    return;
  }
  const t = roomHooks.inRoom() ? roomHooks.current() : Q.current(s.queue);
  const key = `${t?.id}|${s.player.playing}|${s.room?.code ?? ''}`;
  if (key === lastKey) return;
  lastKey = key;
  try {
    if (!t || !s.player.playing) {
      await nativePresence.clear();
      setState({ presence: { status: 'active', detail: 'Nothing playing — presence cleared' } });
      return;
    }
    const now = Date.now();
    const pos = s.player.position;
    const dur = s.player.duration || t.durationSec || 0;
    await nativePresence.set({
      clientId: discordClientId(),
      details: t.title.slice(0, 128),
      state: (s.room ? `in ${s.room.name} · ${t.artist}` : `by ${t.artist}`).slice(0, 128),
      largeImage: t.artwork,
      largeText: t.title.slice(0, 128),
      startTimestamp: Math.floor((now - pos * 1000) / 1000),
      endTimestamp: dur ? Math.floor((now + (dur - pos) * 1000) / 1000) : undefined,
      buttonLabel: t.videoId ? 'Listen on YouTube' : undefined,
      buttonUrl: t.videoId ? `https://www.youtube.com/watch?v=${t.videoId}` : undefined,
    });
    setState({ presence: { status: 'active', detail: `Showing “${t.title}” on Discord` } });
  } catch (e) {
    setState({ presence: { status: 'error', detail: `Discord app not reachable: ${String((e as Error)?.message ?? e)}` } });
  }
}
