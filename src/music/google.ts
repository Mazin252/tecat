// "Sign in with Google": Google Identity Services (token model), read-only
// YouTube scope. On sign-in Tecat automatically loads the user's library —
// liked songs, playlists and subscribed artists — plus their profile.
// https://developers.google.com/identity/oauth2/web/guides/use-token-model
import { getState, setState, toast, logDiag } from '../core/store';
import { deleteSecret, getSecret, setSecret } from '../core/vault';
import { isGoogleClientId } from '../core/validate';
import { googleClientId } from '../config';
import { myLikedAll, myPlaylists, mySubscriptions, myChannel, YouTubeError, type Auth } from './youtube';
import { isServerMode, serverMe, startServerLogin, serverDisconnect } from '../core/server';
import { clearShelfCache } from './recommend';

const SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';
const REMEMBER = 'tecat:v1:googleRemembered';

interface TokenClient {
  requestAccessToken(o?: { prompt?: string }): void;
}
declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient(c: { client_id: string; scope: string; callback: (r: any) => void; error_callback?: (e: any) => void }): TokenClient;
          revoke(token: string, cb?: () => void): void;
        };
      };
    };
  }
}

let gisPromise: Promise<void> | null = null;
function loadGis(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (gisPromise) return gisPromise;
  gisPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      gisPromise = null;
      reject(new Error('Google sign-in could not be loaded. Check your connection.'));
    };
    document.head.appendChild(s);
  });
  return gisPromise;
}

interface StoredGoogle {
  accessToken: string;
  expiresAt: number;
}

export const googleSignInAvailable = () => (isServerMode() ? !!serverMe()?.configured.google : isGoogleClientId(googleClientId()));

const setG = (p: Partial<ReturnType<typeof getState>['google']>) => setState((s) => ({ google: { ...s.google, ...p } }));

/** Opens Google's sign-in window (must be called from a click). */
export async function connectGoogle() {
  if (isServerMode()) {
    // Real OAuth 2.0 / OpenID Connect: Google's own page handles password, passkeys and 2-step verification.
    const g = serverMe()?.accounts.google;
    startServerLogin('google', { youtube: true, consent: !!g && (!g.youtube || !g.offline) });
    return;
  }
  const clientId = googleClientId();
  if (!isGoogleClientId(clientId)) {
    toast('Google sign-in isn’t set up in this build', 'Add a Google OAuth client ID in Settings → Accounts.', 'error');
    return;
  }
  setG({ status: 'connecting', error: null });
  try {
    await loadGis();
    const client = window.google!.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPE,
      callback: async (r) => {
        if (r.error || !r.access_token) {
          setG({ status: 'error', error: r.error_description ?? 'Google sign-in was cancelled.' });
          return;
        }
        await setSecret('googleToken', JSON.stringify({ accessToken: r.access_token, expiresAt: Date.now() + Number(r.expires_in ?? 3600) * 1000 }));
        localStorage.setItem(REMEMBER, '1');
        setG({ remembered: true });
        await loadGoogle(true);
      },
      error_callback: (e) => setG({ status: 'error', error: e?.message ?? 'The Google sign-in window was closed.' }),
    });
    // First sign-in always shows Google's account list; Google adds its consent screen when needed.
    client.requestAccessToken({ prompt: getState().google.remembered ? '' : 'select_account' });
  } catch (e) {
    setG({ status: 'error', error: (e as Error).message });
  }
}

async function token(): Promise<StoredGoogle | null> {
  const raw = await getSecret('googleToken');
  if (!raw) return null;
  try {
    const t = JSON.parse(raw) as StoredGoogle;
    if (t.expiresAt < Date.now() + 30_000) {
      await deleteSecret('googleToken');
      // Google tokens last about an hour; keep the library on screen and offer a one-click reconnect.
      setG({ status: 'disconnected', error: 'Your Google session ended — tap “Continue with Google” to refresh it.' });
      return null;
    }
    return t;
  } catch {
    return null;
  }
}

const CACHE = 'tecat:v1:googleLibrary';

/** Load profile + whole library. Uses a cached copy instantly, then refreshes. */
export async function loadGoogle(fresh = false) {
  if (!fresh) {
    try {
      const cached = JSON.parse(localStorage.getItem(CACHE) ?? 'null');
      if (cached) setG({ user: cached.user, playlists: cached.playlists ?? [], liked: cached.liked ?? [], artists: cached.artists ?? [] });
    } catch {
      /* ignore */
    }
  }
  let auth: Auth;
  let fallbackUser: { name: string; avatar?: string } | null = null;
  if (isServerMode()) {
    const g = serverMe()?.accounts.google;
    if (!g) {
      setState((s) => ({ google: { ...s.google, status: 'disconnected', user: null, playlists: [], liked: [], artists: [], error: null } }));
      localStorage.removeItem(CACHE);
      return;
    }
    fallbackUser = { name: g.name ?? 'Google account', avatar: g.avatar ?? undefined };
    if (!g.youtube) {
      setG({ status: 'connected', user: fallbackUser, error: 'Allow Tecat to read your YouTube library to see your music here.' });
      return;
    }
    auth = { proxy: true };
  } else {
    const t = await token();
    if (!t) return;
    auth = { token: t.accessToken };
  }
  setG({ status: 'connecting', error: null });
  try {
    const [user, playlists, liked, artists] = await Promise.all([
      myChannel(auth).catch(() => null),
      myPlaylists(auth),
      myLikedAll(auth, 250),
      mySubscriptions(auth, 100).catch(() => []),
    ]);
    const u = user ? { name: user.name, avatar: user.avatar ?? fallbackUser?.avatar, channelId: user.id } : fallbackUser;
    setG({ status: 'connected', user: u, playlists, liked, artists, error: null });
    try {
      localStorage.setItem(CACHE, JSON.stringify({ user: u, playlists, liked, artists }));
    } catch {
      /* storage full */
    }
    if (fresh) {
      clearShelfCache();
      toast(`Signed in${u ? ` as ${u.name}` : ''}`, `${liked.length} liked songs, ${playlists.length} playlists and ${artists.length} artists loaded.`, 'success', u?.avatar);
    }
  } catch (e) {
    const msg = (e as Error).message;
    logDiag('error', `google: ${msg}`);
    if (e instanceof YouTubeError && e.status === 401 && !isServerMode()) await deleteSecret('googleToken');
    setG({ status: 'error', error: msg });
  }
}

export async function googleToken(): Promise<string | null> {
  return (await token())?.accessToken ?? null;
}

export async function disconnectGoogle() {
  if (isServerMode()) {
    try {
      const r = await serverDisconnect('google');
      localStorage.removeItem(REMEMBER);
      localStorage.removeItem(CACHE);
      clearShelfCache();
      setState({ google: { status: 'disconnected', user: null, playlists: [], liked: [], artists: [], error: null, remembered: false } });
      toast(r.deleted ? 'Signed out and profile deleted' : 'Google disconnected', r.deleted ? 'That was your last linked account, so your Tecat cloud profile was deleted.' : 'Google access was revoked. Your Discord sign-in still works.', 'success');
    } catch (e) {
      toast('Could not disconnect Google', (e as Error).message, 'error');
    }
    return;
  }
  const t = await token();
  if (t && window.google?.accounts?.oauth2) window.google.accounts.oauth2.revoke(t.accessToken);
  else if (t) fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(t.accessToken)}`, { method: 'POST' }).catch(() => undefined);
  await deleteSecret('googleToken');
  localStorage.removeItem(REMEMBER);
  localStorage.removeItem(CACHE);
  clearShelfCache();
  setState({ google: { status: 'disconnected', user: null, playlists: [], liked: [], artists: [], error: null, remembered: false } });
  toast('Signed out of Google', 'Access was revoked and your YouTube library was removed from this device.', 'success');
}
