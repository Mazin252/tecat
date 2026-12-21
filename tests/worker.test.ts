// Integration tests for the Tecat Worker in Cloudflare's real runtime (workerd via
// Miniflare) with a real D1 database and Durable Object. Google and Discord are
// simulated by intercepting the Worker's outbound requests. Sign-in itself is
// Better Auth, so these tests cover how Tecat configures and uses it.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createHash, generateKeyPairSync, createSign, randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

const root = join(__dirname, '..');
const ORIGIN = 'http://localhost:8787';
const GOOGLE_ID = '1234-test.apps.googleusercontent.com';
const YT = 'https://www.googleapis.com/auth/youtube.readonly';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...(publicKey.export({ format: 'jwk' }) as object), kid: 'test-kid', alg: 'RS256', use: 'sig' };
const b64u = (b: Buffer | string) => Buffer.from(b).toString('base64url');
function signIdToken(claims: Record<string, unknown>, key = privateKey) {
  const h = b64u(JSON.stringify({ alg: 'RS256', kid: 'test-kid', typ: 'JWT' }));
  const p = b64u(JSON.stringify(claims));
  const s = createSign('RSA-SHA256').update(`${h}.${p}`).sign(key);
  return `${h}.${p}.${b64u(s)}`;
}

// What the fake providers saw / will answer
const fake = {
  googleSub: 'google-user-1',
  lastChallenge: '',
  refreshCalls: 0,
  revoked: [] as string[],
  discordEmail: 'nelly@example.com' as string | null,
  grantYouTube: true,
  lastScope: '',
  ytAuth: '' as string | null,
};

let mf: Miniflare;

async function outbound(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const j = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });
  if (url.href === 'https://www.googleapis.com/oauth2/v3/certs') return j({ keys: [jwk] });
  if (url.href === 'https://oauth2.googleapis.com/token') {
    const body = new URLSearchParams(await req.text());
    if (body.get('grant_type') === 'refresh_token') {
      fake.refreshCalls++;
      return body.get('refresh_token') === 'g-refresh' ? j({ access_token: 'g-access-2', expires_in: 3600 }) : j({ error: 'invalid_grant' }, 400);
    }
    // PKCE: the verifier must match the challenge sent to the auth URL.
    const v = body.get('code_verifier') ?? '';
    if (createHash('sha256').update(v).digest('base64url') !== fake.lastChallenge) return j({ error: 'invalid_grant' }, 400);
    if (body.get('client_secret') !== 'g-secret') return j({ error: 'invalid_client' }, 401);
    const id_token = signIdToken({
      iss: 'https://accounts.google.com',
      aud: GOOGLE_ID,
      sub: fake.googleSub,
      email: `${fake.googleSub}@gmail.com`,
      email_verified: true,
      name: 'Test Listener',
      picture: 'https://lh3.googleusercontent.com/a/test',
      exp: Math.floor(Date.now() / 1000) + 3600,
      iat: Math.floor(Date.now() / 1000),
    });
    // Google only returns what was asked for and ticked.
    const scope = fake.lastScope.split(' ').filter((x) => x !== YT || fake.grantYouTube).join(' ');
    const lib = fake.lastScope.includes(YT);
    return j({ access_token: lib ? 'g-access-1' : 'g-identity-token', ...(lib && { refresh_token: 'g-refresh' }), expires_in: 3600, scope, id_token, token_type: 'Bearer' });
  }
  if (url.hostname === 'oauth2.googleapis.com' && url.pathname === '/revoke') return fake.revoked.push(new URLSearchParams(await req.text()).get('token')!), j({});
  if (url.origin === 'https://www.googleapis.com' && url.pathname.startsWith('/youtube/v3/')) {
    fake.ytAuth = req.headers.get('Authorization');
    return j({ items: [{ id: 'PL1', snippet: { title: 'My playlist' } }], path: url.pathname, mine: url.searchParams.get('mine'), hasKey: url.searchParams.has('key') });
  }
  if (url.href === 'https://discord.com/api/v10/oauth2/token' || url.href === 'https://discord.com/api/oauth2/token') {
    const body = new URLSearchParams(await req.text());
    return body.get('client_secret') === 'd-secret' ? j({ access_token: 'd-access', refresh_token: 'd-refresh', expires_in: 604800, scope: fake.lastScope }) : j({ error: 'invalid_client' }, 401);
  }
  if (/^https:\/\/discord\.com\/api\/(v10\/)?users\/(@|%40)me$/.test(url.href)) return j({ id: '80351110224678912', username: 'nelly', global_name: 'Nelly', avatar: 'a1b2c3', discriminator: '0', email: fake.discordEmail, verified: !!fake.discordEmail });
  if (url.href === 'https://discord.com/api/v10/users/@me/guilds') return j([{ id: '1', name: 'Music Club', icon: null, owner: true, permissions: '0' }]);
  if (url.href === 'https://discord.com/api/v10/oauth2/token/revoke') return fake.revoked.push(new URLSearchParams(await req.text()).get('token')!), j({});
  return new Response(`unexpected outbound ${req.method} ${url.href}`, { status: 599 });
}

let visitors = 0;
class Browser {
  cookies = new Map<string, string>();
  ip = `203.0.113.${++visitors}`;
  async fetch(path: string, init: RequestInit & { csrf?: boolean } = {}) {
    const headers = new Headers(init.headers);
    if (this.cookies.size) headers.set('Cookie', [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '));
    headers.set('X-Vercel-Forwarded-For', this.ip);
    if (init.body) headers.set('Content-Type', 'application/json');
    if (init.csrf) {
      headers.set('X-Tecat-Csrf', '1');
      headers.set('Origin', ORIGIN);
    }
    const res = await mf.dispatchFetch(`${ORIGIN}${path}`, { ...init, headers, redirect: 'manual' } as any);
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [pair, ...attrs] = c.split(';');
      const i = pair.indexOf('=');
      const name = pair.slice(0, i);
      const value = pair.slice(i + 1);
      if (attrs.some((a) => /max-age=0/i.test(a.trim())) || !value) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return res;
  }
  /** Start a sign-in (or link a permission) and return the provider page it leads to. */
  async start(provider: string, returnTo = '/settings', link = false) {
    const res = await this.fetch(link ? '/api/auth/link-social' : '/api/auth/sign-in/social', { method: 'POST', csrf: true, body: JSON.stringify({ provider, callbackURL: returnTo, errorCallbackURL: '/settings', disableRedirect: true }) });
    const j = (await res.json()) as any;
    if (!j.url) return { res, j, auth: null as unknown as URL };
    const auth = new URL(j.url);
    fake.lastChallenge = auth.searchParams.get('code_challenge') ?? '';
    fake.lastScope = auth.searchParams.get('scope') ?? '';
    return { res, j, auth };
  }
  /** The whole round trip: Tecat → provider → back to Tecat. */
  async login(provider = 'google', returnTo = '/settings', link = false) {
    const { auth, res } = await this.start(provider, returnTo, link);
    const cb = await this.fetch(`/api/auth/callback/${provider}?state=${auth.searchParams.get('state')}&code=abc`);
    return { res, auth, cb };
  }
  me = async () => (await (await this.fetch('/api/me')).json()) as any;
}

beforeAll(async () => {
  execSync('npx wrangler deploy --dry-run --outdir .wrangler-test', { cwd: root, stdio: 'ignore', env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
  mf = new Miniflare(
    convertV4MiniflareOptions({
      name: 'tecat',
      modules: true,
      scriptPath: join(root, '.wrangler-test', 'index.js'),
      compatibilityDate: '2026-12-01',
      compatibilityFlags: ['nodejs_compat'],
      d1Databases: { DB: 'test-db' },
      durableObjects: { ROOMS: 'RoomRelay' },
      bindings: {
        GOOGLE_CLIENT_ID: GOOGLE_ID,
        GOOGLE_CLIENT_SECRET: 'g-secret',
        DISCORD_CLIENT_ID: '1111',
        DISCORD_CLIENT_SECRET: 'd-secret',
        BETTER_AUTH_SECRET: randomBytes(32).toString('base64'),
      },
      outboundService: outbound as any,
    } as any),
  );
  const db = await mf.getD1Database('DB');
  const sql = readFileSync(join(root, 'migrations', '0001_init.sql'), 'utf8').replace(/--.*$/gm, '');
  for (const stmt of sql.split(';').map((s) => s.trim()).filter(Boolean)) await db.prepare(stmt).run();
}, 120_000);

afterAll(async () => {
  await mf?.dispose();
});

const row = async (sql: string, ...args: unknown[]) => (await (await mf.getD1Database('DB')).prepare(sql).bind(...args).first()) as any;

describe('Tecat Worker (real runtime, simulated Google/Discord)', () => {
  it('health check reports the database and configuration', async () => {
    const res = await mf.dispatchFetch(`${ORIGIN}/api/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, db: true, config: { google: true, discord: true, secret: true } });
    expect(res.headers.get('Strict-Transport-Security')).toContain('max-age');
  });

  it('signed-out visitors get an empty profile and API calls are refused', async () => {
    const b = new Browser();
    expect(await b.me()).toMatchObject({ server: 'tecat', user: null, configured: { google: true }, rooms: 'ws://localhost:8787/api/rooms/ws' });
    expect((await b.fetch('/api/sync')).status).toBe(401);
    expect((await b.fetch('/api/youtube/playlists?mine=true')).status).toBe(401);
  });

  it('Google sign-in asks only who you are, never for YouTube', async () => {
    const { auth } = await new Browser().start('google');
    expect(auth.origin + auth.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(auth.searchParams.get('scope')!.split(' ').sort()).toEqual(['email', 'openid', 'profile']);
    expect(auth.searchParams.get('include_granted_scopes')).toBeNull();
    expect(auth.searchParams.get('access_type')).toBeNull();
    expect(auth.searchParams.get('prompt')).toBe('select_account');
    expect(auth.searchParams.get('code_challenge_method')).toBe('S256');
    expect(auth.searchParams.get('redirect_uri')).toBe(`${ORIGIN}/api/auth/callback/google`);
  });

  it('anyone can register with Google; the session lasts 30 days and no login token is kept', async () => {
    const b = new Browser();
    const { cb } = await b.login('google', '/library?tab=youtube&signed_in=google');
    expect(cb.status).toBe(302);
    expect(new URL(cb.headers.get('Location')!, ORIGIN).href).toBe(`${ORIGIN}/library?tab=youtube&signed_in=google`);
    const cookie = (cb.headers.getSetCookie?.() ?? []).find((c) => c.startsWith('tecat.session_token='))!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Max-Age=2592000/i);
    const me = await b.me();
    expect(me.user).toMatchObject({ name: 'Test Listener', email: 'google-user-1@gmail.com' });
    expect(me).toMatchObject({ youtube: false, accounts: { google: { email: 'google-user-1@gmail.com' } } });
    const acc = await row("SELECT * FROM account WHERE providerId = 'google'");
    expect([acc.accessToken, acc.refreshToken, acc.idToken]).toEqual([null, null, null]);
  });

  it('signing in again restores the same profile', async () => {
    const [a, b] = [new Browser(), new Browser()];
    await a.login();
    await b.login();
    expect((await b.me()).user.id).toBe((await a.me()).user.id);
  });

  it('rejects a replayed, borrowed or cancelled sign-in', async () => {
    const b = new Browser();
    const { auth } = await b.login();
    const replay = await b.fetch(`/api/auth/callback/google?state=${auth.searchParams.get('state')}&code=abc`);
    expect(replay.headers.get('Location')).toMatch(/\/settings\?.*error=/);
    // a sign-in started in another browser
    const other = new Browser();
    const st = (await b.start('google')).auth.searchParams.get('state');
    expect((await other.fetch(`/api/auth/callback/google?state=${st}&code=abc`)).headers.get('Location')).toMatch(/error=/);
    expect((await other.me()).user).toBeNull();
    const again = (await b.start('google')).auth.searchParams.get('state');
    expect((await b.fetch(`/api/auth/callback/google?state=${again}&error=access_denied`)).headers.get('Location')).toContain('error=access_denied');
  });

  it('only sends people back to Tecat after sign-in (no open redirect)', async () => {
    const r = await new Browser().start('google', 'https://evil.example/steal');
    expect(r.res.status).toBe(403);
    expect(r.auth).toBeNull();
  });

  it('limits repeated sign-in attempts per visitor, not for everyone', async () => {
    const b = new Browser();
    const codes: number[] = [];
    for (let i = 0; i < 18; i++) codes.push((await b.start('google')).res.status);
    expect(codes[0]).toBe(200);
    expect(codes.at(-1)).toBe(429);
    expect((await new Browser().start('google')).res.status).toBe(200);
  });

  it('YouTube access is a separate, optional permission stored encrypted', async () => {
    const b = new Browser();
    expect((await b.start('youtube', '/library', true)).res.status).toBe(401); // must be signed in first
    await b.login();
    expect((await b.fetch('/api/youtube/playlists?mine=true')).status).toBe(403);
    const { auth } = await b.login('youtube', '/library', true);
    expect(auth.searchParams.get('scope')!.split(' ').sort()).toEqual([YT, 'openid'].sort());
    expect(auth.searchParams.get('access_type')).toBe('offline');
    expect((await b.me()).youtube).toBe(true);
    const acc = await row("SELECT accessToken, refreshToken FROM account WHERE providerId = 'youtube'");
    expect(acc.accessToken).toBeTruthy();
    expect(JSON.stringify(acc)).not.toMatch(/g-access|g-refresh/);
  });

  it('reads the library with the server-side token and refreshes it when expired', async () => {
    const b = new Browser();
    await b.login();
    await b.login('youtube', '/library', true);
    const r1 = (await (await b.fetch('/api/youtube/playlists?part=snippet&mine=true&key=leak')).json()) as any;
    expect(r1).toMatchObject({ path: '/youtube/v3/playlists', mine: 'true', hasKey: false });
    expect(fake.ytAuth).toBe('Bearer g-access-1');
    expect((await b.fetch('/api/youtube/comments')).status).toBe(404);
    await (await mf.getD1Database('DB')).prepare("UPDATE account SET accessTokenExpiresAt = '2020-01-01T00:00:00.000Z' WHERE providerId = 'youtube'").run();
    const before = fake.refreshCalls;
    await b.fetch('/api/youtube/videos?myRating=like');
    expect(fake.refreshCalls).toBe(before + 1);
    expect(fake.ytAuth).toBe('Bearer g-access-2');
  });

  it('turning off YouTube access revokes it and keeps you signed in', async () => {
    const b = new Browser();
    await b.login();
    fake.revoked = [];
    expect((await b.fetch('/api/accounts/youtube/disconnect', { method: 'POST', csrf: true })).status).toBe(200);
    expect(fake.revoked).toHaveLength(1);
    expect(await b.me()).toMatchObject({ youtube: false, user: { name: 'Test Listener' } });
    // un-ticking the box on Google's page means no access
    fake.grantYouTube = false;
    await b.login('youtube', '/library', true);
    fake.grantYouTube = true;
    expect((await b.me()).youtube).toBe(false);
    expect((await b.fetch('/api/youtube/playlists?mine=true')).status).toBe(403);
  });

  it('a permission can never be used to sign in', async () => {
    const b = new Browser();
    const { auth } = await b.start('youtube');
    if (auth) await b.fetch(`/api/auth/callback/youtube?state=${auth.searchParams.get('state')}&code=abc`);
    expect((await b.me()).user).toBeNull();
  });

  it('blocks cross-site state changes (CSRF) and internal account routes', async () => {
    const b = new Browser();
    await b.login();
    expect((await b.fetch('/api/auth/sign-out', { method: 'POST' })).status).toBe(403);
    expect((await b.fetch('/api/auth/sign-out', { method: 'POST', headers: { 'X-Tecat-Csrf': '1', Origin: 'https://evil.example' } })).status).toBe(403);
    for (const p of ['get-access-token', 'delete-user', 'unlink-account']) expect((await b.fetch(`/api/auth/${p}`, { method: 'POST', csrf: true, body: '{}' })).status).toBe(404);
    expect((await b.fetch('/api/auth/sign-up/email', { method: 'POST', csrf: true, body: JSON.stringify({ email: 'x@example.com', password: 'longenough1', name: 'x' }) })).status).toBe(400);
    expect((await b.fetch('/api/auth/sign-out', { method: 'POST', csrf: true, body: '{}' })).status).toBe(200);
    expect((await b.me()).user).toBeNull();
  });

  it('can sign out all other devices', async () => {
    const [a, b] = [new Browser(), new Browser()];
    await a.login();
    await b.login();
    expect((await a.fetch('/api/sessions/others', { method: 'DELETE', csrf: true })).status).toBe(200);
    expect((await b.me()).user).toBeNull();
    expect((await a.me()).user).not.toBeNull();
  });

  it('syncs the library to the cloud and keeps users isolated', async () => {
    const a = new Browser();
    await a.login();
    const data = { favorites: [{ id: 'yt:abc' }], playlists: [], history: [], settings: { accent: '#9d5cff' } };
    expect((await a.fetch('/api/sync', { method: 'PUT', csrf: true, body: JSON.stringify({ data }) })).status).toBe(200);
    expect(((await (await a.fetch('/api/sync')).json()) as any).data.favorites).toEqual([{ id: 'yt:abc' }]);
    fake.googleSub = 'google-user-2';
    const other = new Browser();
    await other.login();
    fake.googleSub = 'google-user-1';
    expect(((await (await other.fetch('/api/sync')).json()) as any).data).toBeNull();
    expect((await a.fetch('/api/sync', { method: 'PUT', csrf: true, body: 'x'.repeat(1600 * 1024) })).status).toBe(413);
  });

  it('links Discord, asks for servers separately, and never locks you out', async () => {
    fake.googleSub = 'google-user-3';
    const b = new Browser();
    await b.login();
    expect((await b.fetch('/api/accounts/google/disconnect', { method: 'POST', csrf: true })).status).toBe(409); // the only way in
    const { auth, cb } = await b.login('discord', '/community?signed_in=discord', true);
    expect(auth.hostname).toBe('discord.com');
    expect(auth.searchParams.get('scope')!.split(' ').sort()).toEqual(['email', 'identify']);
    expect(cb.headers.get('Location')).toContain('/community?signed_in=discord');
    let me = await b.me();
    expect(Object.keys(me.accounts).sort()).toEqual(['discord', 'google']);
    expect(me.accounts.discord).toMatchObject({ id: '80351110224678912', name: 'Nelly', avatar: 'a1b2c3' });
    expect((await b.fetch('/api/discord/guilds')).status).toBe(403);
    await b.login('discord-servers', '/community', true);
    expect(await (await b.fetch('/api/discord/guilds')).json()).toEqual([{ id: '1', name: 'Music Club', icon: null, owner: true }]);
    expect((await b.fetch('/api/accounts/google/disconnect', { method: 'POST', csrf: true })).status).toBe(200);
    me = await b.me();
    expect(Object.keys(me.accounts)).toEqual(['discord']);
    // the same Discord account now signs in to that profile
    const c = new Browser();
    await c.login('discord');
    expect((await c.me()).user.id).toBe(me.user.id);
    fake.googleSub = 'google-user-1';
  });

  it('an account linked elsewhere cannot be taken over', async () => {
    const b = new Browser();
    await b.login();
    const { cb } = await b.login('discord', '/settings', true);
    expect(cb.headers.get('Location')).toContain('error=account_already_linked_to_different_user');
    expect((await b.me()).accounts.discord).toBeUndefined();
  });

  it('deletes an account and all its cloud data, revoking permissions', async () => {
    fake.googleSub = 'google-user-4';
    const b = new Browser();
    await b.login();
    await b.login('youtube', '/library', true);
    const { id } = (await b.me()).user;
    await b.fetch('/api/sync', { method: 'PUT', csrf: true, body: JSON.stringify({ data: { favorites: [1] } }) });
    fake.revoked = [];
    expect((await b.fetch('/api/account', { method: 'DELETE', csrf: true })).status).toBe(200);
    expect(fake.revoked).toHaveLength(1);
    for (const [t, c] of [['user', 'id'], ['account', 'userId'], ['session', 'userId'], ['user_data', 'user_id']]) expect(await row(`SELECT * FROM "${t}" WHERE "${c}" = ?`, id)).toBeNull();
    expect((await b.me()).user).toBeNull();
    fake.googleSub = 'google-user-1';
  });

  it('relays listening-room messages between devices', async () => {
    const open = async () => {
      const res = await mf.dispatchFetch(`${ORIGIN}/api/rooms/ws?room=ABC123`, { headers: { Upgrade: 'websocket' } });
      const ws = res.webSocket!;
      ws.accept();
      return ws;
    };
    const a = await open();
    const b = await open();
    const got = new Promise<string>((resolve) => b.addEventListener('message', (e: any) => resolve(String(e.data))));
    a.send('{"type":"chat","text":"hello"}');
    expect(await got).toBe('{"type":"chat","text":"hello"}');
    const bad = await mf.dispatchFetch(`${ORIGIN}/api/rooms/ws?room=nope`, { headers: { Upgrade: 'websocket' } });
    expect(bad.status).toBe(400);
    a.close();
    b.close();
  });
});
