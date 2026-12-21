// Session revocation, account disconnection and full local data deletion.
import { getState, wipeLocalStorage, flush } from './store';
import { wipeVault } from './vault';
import { wipeDatabase } from './db';
import { disconnectDiscord } from '../social/discord';
import { disconnectGoogle } from '../music/google';
import { leaveRoom } from '../social/rooms';
import { isDesktop, nativePresence } from './platform';

export async function disconnectAll() {
  const s = getState();
  leaveRoom(true);
  if (s.discord.status !== 'disconnected') await disconnectDiscord().catch(() => undefined);
  if (s.google.status !== 'disconnected') await disconnectGoogle().catch(() => undefined);
  if (isDesktop()) await nativePresence.clear().catch(() => undefined);
}

/** Revoke sign-ins, then erase every byte Tecat stored on this device, then reload. */
export async function deleteAllLocalData() {
  await disconnectAll();
  flush();
  await wipeVault().catch(() => undefined);
  await wipeDatabase().catch(() => undefined);
  wipeLocalStorage();
  try {
    sessionStorage.clear();
  } catch {
    /* ignore */
  }
  if ('caches' in window) {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => caches.delete(k)));
  }
  window.location.replace('/');
}

export function exportDiagnostics(): string {
  const s = getState();
  return JSON.stringify(
    {
      app: 'Tecat',
      version: __APP_VERSION__,
      userAgent: navigator.userAgent,
      desktop: isDesktop(),
      at: new Date().toISOString(),
      entries: s.diagnostics,
    },
    null,
    2,
  );
}

declare global {
  const __APP_VERSION__: string;
}
