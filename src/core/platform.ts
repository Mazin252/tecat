// Detects the Tauri desktop shell and exposes its native commands.
// In the browser build every native feature reports itself as unavailable
// instead of pretending to work.

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

/** Running inside the Tauri app (desktop or Android). */
export const isNativeApp = (): boolean => typeof window !== 'undefined' && !!window.__TAURI_INTERNALS__;
export const isAndroid = (): boolean => typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
/** The Windows/Linux desktop app — the only build with keychain + Rich Presence commands. */
export const isDesktop = (): boolean => isNativeApp() && !isAndroid();

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

/** OS keychain (Windows Credential Manager / Secret Service on Linux). */
export const nativeSecrets = {
  set: (key: string, value: string) => invoke<void>('secret_set', { key, value }),
  get: (key: string) => invoke<string | null>('secret_get', { key }),
  delete: (key: string) => invoke<void>('secret_delete', { key }),
};

export interface PresencePayload {
  clientId: string;
  details: string;
  state: string;
  largeImage?: string;
  largeText?: string;
  startTimestamp?: number;
  endTimestamp?: number;
  buttonLabel?: string;
  buttonUrl?: string;
}

/** Discord Rich Presence through the local Discord client's IPC socket (desktop only). */
export const nativePresence = {
  set: (p: PresencePayload) => invoke<void>('presence_set', { payload: p }),
  clear: () => invoke<void>('presence_clear'),
};

export const nativeMemory = () => invoke<{ rssBytes: number }>('process_memory');
