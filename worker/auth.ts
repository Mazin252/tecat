// Sessions, Google OAuth 2.0 + OpenID Connect (authorization code + PKCE),
// Discord OAuth2 (authorization code), and server-side token management.
// Users always sign in on Google's / Discord's own pages; Tecat never sees passwords.
import { type Env, HttpError, json, redirect, appOrigin, cookie, readCookie, sessionCookieName, oauthCookieName, randomToken, sha256, pkceChallenge, encrypt, decrypt, safeReturn, now, fromB64url } from './lib';

const SESSION_DAYS = 30;
const GOOGLE_AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
const GOOGLE_JWKS = 'https://www.googleapis.com/oauth2/v3/certs';
export const YT_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';
const DISCORD_AUTH = 'https://discord.com/oauth2/authorize';
const DISCORD_API = 'https://discord.com/api/v10';

export interface SessionUser {
  id: string;
  display_name: string | null;
  avatar: string | null;
  email: string | null;
}

// ---------------- sessions ----------------
export async function currentUser(req: Request, env: Env): Promise<SessionUser | null> {
  const sid = readCookie(req, sessionCookieName(req));
  if (!sid || sid.length > 100) return null;
  const row = await env.DB.prepare(
    'SELECT u.id, u.display_name, u.avatar, u.email, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id_hash = ?',
  )
    .bind(await sha256(sid))
    .first<SessionUser & { expires_at: number }>();
  if (!row || row.expires_at < now()) return null;
  return { id: row.id, display_name: row.display_name, avatar: row.avatar, email: row.email };
}

export async function requireUser(req: Request, env: Env): Promise<SessionUser> {
  const u = await currentUser(req, env);
  if (!u) throw new HttpError(401, 'signed_out', 'Please sign in.');
  return u;
}

async function createSession(req: Request, env: Env, userId: string): Promise<string> {
  const sid = randomToken(32);
  const t = now();
  await env.DB.prepare('INSERT INTO sessions (id_hash, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)')
    .bind(await sha256(sid), userId, t, t + SESSION_DAYS * 86400_000, (req.headers.get('User-Agent') ?? '').slice(0, 200))
    .run();
  return cookie(req, sessionCookieName(req), sid, SESSION_DAYS * 86400);
}

export async function logout(req: Request, env: Env): Promise<Response> {
  const sid = readCookie(req, sessionCookieName(req));
  if (sid) await env.DB.prepare('DELETE FROM sessions WHERE id_hash = ?').bind(await sha256(sid)).run();
  return json({ ok: true }, 200, { 'Set-Cookie': cookie(req, sessionCookieName(req), '', 0) });
}

// ---------------- OAuth state (server-side, one-time) ----------------
async function saveState(req: Request, env: Env, provider: string, extra: { verifier?: string; nonce?: string; scopes?: string }) {
  const state = randomToken(24);
  const url = new URL(req.url);
  const linkUser = await currentUser(req, env);
  await env.DB.prepare('INSERT INTO oauth_states (state, provider, verifier, nonce, return_to, link_user_id, scopes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(state, provider, extra.verifier ?? null, extra.nonce ?? null, safeReturn(url.searchParams.get('return')), linkUser?.id ?? null, extra.scopes ?? null, now())
    .run();
  // The same value in an HttpOnly cookie binds the flow to this browser.
  return { state, setCookie: cookie(req, oauthCookieName(req), state, 600) };
}

interface StateRow {
  state: string;
  provider: string;
  verifier: string | null;
  nonce: string | null;
  return_to: string;
  link_user_id: string | null;
  scopes: string | null;
  created_at: number;
}

async function takeState(req: Request, env: Env, provider: string): Promise<StateRow> {
  const url = new URL(req.url);
  const state = url.searchParams.get('state') ?? '';
  const fromCookie = readCookie(req, oauthCookieName(req));
  if (!state || !fromCookie || state !== fromCookie) throw new HttpError(400, 'bad_state', 'Sign-in expired or was started in another browser. Please try again.');
  const row = await env.DB.prepare('SELECT * FROM oauth_states WHERE state = ?').bind(state).first<StateRow>();
  await env.DB.prepare('DELETE FROM oauth_states WHERE state = ?').bind(state).run(); // one-time use
  if (!row || row.provider !== provider || now() - row.created_at > 10 * 60_000) throw new HttpError(400, 'bad_state', 'Sign-in expired. Please try again.');
  return row;
}

const clearOauthCookie = (req: Request) => cookie(req, oauthCookieName(req), '', 0);

function failRedirect(req: Request, env: Env, code: string) {
  return redirect(`${appOrigin(req, env)}/settings?auth_error=${encodeURIComponent(code)}`, [clearOauthCookie(req)]);
}

// ---------------- users & accounts ----------------
interface AccountInput {
  provider: 'google' | 'discord';
  providerUserId: string;
  email?: string | null;
  name?: string | null;
  avatar?: string | null;
  scopes?: string | null;
  accessToken?: string | null;
  refreshToken?: string | null;
  expiresAt?: number | null;
  profile?: unknown;
}

/** Find the user for this account, link it to the signed-in user, or create a new user. */
async function upsertAccount(env: Env, linkUserId: string | null, a: AccountInput): Promise<string> {
  const t = now();
  const existing = await env.DB.prepare('SELECT user_id, refresh_token, scopes FROM accounts WHERE provider = ? AND provider_user_id = ?')
    .bind(a.provider, a.providerUserId)
    .first<{ user_id: string; refresh_token: string | null; scopes: string | null }>();
  let userId = existing?.user_id ?? linkUserId;
  if (existing && linkUserId && existing.user_id !== linkUserId) {
    throw new HttpError(409, 'account_in_use', 'That account is already linked to a different Tecat profile.');
  }
  if (!userId) {
    userId = crypto.randomUUID();
    await env.DB.prepare('INSERT INTO users (id, display_name, avatar, email, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(userId, a.name ?? null, a.avatar ?? null, a.email ?? null, t, t)
      .run();
  } else {
    // Keep the profile in sync with the provider (fill blanks only).
    await env.DB.prepare('UPDATE users SET display_name = COALESCE(display_name, ?), avatar = COALESCE(avatar, ?), email = COALESCE(email, ?), updated_at = ? WHERE id = ?')
      .bind(a.name ?? null, a.avatar ?? null, a.email ?? null, t, userId)
      .run();
  }
  if (!existing) {
    // A user has at most one account per provider: replace any older link.
    await env.DB.prepare('DELETE FROM accounts WHERE user_id = ? AND provider = ?').bind(userId, a.provider).run();
  }
  const access = a.accessToken ? await encrypt(env, a.accessToken) : null;
  const refresh = a.refreshToken ? await encrypt(env, a.refreshToken) : existing?.refresh_token ?? null;
  const scopes = mergeScopes(existing?.scopes ?? null, a.scopes ?? null);
  await env.DB.prepare(
    `INSERT INTO accounts (provider, provider_user_id, user_id, email, name, avatar, scopes, access_token, refresh_token, expires_at, profile, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(provider, provider_user_id) DO UPDATE SET email = excluded.email, name = excluded.name, avatar = excluded.avatar, scopes = excluded.scopes,
       access_token = excluded.access_token, refresh_token = excluded.refresh_token, expires_at = excluded.expires_at, profile = excluded.profile, updated_at = excluded.updated_at`,
  )
    .bind(a.provider, a.providerUserId, userId, a.email ?? null, a.name ?? null, a.avatar ?? null, scopes, access, refresh, a.expiresAt ?? null, JSON.stringify(a.profile ?? {}), t)
    .run();
  return userId;
}

function mergeScopes(a: string | null, b: string | null): string {
  return [...new Set(`${a ?? ''} ${b ?? ''}`.split(/\s+/).filter(Boolean))].join(' ');
}

async function finishLogin(req: Request, env: Env, st: StateRow, userId: string, provider: string): Promise<Response> {
  const cookies = [clearOauthCookie(req)];
  const signedIn = await currentUser(req, env);
  if (!signedIn || signedIn.id !== userId) cookies.push(await createSession(req, env, userId));
  const sep = st.return_to.includes('?') ? '&' : '?';
  return redirect(`${appOrigin(req, env)}${st.return_to}${sep}signed_in=${provider}`, cookies);
}

// ---------------- Google ----------------
export async function googleStart(req: Request, env: Env): Promise<Response> {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) throw new HttpError(503, 'google_not_configured', 'Google sign-in is not set up on this server yet.');
  const url = new URL(req.url);
  const wantYouTube = url.searchParams.get('youtube') === '1';
  const scopes = ['openid', 'email', 'profile', ...(wantYouTube ? [YT_SCOPE] : [])].join(' ');
  const verifier = randomToken(48);
  const nonce = randomToken(16);
  const { state, setCookie } = await saveState(req, env, 'google', { verifier, nonce, scopes });
  const auth = new URL(GOOGLE_AUTH);
  auth.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: `${appOrigin(req, env)}/api/auth/google/callback`,
    response_type: 'code',
    scope: scopes,
    state,
    nonce,
    code_challenge: await pkceChallenge(verifier),
    code_challenge_method: 'S256',
    access_type: 'offline', // refresh token so the library keeps syncing without signing in again
    include_granted_scopes: 'true',
    prompt: url.searchParams.get('prompt') === 'consent' ? 'consent' : 'select_account',
  }).toString();
  return redirect(auth.toString(), [setCookie]);
}

let jwksCache: { at: number; keys: JsonWebKey[] } | null = null;
async function googleKeys(): Promise<JsonWebKey[]> {
  if (jwksCache && now() - jwksCache.at < 3600_000) return jwksCache.keys;
  const res = await fetch(GOOGLE_JWKS);
  if (!res.ok) throw new HttpError(502, 'google_keys', 'Could not load Google signing keys.');
  const j = (await res.json()) as { keys: JsonWebKey[] };
  jwksCache = { at: now(), keys: j.keys };
  return j.keys;
}

/** Verify a Google ID token (RS256 signature, issuer, audience, expiry, nonce). */
export async function verifyGoogleIdToken(idToken: string, clientId: string, nonce: string | null, keys?: JsonWebKey[]): Promise<Record<string, any>> {
  const [h, p, s] = idToken.split('.');
  if (!h || !p || !s) throw new HttpError(401, 'bad_id_token');
  const header = JSON.parse(new TextDecoder().decode(fromB64url(h)));
  const payload = JSON.parse(new TextDecoder().decode(fromB64url(p)));
  if (header.alg !== 'RS256') throw new HttpError(401, 'bad_id_token', 'Unexpected algorithm.');
  const jwk = (keys ?? (await googleKeys())).find((k: any) => k.kid === header.kid);
  if (!jwk) throw new HttpError(401, 'bad_id_token', 'Unknown signing key.');
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, fromB64url(s), new TextEncoder().encode(`${h}.${p}`));
  if (!ok) throw new HttpError(401, 'bad_id_token', 'Bad signature.');
  if (payload.iss !== 'https://accounts.google.com' && payload.iss !== 'accounts.google.com') throw new HttpError(401, 'bad_id_token', 'Bad issuer.');
  if (payload.aud !== clientId) throw new HttpError(401, 'bad_id_token', 'Bad audience.');
  if (typeof payload.exp !== 'number' || payload.exp * 1000 < now() - 60_000) throw new HttpError(401, 'bad_id_token', 'Expired.');
  if (nonce && payload.nonce !== nonce) throw new HttpError(401, 'bad_id_token', 'Bad nonce.');
  return payload;
}

export async function googleCallback(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  if (url.searchParams.get('error')) return failRedirect(req, env, url.searchParams.get('error') === 'access_denied' ? 'google_cancelled' : 'google_error');
  let st: StateRow;
  try {
    st = await takeState(req, env, 'google');
  } catch {
    return failRedirect(req, env, 'expired');
  }
  const res = await fetch(GOOGLE_TOKEN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code: url.searchParams.get('code') ?? '',
      client_id: env.GOOGLE_CLIENT_ID!,
      client_secret: env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: `${appOrigin(req, env)}/api/auth/google/callback`,
      grant_type: 'authorization_code',
      code_verifier: st.verifier ?? '',
    }),
  });
  if (!res.ok) return failRedirect(req, env, 'google_token');
  const tok = (await res.json()) as { access_token: string; refresh_token?: string; expires_in: number; scope?: string; id_token?: string };
  if (!tok.id_token) return failRedirect(req, env, 'google_token');
  let claims: Record<string, any>;
  try {
    claims = await verifyGoogleIdToken(tok.id_token, env.GOOGLE_CLIENT_ID!, st.nonce);
  } catch {
    return failRedirect(req, env, 'google_verify');
  }
  try {
    const userId = await upsertAccount(env, st.link_user_id, {
      provider: 'google',
      providerUserId: String(claims.sub),
      email: claims.email_verified ? claims.email : null,
      name: claims.name ?? null,
      avatar: claims.picture ?? null,
      scopes: tok.scope ?? st.scopes,
      accessToken: tok.access_token,
      refreshToken: tok.refresh_token ?? null,
      expiresAt: now() + tok.expires_in * 1000,
      profile: { given_name: claims.given_name, locale: claims.locale },
    });
    return finishLogin(req, env, st, userId, 'google');
  } catch (e) {
    return failRedirect(req, env, e instanceof HttpError ? e.code : 'google_error');
  }
}

/** A valid Google access token for the user, refreshed server-side when needed. */
export async function googleAccessToken(env: Env, userId: string): Promise<{ token: string; scopes: string }> {
  const acc = await env.DB.prepare("SELECT provider_user_id, access_token, refresh_token, expires_at, scopes FROM accounts WHERE user_id = ? AND provider = 'google'")
    .bind(userId)
    .first<{ provider_user_id: string; access_token: string | null; refresh_token: string | null; expires_at: number | null; scopes: string | null }>();
  if (!acc) throw new HttpError(401, 'google_not_linked', 'Google is not connected.');
  const access = await decrypt(env, acc.access_token);
  if (access && (acc.expires_at ?? 0) > now() + 60_000) return { token: access, scopes: acc.scopes ?? '' };
  const refresh = await decrypt(env, acc.refresh_token);
  if (!refresh) throw new HttpError(401, 'reauth', 'Please continue with Google again.');
  const res = await fetch(GOOGLE_TOKEN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID!, client_secret: env.GOOGLE_CLIENT_SECRET!, refresh_token: refresh, grant_type: 'refresh_token' }),
  });
  if (!res.ok) {
    // Revoked by the user at myaccount.google.com, or expired: forget it.
    await env.DB.prepare("UPDATE accounts SET access_token = NULL, refresh_token = NULL WHERE user_id = ? AND provider = 'google'").bind(userId).run();
    throw new HttpError(401, 'reauth', 'Google access was revoked or expired. Please continue with Google again.');
  }
  const tok = (await res.json()) as { access_token: string; expires_in: number };
  await env.DB.prepare("UPDATE accounts SET access_token = ?, expires_at = ?, updated_at = ? WHERE user_id = ? AND provider = 'google'")
    .bind(await encrypt(env, tok.access_token), now() + tok.expires_in * 1000, now(), userId)
    .run();
  return { token: tok.access_token, scopes: acc.scopes ?? '' };
}

// ---------------- Discord ----------------
export async function discordStart(req: Request, env: Env): Promise<Response> {
  if (!env.DISCORD_CLIENT_ID || !env.DISCORD_CLIENT_SECRET) throw new HttpError(503, 'discord_not_configured', 'Discord sign-in is not set up on this server yet.');
  // Confidential client (secret stays on the server) + one-time state, as documented by Discord.
  const { state, setCookie } = await saveState(req, env, 'discord', { scopes: 'identify guilds' });
  const auth = new URL(DISCORD_AUTH);
  auth.search = new URLSearchParams({
    client_id: env.DISCORD_CLIENT_ID,
    redirect_uri: `${appOrigin(req, env)}/api/auth/discord/callback`,
    response_type: 'code',
    scope: 'identify guilds',
    state,
    prompt: 'consent',
  }).toString();
  return redirect(auth.toString(), [setCookie]);
}

export async function discordCallback(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  if (url.searchParams.get('error')) return failRedirect(req, env, 'discord_cancelled');
  let st: StateRow;
  try {
    st = await takeState(req, env, 'discord');
  } catch {
    return failRedirect(req, env, 'expired');
  }
  const res = await fetch(`${DISCORD_API}/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.DISCORD_CLIENT_ID!,
      client_secret: env.DISCORD_CLIENT_SECRET!,
      grant_type: 'authorization_code',
      code: url.searchParams.get('code') ?? '',
      redirect_uri: `${appOrigin(req, env)}/api/auth/discord/callback`,
    }),
  });
  if (!res.ok) return failRedirect(req, env, 'discord_token');
  const tok = (await res.json()) as { access_token: string; refresh_token?: string; expires_in: number; scope?: string };
  const me = await fetch(`${DISCORD_API}/users/@me`, { headers: { Authorization: `Bearer ${tok.access_token}` } });
  if (!me.ok) return failRedirect(req, env, 'discord_profile');
  const u = (await me.json()) as { id: string; username: string; global_name?: string | null; avatar?: string | null };
  try {
    const userId = await upsertAccount(env, st.link_user_id, {
      provider: 'discord',
      providerUserId: u.id,
      name: u.global_name || u.username,
      avatar: u.avatar ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=128` : null,
      scopes: tok.scope ?? 'identify guilds',
      accessToken: tok.access_token,
      refreshToken: tok.refresh_token ?? null,
      expiresAt: now() + tok.expires_in * 1000,
      profile: { id: u.id, username: u.username, global_name: u.global_name ?? null, avatar: u.avatar ?? null },
    });
    return finishLogin(req, env, st, userId, 'discord');
  } catch (e) {
    return failRedirect(req, env, e instanceof HttpError ? e.code : 'discord_error');
  }
}

async function discordAccessToken(env: Env, userId: string): Promise<string> {
  const acc = await env.DB.prepare("SELECT access_token, refresh_token, expires_at FROM accounts WHERE user_id = ? AND provider = 'discord'")
    .bind(userId)
    .first<{ access_token: string | null; refresh_token: string | null; expires_at: number | null }>();
  if (!acc) throw new HttpError(401, 'discord_not_linked', 'Discord is not connected.');
  const access = await decrypt(env, acc.access_token);
  if (access && (acc.expires_at ?? 0) > now() + 60_000) return access;
  const refresh = await decrypt(env, acc.refresh_token);
  if (!refresh) throw new HttpError(401, 'reauth', 'Please connect Discord again.');
  const res = await fetch(`${DISCORD_API}/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID!, client_secret: env.DISCORD_CLIENT_SECRET!, grant_type: 'refresh_token', refresh_token: refresh }),
  });
  if (!res.ok) throw new HttpError(401, 'reauth', 'Discord access expired. Please connect Discord again.');
  const tok = (await res.json()) as { access_token: string; refresh_token?: string; expires_in: number };
  await env.DB.prepare("UPDATE accounts SET access_token = ?, refresh_token = COALESCE(?, refresh_token), expires_at = ?, updated_at = ? WHERE user_id = ? AND provider = 'discord'")
    .bind(await encrypt(env, tok.access_token), tok.refresh_token ? await encrypt(env, tok.refresh_token) : null, now() + tok.expires_in * 1000, now(), userId)
    .run();
  return tok.access_token;
}

export async function discordGuilds(req: Request, env: Env): Promise<Response> {
  const user = await requireUser(req, env);
  const token = await discordAccessToken(env, user.id);
  const res = await fetch(`${DISCORD_API}/users/@me/guilds`, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 429) throw new HttpError(429, 'rate_limited', 'Discord is busy — try again in a moment.');
  if (!res.ok) throw new HttpError(502, 'discord_error', `Discord answered ${res.status}.`);
  const guilds = (await res.json()) as { id: string; name: string; icon: string | null; owner: boolean }[];
  return json(guilds.map((g) => ({ id: g.id, name: g.name, icon: g.icon, owner: g.owner })));
}

// ---------------- profile / disconnect / delete ----------------
export async function me(req: Request, env: Env): Promise<Response> {
  const configured = { google: !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.TOKEN_KEY), discord: !!(env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET && env.TOKEN_KEY) };
  const user = await currentUser(req, env);
  if (!user) return json({ server: 'tecat', user: null, accounts: {}, configured });
  const { results } = await env.DB.prepare('SELECT provider, provider_user_id, email, name, avatar, scopes, profile, refresh_token IS NOT NULL AS has_refresh FROM accounts WHERE user_id = ?')
    .bind(user.id)
    .all<{ provider: string; provider_user_id: string; email: string | null; name: string | null; avatar: string | null; scopes: string | null; profile: string | null; has_refresh: number }>();
  const accounts: Record<string, unknown> = {};
  for (const a of results) {
    const scopes = (a.scopes ?? '').split(' ');
    accounts[a.provider] = a.provider === 'google'
      ? { name: a.name, email: a.email, avatar: a.avatar, youtube: scopes.includes(YT_SCOPE), offline: !!a.has_refresh }
      : { ...(JSON.parse(a.profile ?? '{}') as object), name: a.name, avatar: a.avatar };
  }
  return json({ server: 'tecat', user: { id: user.id, name: user.display_name, avatar: user.avatar, email: user.email }, accounts, configured });
}

async function revoke(env: Env, userId: string, provider: string) {
  const acc = await env.DB.prepare('SELECT access_token, refresh_token FROM accounts WHERE user_id = ? AND provider = ?').bind(userId, provider).first<{ access_token: string | null; refresh_token: string | null }>();
  if (!acc) return;
  const token = (await decrypt(env, acc.refresh_token)) ?? (await decrypt(env, acc.access_token));
  if (!token) return;
  try {
    if (provider === 'google') await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
    else
      await fetch(`${DISCORD_API}/oauth2/token/revoke`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token, client_id: env.DISCORD_CLIENT_ID ?? '', client_secret: env.DISCORD_CLIENT_SECRET ?? '' }),
      });
  } catch {
    /* local deletion still happens */
  }
}

async function deleteUser(env: Env, userId: string) {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM accounts WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM user_data WHERE user_id = ?').bind(userId),
    env.DB.prepare('DELETE FROM users WHERE id = ?').bind(userId),
  ]);
}

/** Disconnect one provider. If it was the last one, the whole Tecat profile is deleted. */
export async function disconnect(req: Request, env: Env, provider: string): Promise<Response> {
  if (provider !== 'google' && provider !== 'discord') throw new HttpError(404, 'unknown_provider');
  const user = await requireUser(req, env);
  await revoke(env, user.id, provider);
  await env.DB.prepare('DELETE FROM accounts WHERE user_id = ? AND provider = ?').bind(user.id, provider).run();
  const left = await env.DB.prepare('SELECT COUNT(*) AS n FROM accounts WHERE user_id = ?').bind(user.id).first<{ n: number }>();
  if (!left?.n) {
    await deleteUser(env, user.id);
    return json({ ok: true, deleted: true }, 200, { 'Set-Cookie': cookie(req, sessionCookieName(req), '', 0) });
  }
  return json({ ok: true, deleted: false });
}

export async function deleteAccount(req: Request, env: Env): Promise<Response> {
  const user = await requireUser(req, env);
  await revoke(env, user.id, 'google');
  await revoke(env, user.id, 'discord');
  await deleteUser(env, user.id);
  return json({ ok: true }, 200, { 'Set-Cookie': cookie(req, sessionCookieName(req), '', 0) });
}

export async function updateProfile(req: Request, env: Env): Promise<Response> {
  const user = await requireUser(req, env);
  const body = (await req.json().catch(() => ({}))) as { name?: unknown };
  const name = typeof body.name === 'string' ? body.name.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 40) : null;
  await env.DB.prepare('UPDATE users SET display_name = ?, updated_at = ? WHERE id = ?').bind(name || null, now(), user.id).run();
  return json({ ok: true });
}
