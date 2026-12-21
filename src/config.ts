// Build-time configuration. Whoever publishes Tecat sets these once (in a .env
// file or the CI environment) so users only see "Sign in with Google" / "Connect
// Discord" buttons. Users can still override them in Settings → Accounts.
//   VITE_GOOGLE_CLIENT_ID=1234-abc.apps.googleusercontent.com
//   VITE_DISCORD_CLIENT_ID=123456789012345678
import { getState } from './core/store';

const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};

export const BUILD_GOOGLE_CLIENT_ID = (env.VITE_GOOGLE_CLIENT_ID ?? '').trim();
export const BUILD_DISCORD_CLIENT_ID = (env.VITE_DISCORD_CLIENT_ID ?? '').trim();

export const googleClientId = () => getState().settings.googleClientId.trim() || BUILD_GOOGLE_CLIENT_ID;
export const discordClientId = () => getState().settings.discordClientId.trim() || BUILD_DISCORD_CLIENT_ID;
