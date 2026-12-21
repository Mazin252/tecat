// Which credential to use for YouTube Data API calls: the user's API key, or
// their Google sign-in token. Returns null when neither is set up.
import { getSecret, setSecret, deleteSecret } from '../core/vault';
import { setState } from '../core/store';
import { isYouTubeApiKey } from '../core/validate';
import { googleToken } from './google';
import type { Auth } from './youtube';
import { isServerMode, serverMe } from '../core/server';

export async function ytAuth(): Promise<Auth | null> {
  // Signed in on the Tecat server with YouTube access: calls go through the server proxy.
  if (isServerMode() && serverMe()?.accounts.google?.youtube) return { proxy: true };
  const key = await getSecret('ytApiKey');
  if (key) return { key };
  const token = await googleToken();
  return token ? { token } : null;
}

export async function saveApiKey(key: string): Promise<boolean> {
  const k = key.trim();
  if (!k) {
    await deleteSecret('ytApiKey');
    setState((s) => ({ secrets: { ...s.secrets, ytApiKey: false } }));
    return true;
  }
  if (!isYouTubeApiKey(k)) return false;
  await setSecret('ytApiKey', k);
  setState((s) => ({ secrets: { ...s.secrets, ytApiKey: true } }));
  return true;
}
