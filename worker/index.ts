// Tecat backend — one Cloudflare Worker (free plan, no sleeping):
//   /api/*  → this code (auth, sync, YouTube proxy, rooms, health)
//   other   → the built website (Workers static assets, SPA fallback)
import { type Env, HttpError, json, assertSameOrigin, now, SECURITY_HEADERS } from './lib';
import { googleStart, googleCallback, discordStart, discordCallback, discordGuilds, me, logout, disconnect, deleteAccount, updateProfile, requireUser, googleAccessToken, YT_SCOPE } from './auth';

export { RoomRelay } from './rooms';

const YT_RESOURCES = new Set(['search', 'videos', 'channels', 'playlists', 'playlistItems', 'subscriptions']);
const MAX_SYNC_BYTES = 600 * 1024;

async function route(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname;
  const method = req.method;

  // Enforce HTTPS (workers.dev and custom domains are HTTPS; plain http is redirected).
  if (url.protocol === 'http:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') {
    url.protocol = 'https:';
    return Response.redirect(url.toString(), 301);
  }

  if (!path.startsWith('/api/')) {
    return env.ASSETS ? env.ASSETS.fetch(req) : new Response('Not found', { status: 404 });
  }

  if (method !== 'GET' && method !== 'HEAD') assertSameOrigin(req, env);

  // ----- health (used by the uptime workflow) -----
  if (path === '/api/health') {
    let db = false;
    try {
      db = (await env.DB.prepare('SELECT 1 AS ok').first<{ ok: number }>())?.ok === 1;
    } catch {
      db = false;
    }
    const config = { google: !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET), discord: !!(env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET), tokenKey: !!env.TOKEN_KEY };
    return json({ ok: db, db, config, time: new Date().toISOString() }, db ? 200 : 503);
  }

  // ----- auth -----
  if (path === '/api/me' && method === 'GET') return me(req, env);
  if (path === '/api/auth/google/start' && method === 'GET') return googleStart(req, env);
  if (path === '/api/auth/google/callback' && method === 'GET') return googleCallback(req, env);
  if (path === '/api/auth/discord/start' && method === 'GET') return discordStart(req, env);
  if (path === '/api/auth/discord/callback' && method === 'GET') return discordCallback(req, env);
  if (path === '/api/auth/logout' && method === 'POST') return logout(req, env);
  const disc = /^\/api\/accounts\/(google|discord)\/disconnect$/.exec(path);
  if (disc && method === 'POST') return disconnect(req, env, disc[1]);
  if (path === '/api/account' && method === 'DELETE') return deleteAccount(req, env);
  if (path === '/api/profile' && method === 'PUT') return updateProfile(req, env);
  if (path === '/api/discord/guilds' && method === 'GET') return discordGuilds(req, env);

  // ----- YouTube Data API proxy: tokens stay on the server -----
  const yt = /^\/api\/youtube\/([A-Za-z]+)$/.exec(path);
  if (yt && method === 'GET') {
    if (!YT_RESOURCES.has(yt[1])) throw new HttpError(404, 'unknown_resource');
    const user = await requireUser(req, env);
    const { token, scopes } = await googleAccessToken(env, user.id);
    if (!scopes.split(' ').includes(YT_SCOPE)) throw new HttpError(403, 'youtube_not_granted', 'Allow Tecat to read your YouTube library first.');
    const qs = new URLSearchParams(url.search);
    qs.delete('key');
    const res = await fetch(`https://www.googleapis.com/youtube/v3/${yt[1]}?${qs}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
    return new Response(res.body, { status: res.status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store', ...SECURITY_HEADERS } });
  }

  // ----- cloud sync of the personal library -----
  if (path === '/api/sync') {
    const user = await requireUser(req, env);
    if (method === 'GET') {
      const row = await env.DB.prepare('SELECT data, updated_at FROM user_data WHERE user_id = ?').bind(user.id).first<{ data: string; updated_at: number }>();
      return json({ data: row ? JSON.parse(row.data) : null, updatedAt: row?.updated_at ?? 0 });
    }
    if (method === 'PUT') {
      const text = await req.text();
      if (text.length > MAX_SYNC_BYTES) throw new HttpError(413, 'too_large', 'Library is too large to sync.');
      let body: any;
      try {
        body = JSON.parse(text);
      } catch {
        throw new HttpError(400, 'bad_json');
      }
      const d = body?.data;
      if (!d || typeof d !== 'object' || Array.isArray(d)) throw new HttpError(400, 'bad_data');
      const clean = {
        favorites: Array.isArray(d.favorites) ? d.favorites.slice(0, 2000) : [],
        playlists: Array.isArray(d.playlists) ? d.playlists.slice(0, 200) : [],
        history: Array.isArray(d.history) ? d.history.slice(-1000) : [],
        settings: d.settings && typeof d.settings === 'object' && !Array.isArray(d.settings) ? d.settings : {},
      };
      const t = now();
      await env.DB.prepare('INSERT INTO user_data (user_id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at')
        .bind(user.id, JSON.stringify(clean), t)
        .run();
      return json({ ok: true, updatedAt: t });
    }
  }

  // ----- listening rooms across devices (WebSocket → Durable Object) -----
  if (path === '/api/rooms/ws' && method === 'GET') {
    const code = (url.searchParams.get('room') ?? '').toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code)) throw new HttpError(400, 'bad_room');
    if (req.headers.get('Upgrade') !== 'websocket') throw new HttpError(426, 'websocket_required');
    const origin = req.headers.get('Origin');
    if (origin && origin !== (env.APP_ORIGIN || url.origin)) throw new HttpError(403, 'csrf');
    ctx.waitUntil(
      env.DB.prepare('INSERT INTO rooms (code, last_active, connections) VALUES (?, ?, 1) ON CONFLICT(code) DO UPDATE SET last_active = excluded.last_active, connections = connections + 1')
        .bind(code, now())
        .run()
        .catch(() => undefined),
    );
    return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(req);
  }

  throw new HttpError(404, 'not_found');
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    try {
      return await route(req, env, ctx);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.code, message: e.message }, e.status);
      console.error('unhandled', e instanceof Error ? e.stack : e);
      return json({ error: 'server_error', message: 'Something went wrong on the server.' }, 500);
    }
  },

  // Daily housekeeping (free cron trigger): expired sessions, stale OAuth states, idle rooms.
  async scheduled(_event: ScheduledController, env: Env): Promise<void> {
    const t = now();
    await env.DB.batch([
      env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(t),
      env.DB.prepare('DELETE FROM oauth_states WHERE created_at < ?').bind(t - 3600_000),
      env.DB.prepare('DELETE FROM rooms WHERE last_active < ?').bind(t - 30 * 86400_000),
    ]);
  },
} satisfies ExportedHandler<Env>;
