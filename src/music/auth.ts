// Permission to read the person's own YouTube library, if they gave it.
import { googleToken } from './google';
import type { Auth } from './youtube';
import { isServerMode, serverMe } from '../core/server';

export async function libraryAuth(): Promise<Auth | null> {
  // On the Tecat server the token never reaches the browser: calls go through its proxy.
  if (isServerMode()) return serverMe()?.youtube ? { proxy: true } : null;
  const token = await googleToken();
  return token ? { token } : null;
}
