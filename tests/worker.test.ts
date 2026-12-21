// Integration tests for the Tecat Worker in Cloudflare's real runtime (workerd via
// Miniflare) with a real D1 database and Durable Object. Google and Discord are
// simulated by intercepting the Worker's outbound requests; the fake Google
// signs ID tokens with a test RSA key so the full OIDC verification runs.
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
  lastNonce: '',
  lastChallenge: '',
  badAudience: false,
  refreshCalls: 0,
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
      aud: fake.badAudience ? 'someone-else' : GOOGLE_ID,
      sub: fake.googleSub,
      email: `${fake.googleSub}@gmail.com`,
      email_verified: true,
      name: 'Test Listener',
      picture: 'https://lh3.googleusercontent.com/a/test',
      nonce: fake.lastNonce,
      exp: Math.floor(Date.now() / 1000) + 3600,
      iat: Math.floor(Date.now() / 1000),
    });
    return j({ access_token: 'g-access-1', refresh_token: 'g-refresh', expires_in: 3600, scope: `openid email profile ${YT}`, id_token, token_type: 'Bearer' });
  }
  if (url.hostname === 'oauth2.googleapis.com' && url.pathname === '/revoke') return j({});
  if (url.origin === 'https://www.googleapis.com' && url.pathname.startsWith('/youtube/v3/')) {
    fake.ytAuth = req.headers.get('Authorization');
    return j({ items: [{ id: 'PL1', snippet: { title: 'My playlist' } }], path: url.pathname, mine: url.searchParams.get('mine'), hasKey: url.searchParams.has('key') });
  }
  if (url.href === 'https://discord.com/api/v10/oauth2/token') {
    const body = new URLSearchParams(await req.text());
    return body.get('client_secret') === 'd-secret' ? j({ access_token: 'd-access', refresh_token: 'd-refresh', expires_in: 604800, scope: 'identify guilds' }) : j({ error: 'invalid_client' }, 401);
  }
  if (url.href === 'https://discord.com/api/v10/users/@me') return j({ id: '80351110224678912', username: 'nelly', global_name: 'Nelly', avatar: null });
  if (url.href === 'https://discord.com/api/v10/users/@me/guilds') return j([{ id: '1', name: 'Music Club', icon: null, owner: true, permissions: '0' }]);
  if (url.href === 'https://discord.com/api/v10/oauth2/token/revoke') return j({});
  return new Response(`unexpected outbound ${req.method} ${url.href}`, { status: 599 });
}

class Browser {
  cookies = new Map<string, string>();
  async fetch(path: string, init: RequestInit & { csrf?: boolean } = {}) {
    const headers = new Headers(init.headers);
    if (this.cookies.size) headers.set('Cookie', [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '));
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
  /** Run the whole "Continue with Google" round trip. */
  async googleLogin(returnTo = '/settings') {
    const start = await this.fetch(`/api/auth/google/start?youtube=1&return=${encodeURIComponent(returnTo)}`);
    const auth = new URL(start.headers.get('Location')!);
    fake.lastNonce = auth.searchParams.get('nonce')!;
    fake.lastChallenge = auth.searchParams.get('code_challenge')!;
    return { start, auth, cb: await this.fetch(`/api/auth/google/callback?state=${auth.searchParams.get('state')}&code=abc`) };
  }
}

beforeAll(async () => {
  execSync('npx wrangler deploy --dry-run --outdir .wrangler-test', { cwd: root, stdio: 'ignore', env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
  mf = new Miniflare(
    convertV4MiniflareOptions({
      name: 'tecat',
      modules: true,
      scriptPath: join(root, '.wrangler-test', 'index.js'),
      compatibilityDate: '2026-12-01',
      d1Databases: { DB: 'test-db' },
      durableObjects: { ROOMS: 'RoomRelay' },
      bindings: {
        GOOGLE_CLIENT_ID: GOOGLE_ID,
        GOOGLE_CLIENT_SECRET: 'g-secret',
        DISCORD_CLIENT_ID: '1111',
        DISCORD_CLIENT_SECRET: 'd-secret',
        TOKEN_KEY: randomBytes(32).toString('base64'),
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

describe('Tecat Worker (real runtime, simulated Google/Discord)', () => {
  it('health check reports the database and configuration', async () => {
    const res = await mf.dispatchFetch(`${ORIGIN}/api/health`);
    const j = (await res.json()) as any;
    expect(res.status).toBe(200);
    expect(j).toMatchObject({ ok: true, db: true, config: { google: true, discord: true, tokenKey: true } });
    expect(res.headers.get('Strict-Transport-Security')).toContain('max-age');
  });

  it('signed-out visitors get an empty profile and API calls are refused', async () => {
    const b = new Browser();
    expect(await (await b.fetch('/api/me')).json()).toMatchObject({ server: 'tecat', user: null, configured: { google: true } });
    expect((await b.fetch('/api/sync')).status).toBe(401);
    expect((await b.fetch('/api/youtube/playlists?mine=true')).status).toBe(401);
  });

  it('Google sign-in redirects to Google with PKCE, state and nonce', async () => {
    const b = new Browser();
    const { start, auth } = await b.googleLogin();
    expect(start.status).toBe(302);
    expect(auth.origin + auth.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(auth.searchParams.get('code_challenge_method')).toBe('S256');
    expect(auth.searchParams.get('response_type')).toBe('code');
    expect(auth.searchParams.get('scope')).toBe(`openid email profile ${YT}`);
    expect(auth.searchParams.get('redirect_uri')).toBe(`${ORIGIN}/api/auth/google/callback`);
    expect(auth.searchParams.get('access_type')).toBe('offline');
  });

  it('completes sign-in, creates a profile and a persistent session; tokens are encrypted at rest', async () => {
    const b = new Browser();
    const { cb } = await b.googleLogin('/library?tab=youtube');
    expect(cb.status).toBe(302);
    expect(cb.headers.get('Location')).toBe(`${ORIGIN}/library?tab=youtube&signed_in=google`);
    const sessionCookie = (cb.headers.getSetCookie?.() ?? []).find((c) => c.startsWith('tecat_sid='))!;
    expect(sessionCookie).toMatch(/HttpOnly/);
    expect(sessionCookie).toMatch(/SameSite=Lax/);
    expect(sessionCookie).toMatch(/Max-Age=2592000/);
    const meRes = (await (await b.fetch('/api/me')).json()) as any;
    expect(meRes.user.name).toBe('Test Listener');
    expect(meRes.accounts.google).toMatchObject({ youtube: true, offline: true, email: 'google-user-1@gmail.com' });
    const db = await mf.getD1Database('DB');
    const acc = (await db.prepare("SELECT access_token, refresh_token FROM accounts WHERE provider = 'google'").first()) as any;
    expect(acc.access_token).toMatch(/^v1\./);
    expect(acc.access_token).not.toContain('g-access');
    expect(acc.refresh_token).not.toContain('g-refresh');
    const sess = (await db.prepare('SELECT id_hash FROM sessions').first()) as any;
    expect(sessionCookie).not.toContain(sess.id_hash); // only a hash is stored
  });

  it('signing in again restores the same profile', async () => {
    const a = new Browser();
    await a.googleLogin();
    const id1 = ((await (await a.fetch('/api/me')).json()) as any).user.id;
    const b = new Browser();
    await b.googleLogin();
    const id2 = ((await (await b.fetch('/api/me')).json()) as any).user.id;
    expect(id2).toBe(id1);
  });

  it('rejects a forged or replayed sign-in', async () => {
    const b = new Browser();
    const { auth } = await b.googleLogin();
    // replay the same state: one-time use
    const replay = await b.fetch(`/api/auth/google/callback?state=${auth.searchParams.get('state')}&code=abc`);
    expect(replay.headers.get('Location')).toContain('auth_error=expired');
    // a state from another browser (no matching cookie)
    const other = new Browser();
    const start = await b.fetch('/api/auth/google/start?youtube=1');
    const st = new URL(start.headers.get('Location')!).searchParams.get('state');
    expect((await other.fetch(`/api/auth/google/callback?state=${st}&code=abc`)).headers.get('Location')).toContain('auth_error=expired');
    // an ID token issued for another app
    fake.badAudience = true;
    const bad = await new Browser().googleLogin();
    fake.badAudience = false;
    expect(bad.cb.headers.get('Location')).toContain('auth_error=google_verify');
    // user cancelled on Google's page
    expect((await b.fetch('/api/auth/google/callback?error=access_denied')).headers.get('Location')).toContain('auth_error=google_cancelled');
  });

  it('proxies YouTube with the server-side token and refreshes it when expired', async () => {
    const b = new Browser();
    await b.googleLogin();
    const r1 = (await (await b.fetch('/api/youtube/playlists?part=snippet&mine=true&key=leak')).json()) as any;
    expect(r1).toMatchObject({ path: '/youtube/v3/playlists', mine: 'true', hasKey: false });
    expect(fake.ytAuth).toBe('Bearer g-access-1');
    expect((await b.fetch('/api/youtube/comments')).status).toBe(404);
    const db = await mf.getD1Database('DB');
    await db.prepare("UPDATE accounts SET expires_at = 0 WHERE provider = 'google'").run();
    const before = fake.refreshCalls;
    await b.fetch('/api/youtube/videos?myRating=like');
    expect(fake.refreshCalls).toBe(before + 1);
    expect(fake.ytAuth).toBe('Bearer g-access-2');
  });

  it('blocks cross-site state changes (CSRF)', async () => {
    const b = new Browser();
    await b.googleLogin();
    expect((await b.fetch('/api/auth/logout', { method: 'POST' })).status).toBe(403);
    expect((await b.fetch('/api/auth/logout', { method: 'POST', headers: { 'X-Tecat-Csrf': '1', Origin: 'https://evil.example' } })).status).toBe(403);
    expect((await b.fetch('/api/auth/logout', { method: 'POST', csrf: true })).status).toBe(200);
    expect(((await (await b.fetch('/api/me')).json()) as any).user).toBeNull();
  });

  it('syncs the library to the cloud and keeps users isolated', async () => {
    const a = new Browser();
    await a.googleLogin();
    const data = { favorites: [{ id: 'yt:abc' }], playlists: [], history: [], settings: { accent: '#9d5cff' } };
    expect((await a.fetch('/api/sync', { method: 'PUT', csrf: true, body: JSON.stringify({ data }) })).status).toBe(200);
    expect(((await (await a.fetch('/api/sync')).json()) as any).data.favorites).toEqual([{ id: 'yt:abc' }]);
    fake.googleSub = 'google-user-2';
    const other = new Browser();
    await other.googleLogin();
    fake.googleSub = 'google-user-1';
    expect(((await (await other.fetch('/api/sync')).json()) as any).data).toBeNull();
    expect((await a.fetch('/api/sync', { method: 'PUT', csrf: true, body: 'x'.repeat(700 * 1024) })).status).toBe(413);
  });

  it('links Discord, lists servers, and disconnects accounts independently', async () => {
    fake.googleSub = 'google-user-3';
    const b = new Browser();
    await b.googleLogin();
    const start = await b.fetch('/api/auth/discord/start?return=/community');
    const auth = new URL(start.headers.get('Location')!);
    expect(auth.origin + auth.pathname).toBe('https://discord.com/oauth2/authorize');
    expect(auth.searchParams.get('scope')).toBe('identify guilds');
    const cb = await b.fetch(`/api/auth/discord/callback?state=${auth.searchParams.get('state')}&code=xyz`);
    expect(cb.headers.get('Location')).toBe(`${ORIGIN}/community?signed_in=discord`);
    const meRes = (await (await b.fetch('/api/me')).json()) as any;
    expect(Object.keys(meRes.accounts).sort()).toEqual(['discord', 'google']);
    expect(meRes.accounts.discord).toMatchObject({ username: 'nelly', name: 'Nelly' });
    expect(await (await b.fetch('/api/discord/guilds')).json()).toEqual([{ id: '1', name: 'Music Club', icon: null, owner: true }]);
    const d1 = (await (await b.fetch('/api/accounts/google/disconnect', { method: 'POST', csrf: true })).json()) as any;
    expect(d1.deleted).toBe(false);
    expect(Object.keys(((await (await b.fetch('/api/me')).json()) as any).accounts)).toEqual(['discord']);
    const d2 = (await (await b.fetch('/api/accounts/discord/disconnect', { method: 'POST', csrf: true })).json()) as any;
    expect(d2.deleted).toBe(true); // last account gone → profile and data deleted
    expect(((await (await b.fetch('/api/me')).json()) as any).user).toBeNull();
    fake.googleSub = 'google-user-1';
  });

  it('deletes an account and all its cloud data', async () => {
    fake.googleSub = 'google-user-4';
    const b = new Browser();
    await b.googleLogin();
    await b.fetch('/api/sync', { method: 'PUT', csrf: true, body: JSON.stringify({ data: { favorites: [1] } }) });
    expect((await b.fetch('/api/account', { method: 'DELETE', csrf: true })).status).toBe(200);
    const db = await mf.getD1Database('DB');
    expect(await db.prepare("SELECT * FROM accounts WHERE provider_user_id = 'google-user-4'").first()).toBeNull();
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
