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
    const [key, hook, me] = await Promise.all([getSecret('ytApiKey'), getSecret('webhookUrl'), refreshMe()]);
    setState({ secrets: { ytApiKey: !!key, webhook: !!hook } });
    handleAuthReturn();
    if (me) {
      // Cloud mode: the server holds the session; restore accounts and library.
      loadDiscord();
      loadGoogle();
      startCloudSync();
    } else {
      const redirected = await completeDiscordRedirect();
      if (!redirected) loadDiscord();
      loadGoogle();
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
  const err = url.searchParams.get('auth_error');
  if (!ok && !err) return;
  url.searchParams.delete('signed_in');
  url.searchParams.delete('auth_error');
  history.replaceState(null, '', url.pathname + url.search);
  const me = getState().cloud.me;
  if (ok === 'google') toast(`Signed in${me?.accounts.google?.name ? ` as ${me.accounts.google.name}` : ''}`, 'Your YouTube library is loading.', 'success', me?.accounts.google?.avatar ?? undefined);
  else if (ok === 'discord') toast('Discord connected', me?.accounts.discord?.name ?? undefined, 'success');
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
