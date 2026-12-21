// Talks to the Tecat cloud backend (Cloudflare Worker) when the app is served
// from it. On a plain static host (no /api), Tecat runs in "local mode" with the
// browser-only sign-in flows instead.
import { getState, setState, toast } from './store';

export interface ServerGoogle {
  name: string | null;
  email: string | null;
  avatar: string | null;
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
  /** Optional permissions, separate from signing in. */
  youtube?: boolean;
  discordServers?: boolean;
  /** WebSocket address for listening rooms. */
  rooms?: string;
}

export type Login = 'google' | 'discord';
export type Permission = 'youtube' | 'discord-servers';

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

/**
 * Go to Google's / Discord's own page to sign in, to link another account, or to
 * give one of the optional permissions (the last two need a signed-in profile).
 */
export async function startServerLogin(provider: Login | Permission) {
  const back = new URL(window.location.href);
  for (const k of ['signed_in', 'auth_error', 'error', 'error_description']) back.searchParams.delete(k);
  back.searchParams.set('signed_in', provider);
  try {
    const r = await api<{ url?: string }>(serverMe()?.user ? '/api/auth/link-social' : '/api/auth/sign-in/social', {
      method: 'POST',
      body: JSON.stringify({ provider, callbackURL: back.pathname + back.search, errorCallbackURL: '/settings?auth_error=1', disableRedirect: true }),
    });
    if (!r.url) throw new Error('No sign-in page was returned.');
    window.location.assign(r.url);
  } catch (e) {
    toast('Sign-in couldn’t start', (e as { status?: number }).status === 429 ? 'Too many attempts. Wait a minute and try again.' : (e as Error).message, 'error');
  }
}

export async function serverLogout() {
  await api('/api/auth/sign-out', { method: 'POST', body: '{}' });
  await refreshMe();
}

export async function serverSignOutOthers() {
  await api('/api/sessions/others', { method: 'DELETE' });
}

/** Unlink a sign-in account, or take back one permission. */
export async function serverDisconnect(provider: Login | Permission) {
  await api(`/api/accounts/${provider}/disconnect`, { method: 'POST' });
  await refreshMe();
}

export async function serverDeleteAccount() {
  await api('/api/account', { method: 'DELETE' });
  await refreshMe();
}

/** Messages for the ?error= codes Better Auth and the providers send back. */
export const AUTH_ERRORS: Record<string, string> = {
  access_denied: 'You cancelled it, so nothing changed.',
  state_mismatch: 'The sign-in took too long or was started in another tab. Please try again.',
  state_not_found: 'The sign-in took too long or was started in another tab. Please try again.',
  please_restart_the_process: 'The sign-in took too long or was started in another tab. Please try again.',
  invalid_code: 'The sign-in answer was not accepted. Please try again.',
  unable_to_get_user_info: 'Your profile could not be read. Please try again.',
  unable_to_link_account: 'That account needs a verified email address before it can be linked.',
  account_not_linked: 'You already have a Tecat account with this email. Sign in the way you did before, then link this account in Settings.',
  account_already_linked_to_different_user: 'That account is already linked to a different Tecat profile. Sign in with it instead, or unlink it there first.',
};
