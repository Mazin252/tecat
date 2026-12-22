import { discordClientId } from '../config';
import { isServerMode, serverMe, startServerLogin, serverDisconnect, api as serverApi } from '../core/server';
// Discord integration through official, documented interfaces only:
//  • OAuth2 (implicit grant, scopes `identify guilds`) for the user's profile and server list.
//    https://discord.com/developers/docs/topics/oauth2
//  • Channel webhooks (created by the user in their server) for sharing into a channel.
//    https://discord.com/developers/docs/resources/webhook#execute-webhook
//  • Deep links that open the official Discord app for channels, voice and messaging.
// No user-account automation ("self-bots") and no unofficial gateways.
import { getState, setState, toast, logDiag, useApp, type DiscordGuild, type DiscordUser } from '../core/store';
import { deleteSecret, getSecret, setSecret } from '../core/vault';
import { isDiscordClientId, isDiscordWebhookUrl } from '../core/validate';

const API = 'https://discord.com/api/v10';
const SCOPES = ['identify', 'guilds'];
const STATE_KEY = 'tecat:discord-oauth-state';

interface StoredToken {
  accessToken: string;
  expiresAt: number;
  scope: string;
}

export const redirectUri = () => `${window.location.origin}/community`;

/** Whether "Connect Discord" can work in this copy of Tecat. */
export const discordLoginAvailable = () => (isServerMode() ? !!serverMe()?.configured.discord : isDiscordClientId(discordClientId()));

/** Hides everything about Discord accounts when this site's owner hasn't set Discord up. */
export const useDiscordOn = () => useApp((s) => s.cloud.mode !== 'server' || !!s.cloud.me?.configured.discord);

export function startDiscordLogin() {
  if (isServerMode()) {
    // Server-side authorization code flow; the client secret and tokens stay on the server.
    setState((s) => ({ discord: { ...s.discord, status: 'connecting', error: null } }));
    // Linked already? Then this is the optional "see my servers" permission.
    startServerLogin(serverMe()?.accounts.discord ? 'discord-servers' : 'discord');
    return;
  }
  const clientId = discordClientId();
  if (!isDiscordClientId(clientId)) {
    toast('Discord application ID needed', 'Add it in Settings → Accounts first.', 'error');
    return;
  }
  const state = crypto.randomUUID();
  sessionStorage.setItem(STATE_KEY, state);
  const u = new URL('https://discord.com/oauth2/authorize');
  u.searchParams.set('client_id', clientId);
  u.searchParams.set('response_type', 'token');
  u.searchParams.set('redirect_uri', redirectUri());
  u.searchParams.set('scope', SCOPES.join(' '));
  u.searchParams.set('state', state);
  u.searchParams.set('prompt', 'consent');
  setState((s) => ({ discord: { ...s.discord, status: 'connecting', error: null } }));
  window.location.assign(u.toString());
}

/** Called on startup: completes the OAuth redirect if the URL carries a token. */
export async function completeDiscordRedirect(): Promise<boolean> {
  const hash = window.location.hash.startsWith('#') ? window.location.hash.slice(1) : '';
  if (!hash.includes('access_token') && !hash.includes('error=')) return false;
  const p = new URLSearchParams(hash);
  history.replaceState(null, '', window.location.pathname + window.location.search);
  const expected = sessionStorage.getItem(STATE_KEY);
  sessionStorage.removeItem(STATE_KEY);
  if (p.get('error')) {
    setState((s) => ({ discord: { ...s.discord, status: 'error', error: p.get('error_description') ?? 'Discord sign-in was cancelled.' } }));
    return true;
  }
  if (!expected || p.get('state') !== expected) {
    setState((s) => ({ discord: { ...s.discord, status: 'error', error: 'Sign-in response did not match this session; please try again.' } }));
    logDiag('warn', 'discord oauth state mismatch');
    return true;
  }
  const token: StoredToken = {
    accessToken: p.get('access_token') ?? '',
    expiresAt: Date.now() + Number(p.get('expires_in') ?? 0) * 1000,
    scope: p.get('scope') ?? '',
  };
  if (!token.accessToken) return true;
  await setSecret('discordToken', JSON.stringify(token));
  await loadDiscord();
  if (getState().discord.status === 'connected') toast('Discord connected', `Signed in as ${getState().discord.user?.global_name ?? getState().discord.user?.username}`, 'success');
  return true;
}

async function token(): Promise<StoredToken | null> {
  const raw = await getSecret('discordToken');
  if (!raw) return null;
  try {
    const t = JSON.parse(raw) as StoredToken;
    if (t.expiresAt && t.expiresAt < Date.now()) {
      await deleteSecret('discordToken');
      setState((s) => ({ discord: { ...s.discord, status: 'error', user: null, guilds: [], error: 'Your Discord sign-in expired. Connect again to refresh it.' } }));
      return null;
    }
    return t;
  } catch {
    return null;
  }
}

async function api<T>(path: string, t: StoredToken): Promise<T> {
  const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${t.accessToken}` } });
  if (res.status === 401) {
    await deleteSecret('discordToken');
    throw Object.assign(new Error('Discord sign-in is no longer valid (expired or revoked). Connect again.'), { auth: true });
  }
  if (res.status === 429) {
    const body = await res.json().catch(() => ({}));
    throw new Error(`Discord is rate-limiting requests. Try again in ${Math.ceil(Number(body.retry_after ?? 5))} s.`);
  }
  if (!res.ok) throw new Error(`Discord request failed (${res.status}).`);
  return res.json();
}

export async function loadDiscord() {
  if (isServerMode()) {
    const d = serverMe()?.accounts.discord;
    if (!d) {
      setState({ discord: { status: 'disconnected', user: null, guilds: [], error: null, expiresAt: null } });
      return;
    }
    const user: DiscordUser = { id: d.id, username: d.username, global_name: d.global_name, avatar: d.avatar };
    if (!serverMe()?.discordServers) {
      setState({ discord: { status: 'connected', user, guilds: [], error: null, expiresAt: null } });
      return;
    }
    setState((s) => ({ discord: { ...s.discord, status: 'connecting', user, error: null } }));
    try {
      const guilds = await serverApi<DiscordGuild[]>('/api/discord/guilds');
      setState({ discord: { status: 'connected', user, guilds: guilds.sort((a, b) => a.name.localeCompare(b.name)), error: null, expiresAt: null } });
    } catch (e) {
      setState((s) => ({ discord: { ...s.discord, status: 'error', error: (e as Error).message } }));
    }
    return;
  }
  const t = await token();
  if (!t) return;
  setState((s) => ({ discord: { ...s.discord, status: 'connecting', error: null } }));
  try {
    const [user, guilds] = await Promise.all([api<DiscordUser>('/users/@me', t), api<DiscordGuild[]>('/users/@me/guilds', t)]);
    setState({ discord: { status: 'connected', user, guilds: guilds.sort((a, b) => a.name.localeCompare(b.name)), error: null, expiresAt: t.expiresAt } });
  } catch (e) {
    const msg = e instanceof TypeError ? 'Could not reach Discord (network or browser blocked the request).' : String((e as Error).message);
    logDiag('error', `discord: ${msg}`);
    setState((s) => ({ discord: { ...s.discord, status: 'error', error: msg, ...((e as any).auth ? { user: null, guilds: [] } : {}) } }));
  }
}

/** Revoke the token at Discord (best effort) and delete it locally. */
export async function disconnectDiscord() {
  if (isServerMode()) {
    try {
      await serverDisconnect('discord');
      setState({ discord: { status: 'disconnected', user: null, guilds: [], error: null, expiresAt: null } });
      toast('Discord unlinked', 'Tecat no longer has access to it.', 'success');
    } catch (e) {
      toast('Could not disconnect Discord', (e as Error).message, 'error');
    }
    return;
  }
  const t = await token();
  const clientId = discordClientId();
  if (t && clientId) {
    try {
      await fetch('https://discord.com/api/oauth2/token/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: t.accessToken, token_type_hint: 'access_token', client_id: clientId }),
      });
    } catch {
      /* local deletion below still happens */
    }
  }
  await deleteSecret('discordToken');
  setState({ discord: { status: 'disconnected', user: null, guilds: [], error: null, expiresAt: null } });
  toast('Discord disconnected', 'You can also remove Tecat under Discord → Settings → Authorized Apps.', 'success');
}

export const avatarUrl = (u: DiscordUser | null, size = 128) =>
  u?.avatar ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=${size}` : undefined;

export const guildIconUrl = (g: DiscordGuild, size = 96) => (g.icon ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png?size=${size}` : undefined);

/** Official deep link: opens the server in the Discord app/website. */
export const guildLink = (g: DiscordGuild) => `https://discord.com/channels/${g.id}`;

// ---------------- webhooks ----------------
export interface ShareEmbed {
  title: string;
  url?: string;
  description?: string;
  thumbnail?: string;
  footer?: string;
}

export async function saveWebhook(url: string): Promise<boolean> {
  if (!url.trim()) {
    await deleteSecret('webhookUrl');
    setState((s) => ({ secrets: { ...s.secrets, webhook: false } }));
    return true;
  }
  if (!isDiscordWebhookUrl(url)) return false;
  await setSecret('webhookUrl', url.trim());
  setState((s) => ({ secrets: { ...s.secrets, webhook: true } }));
  return true;
}

export async function postToWebhook(embed: ShareEmbed, content?: string): Promise<boolean> {
  const url = await getSecret('webhookUrl');
  if (!url) {
    toast('No Discord channel linked', 'Add a channel webhook in Settings → Accounts to share into Discord.', 'error');
    return false;
  }
  const accent = parseInt(getState().settings.accent.replace('#', ''), 16) || 0x8b6cff;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'Tecat',
        content: content?.slice(0, 1900),
        allowed_mentions: { parse: [] },
        embeds: [
          {
            title: embed.title.slice(0, 256),
            url: embed.url,
            description: embed.description?.slice(0, 2000),
            color: accent,
            thumbnail: embed.thumbnail ? { url: embed.thumbnail } : undefined,
            footer: { text: (embed.footer ?? 'Shared from Tecat').slice(0, 200) },
          },
        ],
      }),
    });
    if (res.status === 429) throw new Error('Discord is rate-limiting this webhook; try again shortly.');
    if (res.status === 404) throw new Error('This webhook was deleted in Discord. Add a new one in Settings.');
    if (!res.ok) throw new Error(`Discord answered ${res.status}.`);
    toast('Shared to Discord', embed.title, 'success', embed.thumbnail);
    return true;
  } catch (e) {
    const msg = e instanceof TypeError ? 'The request to Discord was blocked or the network is down.' : (e as Error).message;
    logDiag('error', `webhook: ${msg}`);
    toast('Could not share to Discord', msg, 'error');
    return false;
  }
}
