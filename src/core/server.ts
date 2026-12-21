// Talks to the Tecat cloud backend (Cloudflare Worker) when the app is served
// from it. On a plain static host (no /api), Tecat runs in "local mode" with the
// browser-only sign-in flows instead.
import { getState, setState } from './store';

export interface ServerGoogle {
  name: string | null;
  email: string | null;
  avatar: string | null;
  youtube: boolean;
  offline: boolean;
}
export interface ServerDiscord {
  id: string;
  username: string;
  global_name: string | null;
  avatar: string | null;
  name: string | null;
}
export interface Me {
  server: 'tecat';
  user: { id: string; name: string | null; avatar: string | null; email: string | null } | null;
  accounts: { google?: ServerGoogle; discord?: ServerDiscord };
  configured: { google: boolean; discord: boolean };
}

export const isServerMode = () => getState().cloud.mode === 'server';
export const serverMe = () => getState().cloud.me;

/** Call the backend. State-changing calls carry the CSRF header. */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase();
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  if (method !== 'GET') {
    headers.set('X-Tecat-Csrf', '1');
    if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(path, { ...init, headers, credentials: 'same-origin' });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error((body as any).message ?? `Server answered ${res.status}`), { status: res.status, code: (body as any).error });
  return body as T;
}

/** Detect the backend and load the signed-in profile. */
export async function refreshMe(): Promise<Me | null> {
  try {
    const res = await fetch('/api/me', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
    const type = res.headers.get('Content-Type') ?? '';
    if (!res.ok || !type.includes('application/json')) throw new Error('no backend');
    const me = (await res.json()) as Me;
    if (me.server !== 'tecat') throw new Error('no backend');
    setState((s) => ({ cloud: { ...s.cloud, mode: 'server', me } }));
    return me;
  } catch {
    setState((s) => ({ cloud: { ...s.cloud, mode: 'local', me: null } }));
    return null;
  }
}

/** Full-page redirect to the provider's own sign-in page (Google / Discord). */
export function startServerLogin(provider: 'google' | 'discord', opts: { youtube?: boolean; consent?: boolean } = {}) {
  const ret = window.location.pathname + window.location.search.replace(/([?&])(signed_in|auth_error)=[^&]*/g, '$1').replace(/[?&]$/, '');
  const qs = new URLSearchParams({ return: ret || '/' });
  if (opts.youtube) qs.set('youtube', '1');
  if (opts.consent) qs.set('prompt', 'consent');
  window.location.assign(`/api/auth/${provider}/start?${qs}`);
}

export async function serverLogout() {
  await api('/api/auth/logout', { method: 'POST' });
  await refreshMe();
}

export async function serverDisconnect(provider: 'google' | 'discord'): Promise<{ deleted: boolean }> {
  const r = await api<{ ok: boolean; deleted: boolean }>(`/api/accounts/${provider}/disconnect`, { method: 'POST' });
  await refreshMe();
  return r;
}

export async function serverDeleteAccount() {
  await api('/api/account', { method: 'DELETE' });
  await refreshMe();
}

/** Messages for ?auth_error= codes coming back from the sign-in redirect. */
export const AUTH_ERRORS: Record<string, string> = {
  expired: 'The sign-in took too long or was started in another tab. Please try again.',
  google_cancelled: 'Google sign-in was cancelled.',
  google_token: 'Google did not accept the sign-in. Please try again.',
  google_verify: 'Google’s sign-in answer could not be verified.',
  google_error: 'Google sign-in failed. Please try again.',
  discord_cancelled: 'Discord sign-in was cancelled.',
  discord_token: 'Discord did not accept the sign-in. Please try again.',
  discord_profile: 'Could not read your Discord profile.',
  discord_error: 'Discord sign-in failed. Please try again.',
  account_in_use: 'That account is already linked to a different Tecat profile. Sign in with it instead, or disconnect it there first.',
  server_misconfigured: 'The server is missing a setting (TOKEN_KEY). Ask the site owner.',
};
