// Accounts, powered by Better Auth (https://github.com/better-auth/better-auth, MIT),
// self-hosted in this Worker with its tables in our own D1 database.
//
// Signing in and reading a library are two different things here:
//   google, discord            → who you are (basic identity scopes only)
//   youtube, discord-servers   → optional permissions, linked later from Settings
// Tecat never sees passwords, and keeps no tokens from sign-in at all.
import { betterAuth } from 'better-auth';
import { genericOAuth } from 'better-auth/plugins/generic-oauth';
import { type Env, HttpError, json, appOrigin, now } from './lib';

export const YT_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';
const DISCORD_API = 'https://discord.com/api/v10';
const DAY = 86400;

/** Accounts that can sign you in, and the permission each one may carry. */
const LOGINS = ['google', 'discord'] as const;
type Login = (typeof LOGINS)[number];
type Grant = 'youtube' | 'discord-servers';
const GRANT_OF: Record<Login, Grant> = { google: 'youtube', discord: 'discord-servers' };

const has = {
  google: (env: Env) => !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.BETTER_AUTH_SECRET),
  discord: (env: Env) => !!(env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET && env.BETTER_AUTH_SECRET),
};
export const configured = (env: Env) => ({ google: has.google(env), discord: has.discord(env) });

/** The payload of a JWT received directly from Google over TLS (no signature check needed, per OpenID Connect 3.1.3.7). */
function claims(idToken: string | undefined): Record<string, any> | null {
  try {
    const p = idToken!.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(p), (c) => c.charCodeAt(0))));
  } catch {
    return null;
  }
}

function build(env: Env, origin: string) {
  // Sign-in only proves who you are, so its tokens are thrown away. Permission tokens are kept (encrypted).
  const noLoginTokens = (providerId: string | undefined) =>
    LOGINS.includes(providerId as Login) ? { accessToken: null, refreshToken: null, idToken: null, accessTokenExpiresAt: null, refreshTokenExpiresAt: null } : { idToken: null };

  return betterAuth({
    appName: 'Tecat',
    baseURL: origin,
    basePath: '/api/auth',
    secret: env.BETTER_AUTH_SECRET,
    database: env.DB,
    trustedOrigins: [origin],
    telemetry: { enabled: false },
    logger: { level: 'error' },
    // Failed redirects come back to the app, which explains them (see AUTH_ERRORS in src/core/server.ts).
    onAPIError: { errorURL: `${origin}/settings?auth_error=1` },

    socialProviders: {
      ...(has.google(env) && {
        google: {
          clientId: env.GOOGLE_CLIENT_ID!,
          clientSecret: env.GOOGLE_CLIENT_SECRET!,
          // openid + email + profile. Never folds in permissions granted elsewhere.
          includeGrantedScopes: false,
          prompt: 'select_account' as const,
          getAccountFields: (_t, u) => ({ name: u.name ?? null, email: u.email ?? null, avatar: u.image ?? null }),
        },
      }),
      ...(has.discord(env) && {
        discord: {
          clientId: env.DISCORD_CLIENT_ID!,
          clientSecret: env.DISCORD_CLIENT_SECRET!,
          // identify + email. Discord accounts made with a phone number have no email: use a placeholder that can never receive mail.
          mapProfileToUser: (p: any) => (p.email ? {} : { email: `${p.id}@discord.invalid`, emailVerified: false }),
          // Keep Discord's avatar id (from …/avatars/<user>/<id>.png), which the app builds image links from.
          getAccountFields: (_t, u) => ({ name: u.name ?? null, avatar: /\/avatars\/\d+\/(\w+)\./.exec(u.image ?? '')?.[1] ?? null }),
        },
      }),
    },

    plugins: [
      genericOAuth({
        config: [
          ...(has.google(env)
            ? [
                {
                  providerId: 'youtube',
                  name: 'YouTube library',
                  clientId: env.GOOGLE_CLIENT_ID!,
                  clientSecret: env.GOOGLE_CLIENT_SECRET!,
                  authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
                  tokenUrl: 'https://oauth2.googleapis.com/token',
                  scopes: ['openid', YT_SCOPE],
                  accessType: 'offline', // refresh token, so the library keeps loading later
                  prompt: 'select_account consent' as const,
                  disableSignUp: true,
                  getUserInfo: async (t: { idToken?: string }) => {
                    const c = claims(t.idToken);
                    return c?.sub ? { id: String(c.sub), name: 'YouTube library', emailVerified: false } : null;
                  },
                },
              ]
            : []),
          ...(has.discord(env)
            ? [
                {
                  providerId: 'discord-servers',
                  name: 'Discord server list',
                  clientId: env.DISCORD_CLIENT_ID!,
                  clientSecret: env.DISCORD_CLIENT_SECRET!,
                  authorizationUrl: 'https://discord.com/oauth2/authorize',
                  tokenUrl: `${DISCORD_API}/oauth2/token`,
                  scopes: ['identify', 'guilds'],
                  prompt: 'consent' as const,
                  disableSignUp: true,
                  getUserInfo: async (t: { accessToken?: string }) => {
                    const r = await fetch(`${DISCORD_API}/users/@me`, { headers: { Authorization: `Bearer ${t.accessToken}` } });
                    if (!r.ok) return null;
                    const u = (await r.json()) as { id: string; username: string };
                    return { id: u.id, name: u.username, emailVerified: false };
                  },
                },
              ]
            : []),
        ],
      }),
    ],

    account: {
      encryptOAuthTokens: true,
      updateAccountOnSignIn: false,
      storeStateStrategy: 'database',
      additionalFields: {
        name: { type: 'string', required: false },
        email: { type: 'string', required: false },
        avatar: { type: 'string', required: false },
      },
      accountLinking: {
        enabled: true,
        allowDifferentEmails: true, // Google and Discord often use different addresses
        // Only ever linked by someone already signed in (they can't sign up or sign in).
        // google/discord are left out on purpose: those need a verified email.
        trustedProviders: ['youtube', 'discord-servers'],
      },
    },
    databaseHooks: {
      account: {
        create: { before: async (a) => ({ data: { ...a, ...noLoginTokens(a.providerId) } }) },
        update: { before: async (a) => ({ data: { ...a, ...noLoginTokens(a.providerId) } }) },
      },
    },

    session: { expiresIn: 30 * DAY, updateAge: DAY, freshAge: DAY },
    user: { deleteUser: { enabled: true } },
    rateLimit: {
      enabled: true,
      storage: 'database',
      window: 60,
      max: 60,
      customRules: { '/sign-in/social': { window: 60, max: 15 }, '/link-social': { window: 60, max: 15 } },
    },
    advanced: {
      cookiePrefix: 'tecat',
      useSecureCookies: origin.startsWith('https://'),
      ipAddress: { ipAddressHeaders: ['x-vercel-forwarded-for', 'cf-connecting-ip'] },
    },
    // Tecat's own routes below cover these, with token revocation and safety checks.
    disabledPaths: ['/unlink-account', '/delete-user', '/get-access-token', '/refresh-token', '/account-info', '/update-user', '/update-session', '/change-email', '/verify-email', '/send-verification-email'],
  });
}

type Auth = ReturnType<typeof build>;
let cache: { env: Env; origin: string; auth: Auth } | null = null;
function auth(req: Request, env: Env): Auth {
  if (!env.BETTER_AUTH_SECRET) throw new HttpError(503, 'server_misconfigured', 'Sign-in is not set up on this server yet.');
  const origin = appOrigin(req, env);
  if (cache?.env !== env || cache.origin !== origin) cache = { env, origin, auth: build(env, origin) };
  return cache.auth;
}

/** Everything under /api/auth/* (sign-in, callbacks, sign-out, sessions). */
export const authHandler = (req: Request, env: Env): Promise<Response> => auth(req, env).handler(req);

// ---------------- sessions ----------------
export interface SessionUser {
  id: string;
  name: string;
  email: string;
  image?: string | null;
}

async function session(req: Request, env: Env): Promise<{ user: SessionUser | null; cookies: string[] }> {
  if (!env.BETTER_AUTH_SECRET || !req.headers.get('Cookie')) return { user: null, cookies: [] };
  const r = await auth(req, env).api.getSession({ headers: req.headers, returnHeaders: true });
  return { user: (r.response?.user as SessionUser | undefined) ?? null, cookies: r.headers.getSetCookie() };
}

export async function requireUser(req: Request, env: Env): Promise<SessionUser> {
  const { user } = await session(req, env);
  if (!user) throw new HttpError(401, 'signed_out', 'Please sign in.');
  return user;
}

// ---------------- linked accounts ----------------
interface AccountRow {
  id: string;
  providerId: string;
  accountId: string;
  scope: string | null;
  name: string | null;
  email: string | null;
  avatar: string | null;
}
async function accountsOf(env: Env, userId: string): Promise<AccountRow[]> {
  const r = await env.DB.prepare('SELECT id, providerId, accountId, scope, name, email, avatar FROM account WHERE userId = ? ORDER BY createdAt').bind(userId).all<AccountRow>();
  return r.results;
}
const scopesOf = (a: AccountRow | undefined) => (a?.scope ?? '').split(/[\s,]+/);

const REAUTH: Record<Grant, string> = {
  youtube: 'YouTube access expired or was removed. Connect your YouTube Music library again.',
  'discord-servers': 'Discord access expired or was removed. Allow the server list again.',
};

/** A valid token for an optional permission, refreshed by Better Auth when needed. Stays on the server. */
export async function grantToken(req: Request, env: Env, grant: Grant): Promise<string> {
  const user = await requireUser(req, env);
  const acc = (await accountsOf(env, user.id)).find((a) => a.providerId === grant);
  const scope = grant === 'youtube' ? YT_SCOPE : 'guilds';
  if (!scopesOf(acc).includes(scope))
    throw grant === 'youtube' ? new HttpError(403, 'youtube_not_granted', 'Connect your YouTube Music library first.') : new HttpError(403, 'servers_not_granted', 'Allow Tecat to see your server list first.');
  let token: string | undefined;
  try {
    token = (await auth(req, env).api.getAccessToken({ body: { accountId: acc!.id }, headers: req.headers })).accessToken;
  } catch {
    token = undefined;
  }
  if (!token) throw new HttpError(401, 'reauth', REAUTH[grant]);
  return token;
}

export async function discordGuilds(req: Request, env: Env): Promise<Response> {
  const token = await grantToken(req, env, 'discord-servers');
  const res = await fetch(`${DISCORD_API}/users/@me/guilds`, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 401) throw new HttpError(401, 'reauth', REAUTH['discord-servers']);
  if (res.status === 429) throw new HttpError(429, 'rate_limited', 'Discord is busy — try again in a moment.');
  if (!res.ok) throw new HttpError(502, 'discord_error', `Discord answered ${res.status}.`);
  const guilds = (await res.json()) as { id: string; name: string; icon: string | null; owner: boolean }[];
  return json(guilds.map((g) => ({ id: g.id, name: g.name, icon: g.icon, owner: g.owner })));
}

/** The signed-in profile, its linked accounts, and where listening rooms connect. */
export async function me(req: Request, env: Env): Promise<Response> {
  // Room WebSockets go straight to this Worker (the website's proxy only carries normal requests).
  const url = new URL(req.url);
  const base = { server: 'tecat', configured: configured(env), rooms: `${url.protocol === 'https:' ? 'wss' : 'ws'}://${url.host}/api/rooms/ws` };
  const { user, cookies } = await session(req, env);
  const reply = (data: unknown) => {
    const res = json(data);
    for (const c of cookies) res.headers.append('Set-Cookie', c); // sliding 30-day session
    return res;
  };
  if (!user) return reply({ ...base, user: null, accounts: {} });
  const rows = await accountsOf(env, user.id);
  const find = (p: string) => rows.find((a) => a.providerId === p);
  const g = find('google');
  const d = find('discord');
  const accounts = {
    ...(g && { google: { name: g.name, email: g.email, avatar: g.avatar } }),
    ...(d && { discord: { id: d.accountId, username: d.name ?? '', global_name: d.name, avatar: d.avatar, name: d.name } }),
  };
  return reply({
    ...base,
    user: { id: user.id, name: user.name || null, avatar: user.image ?? null, email: user.email.endsWith('.invalid') ? null : user.email },
    accounts,
    youtube: scopesOf(find('youtube')).includes(YT_SCOPE),
    discordServers: scopesOf(find('discord-servers')).includes('guilds'),
  });
}

/** Tell Google/Discord to cancel a permission's tokens (best effort; our copy is deleted either way). */
async function revoke(req: Request, env: Env, acc: AccountRow | undefined) {
  if (!acc || LOGINS.includes(acc.providerId as Login)) return;
  try {
    const { accessToken } = await auth(req, env).api.getAccessToken({ body: { accountId: acc.id }, headers: req.headers });
    if (!accessToken) return;
    const google = acc.providerId === 'youtube';
    const body = new URLSearchParams({ token: accessToken, ...(!google && { client_id: env.DISCORD_CLIENT_ID ?? '', client_secret: env.DISCORD_CLIENT_SECRET ?? '' }) });
    await fetch(google ? 'https://oauth2.googleapis.com/revoke' : `${DISCORD_API}/oauth2/token/revoke`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  } catch {
    /* already revoked or offline */
  }
}

/** Unlink a sign-in account (with its permission), or just one permission. */
export async function disconnect(req: Request, env: Env, provider: string): Promise<Response> {
  const user = await requireUser(req, env);
  const rows = await accountsOf(env, user.id);
  const login = LOGINS.find((l) => l === provider);
  if (login && !rows.some((a) => LOGINS.includes(a.providerId as Login) && a.providerId !== login))
    throw new HttpError(409, 'last_account', 'This is your only way to sign in. Link another account first, or delete your Tecat account.');
  const targets = rows.filter((a) => a.providerId === provider || (login && a.providerId === GRANT_OF[login]));
  for (const a of targets) {
    await revoke(req, env, a);
    await env.DB.prepare('DELETE FROM account WHERE id = ? AND userId = ?').bind(a.id, user.id).run();
  }
  return json({ ok: true });
}

/** Permanently delete the profile, its sessions, linked accounts and synced library. */
export async function deleteAccount(req: Request, env: Env): Promise<Response> {
  const user = await requireUser(req, env);
  for (const a of await accountsOf(env, user.id)) await revoke(req, env, a);
  // Better Auth requires a sign-in from the last 24 hours for this.
  const res = await auth(req, env).api.deleteUser({ body: {}, headers: req.headers, asResponse: true });
  if (!res.ok) throw new HttpError(403, 'sign_in_again', 'For your safety, sign out and sign in again, then delete your account.');
  await env.DB.prepare('DELETE FROM user_data WHERE user_id = ?').bind(user.id).run();
  const out = json({ ok: true });
  for (const c of res.headers.getSetCookie()) out.headers.append('Set-Cookie', c);
  return out;
}

/** Sign out every other device. */
export async function signOutOthers(req: Request, env: Env): Promise<Response> {
  await requireUser(req, env);
  await auth(req, env).api.revokeOtherSessions({ headers: req.headers });
  return json({ ok: true });
}

/** Daily clean-up of expired sessions, sign-in attempts and rate-limit counters. */
export function cleanupStatements(env: Env): D1PreparedStatement[] {
  const iso = new Date(now()).toISOString();
  return [
    env.DB.prepare('DELETE FROM session WHERE expiresAt < ?').bind(iso),
    env.DB.prepare('DELETE FROM verification WHERE expiresAt < ?').bind(iso),
    env.DB.prepare('DELETE FROM rateLimit WHERE lastRequest < ?').bind(now() - DAY * 1000),
  ];
}
