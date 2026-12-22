// "Sign in with Google": Google Identity Services (token model), read-only
// YouTube scope. On sign-in Tecat automatically loads the user's library —
// liked songs, playlists and subscribed artists — plus their profile.
// https://developers.google.com/identity/oauth2/web/guides/use-token-model
import { getState, setState, toast, logDiag } from '../core/store';
import { deleteSecret, getSecret, setSecret } from '../core/vault';
import { isGoogleClientId } from '../core/validate';
import { googleClientId } from '../config';
import { myLikedIds, myPlaylists, mySubscriptions, myChannel, playlistVideoIds, YouTubeError, type Auth } from './youtube';
import { songs, onlyArtists } from './ytmusic';
import type { ArtistSummary, PlaylistSummary, Track } from './types';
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

/** The person's own library, reduced to what is on YouTube Music. */
async function readLibrary(auth: Auth): Promise<{ playlists: PlaylistSummary[]; liked: Track[]; artists: ArtistSummary[] }> {
  const [lists, likedIds, follows] = await Promise.all([myPlaylists(auth), myLikedIds(auth), mySubscriptions(auth, 200).catch(() => [])]);
  // A playlist belongs here when at least half of its first songs are music.
  const isMusic = async (p: PlaylistSummary) => {
    const ids = await playlistVideoIds(p.id, auth, 50).catch(() => []);
    return ids.length > 0 && (await songs(ids)).length * 2 >= new Set(ids).size;
  };
  const keep: boolean[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (next < lists.length) {
        const i = next++;
        keep[i] = await isMusic(lists[i]);
      }
    }),
  );
  const [liked, artistIds] = await Promise.all([songs(likedIds), onlyArtists(follows.map((a) => a.id))]);
  return { playlists: lists.filter((_, i) => keep[i]), liked, artists: follows.filter((a) => artistIds.has(a.id)) };
}

/** Opens Google's sign-in window (must be called from a click). */
export async function connectGoogle() {
  if (isServerMode()) {
    // Signing in only asks who you are. Reading the library is a separate permission.
    startServerLogin(serverMe()?.user ? 'youtube' : 'google');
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

const CACHE = 'tecat:v1:musicLibrary';

/** Load profile + whole library. Uses a cached copy instantly, then refreshes. */
export async function loadGoogle(fresh = false) {
  let cachedAt = 0;
  if (!fresh) {
    try {
      const cached = JSON.parse(localStorage.getItem(CACHE) ?? 'null');
      if (cached) setG({ user: cached.user, playlists: cached.playlists ?? [], liked: cached.liked ?? [], artists: cached.artists ?? [] });
      cachedAt = Number(cached?.at) || 0;
    } catch {
      /* ignore */
    }
  }
  let auth: Auth;
  let fallbackUser: { name: string; avatar?: string } | null = null;
  if (isServerMode()) {
    const me = serverMe();
    fallbackUser = me?.user ? { name: me.user.name ?? 'Google account', avatar: me.user.avatar ?? undefined } : null;
    if (!me?.youtube) {
      setG({ status: 'disconnected', user: null, playlists: [], liked: [], artists: [], error: null });
      localStorage.removeItem(CACHE);
      return;
    }
    auth = { proxy: true };
  } else {
    const t = await token();
    if (!t) return;
    auth = { token: t.accessToken };
  }
  // The saved library stays on screen; it is only read again when it is an hour old.
  const age = Date.now() - cachedAt;
  setG({ status: cachedAt ? 'connected' : 'connecting', error: null });
  if (age >= 0 && age < 3600_000) return;
  try {
    const [user, { playlists, liked, artists }] = await Promise.all([myChannel(auth).catch(() => null), readLibrary(auth)]);
    const u = user ? { name: user.name, avatar: user.avatar ?? fallbackUser?.avatar, channelId: user.id } : fallbackUser;
    setG({ status: 'connected', user: u, playlists, liked, artists, error: null });
    try {
      localStorage.setItem(CACHE, JSON.stringify({ at: Date.now(), user: u, playlists, liked, artists }));
    } catch {
      /* storage full */
    }
    if (fresh) {
      clearShelfCache();
      toast(`Library loaded${u ? ` for ${u.name}` : ''}`, `${liked.length} liked songs, ${playlists.length} playlists and ${artists.length} artists from YouTube Music.`, 'success', u?.avatar);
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
      await serverDisconnect('youtube');
      localStorage.removeItem(CACHE);
      clearShelfCache();
      setState({ google: { status: 'disconnected', user: null, playlists: [], liked: [], artists: [], error: null, remembered: false } });
      toast('YouTube Music library disconnected', 'Tecat’s access was revoked. You are still signed in.', 'success');
    } catch (e) {
      toast('Could not disconnect the library', (e as Error).message, 'error');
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
  toast('Signed out of Google', 'Access was revoked and your YouTube Music library was removed from this device.', 'success');
}
