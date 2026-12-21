import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/global.css';
import App from './App';
import { setState, logDiag, flush, getState } from './core/store';
import { getSecret } from './core/vault';
import { completeDiscordRedirect, loadDiscord } from './social/discord';
import { loadGoogle } from './music/google';
import { installMediaSession } from './music/controller';
import { updatePresence } from './social/presence';
import { registerAppShell } from './core/install';
import { refreshMe, AUTH_ERRORS } from './core/server';
import { startPlaylistSync } from './music/importer';
import { startCloudSync } from './core/cloudSync';
import { toast } from './core/store';

// Errors are recorded only in the local diagnostic log (never sent anywhere).
window.addEventListener('error', (e) => logDiag('error', `${e.message} @ ${e.filename?.split('/').pop()}:${e.lineno}`));
window.addEventListener('unhandledrejection', (e) => logDiag('error', `unhandled: ${String(e.reason?.message ?? e.reason)}`));
window.addEventListener('pagehide', flush);

async function boot() {
  registerAppShell();
  installMediaSession();
  try {
    const [hook, me] = await Promise.all([getSecret('webhookUrl'), refreshMe()]);
    setState({ secrets: { webhook: !!hook } });
    handleAuthReturn();
    if (me) {
      // Cloud mode: the server holds the session; restore accounts and library.
      loadDiscord();
      loadGoogle();
      startCloudSync().then(startPlaylistSync);
    } else {
      const redirected = await completeDiscordRedirect();
      if (!redirected) loadDiscord();
      loadGoogle();
      startPlaylistSync();
    }
  } catch (e) {
    logDiag('error', `boot: ${String((e as Error).message ?? e)}`);
  }
  setState({ ready: true });
  updatePresence();
  // Fresh profile: open the room join page if an invite link brought us here.
  if (!getState().history.length) logDiag('info', 'first run');
}

/** Shows the result of a Google/Discord sign-in redirect and cleans the address bar. */
function handleAuthReturn() {
  const url = new URL(window.location.href);
  const ok = url.searchParams.get('signed_in');
  const err = url.searchParams.get('auth_error') && (url.searchParams.get('error') ?? 'unknown');
  if (!ok && !err) return;
  for (const k of ['signed_in', 'auth_error', 'error', 'error_description']) url.searchParams.delete(k);
  history.replaceState(null, '', url.pathname + url.search);
  const me = getState().cloud.me;
  if (ok === 'google' || ok === 'discord') {
    if (me?.user) toast(`Signed in${me.user.name ? ` as ${me.user.name}` : ''}`, 'Your library, playlists and settings follow you on every device.', 'success', me.user.avatar ?? undefined);
  } else if (ok === 'youtube') {
    if (me?.youtube) toast('YouTube Music connected', 'Loading your songs, playlists and artists.', 'success');
    else toast('YouTube Music wasn’t connected', 'The permission box on Google’s page was left unticked.', 'error');
  } else if (ok === 'discord-servers' && me?.discordServers) toast('Server list connected', undefined, 'success');
  if (err) toast('Sign-in didn’t finish', AUTH_ERRORS[err] ?? 'Please try again.', 'error');
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

boot().finally(() => {
  const splash = document.getElementById('splash');
  if (splash) {
    splash.classList.add('done');
    setTimeout(() => splash.remove(), 700);
  }
});
