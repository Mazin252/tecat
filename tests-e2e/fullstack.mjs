// Full-stack browser test: the built website + the Worker (Cloudflare runtime,
// real D1) on one origin, driven in Chrome. Google's sign-in page and APIs are
// simulated; everything else is the production code path.
//   npm run build && node tests-e2e/fullstack.mjs
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { readFileSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, generateKeyPairSync, createSign, randomBytes } from 'node:crypto';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { chromium } from 'playwright-core';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const shots = join(root, 'tests-e2e', 'shots');
await mkdir(shots, { recursive: true });
const GOOGLE_ID = '1234-test.apps.googleusercontent.com';
const YT = 'https://www.googleapis.com/auth/youtube.readonly';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
const b64u = (s) => Buffer.from(s).toString('base64url');
const fake = { nonce: '', challenge: '' };

const vid = (id, title, artist) => ({ id, snippet: { title, channelTitle: `${artist} - Topic`, channelId: 'UC' + 'x'.repeat(22), thumbnails: {} }, contentDetails: { duration: 'PT3M10S' }, status: { embeddable: true } });

async function outbound(req) {
  const url = new URL(req.url);
  const j = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } });
  if (url.href === 'https://www.googleapis.com/oauth2/v3/certs') return j({ keys: [jwk] });
  if (url.href === 'https://oauth2.googleapis.com/token') {
    const body = new URLSearchParams(await req.text());
    if (createHash('sha256').update(body.get('code_verifier') ?? '').digest('base64url') !== fake.challenge) return j({ error: 'invalid_grant' }, 400);
    const h = b64u(JSON.stringify({ alg: 'RS256', kid: 'k1' }));
    const p = b64u(JSON.stringify({ iss: 'https://accounts.google.com', aud: GOOGLE_ID, sub: 'g-e2e', email: 'listener@gmail.com', email_verified: true, name: 'Sam Listener', nonce: fake.nonce, exp: Math.floor(Date.now() / 1000) + 3600 }));
    const s = createSign('RSA-SHA256').update(`${h}.${p}`).sign(privateKey).toString('base64url');
    return j({ access_token: 'acc', refresh_token: 'ref', expires_in: 3600, scope: `openid email profile ${YT}`, id_token: `${h}.${p}.${s}` });
  }
  if (url.origin === 'https://www.googleapis.com' && url.pathname.startsWith('/youtube/v3/')) {
    const r = url.pathname.split('/').pop();
    if (r === 'channels' && url.searchParams.get('mine')) return j({ items: [{ id: 'UCme', snippet: { title: 'Sam Listener', thumbnails: {} } }] });
    if (r === 'playlists' && url.searchParams.get('mine')) return j({ items: [{ id: 'PLmine', snippet: { title: 'Road trip', channelTitle: 'Sam', thumbnails: {} }, contentDetails: { itemCount: 12 } }] });
    if (r === 'videos' && url.searchParams.get('myRating') === 'like') return j({ items: [vid('aaaaaaaaaa1', 'Midnight Drive', 'Nova'), vid('aaaaaaaaaa2', 'Purple Skies', 'Lumen'), vid('aaaaaaaaaa3', 'Echoes', 'Nova')] });
    if (r === 'subscriptions') return j({ items: [{ snippet: { title: 'Nova - Topic', resourceId: { channelId: 'UC' + 'n'.repeat(22) }, thumbnails: {} } }] });
    return j({ items: [] });
  }
  return new Response('blocked in test', { status: 599 });
}

execSync('npx wrangler deploy --dry-run --outdir .wrangler-test', { cwd: root, stdio: 'ignore', env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
const mf = new Miniflare(
  convertV4MiniflareOptions({
    name: 'tecat',
    modules: true,
    scriptPath: join(root, '.wrangler-test', 'index.js'),
    compatibilityDate: '2026-12-01',
    d1Databases: { DB: 'fullstack-db' },
    durableObjects: { ROOMS: 'RoomRelay' },
    bindings: { GOOGLE_CLIENT_ID: GOOGLE_ID, GOOGLE_CLIENT_SECRET: 'sec', TOKEN_KEY: randomBytes(32).toString('base64') },
    outboundService: outbound,
  }),
);
const db = await mf.getD1Database('DB');
for (const stmt of readFileSync(join(root, 'migrations', '0001_init.sql'), 'utf8').replace(/--.*$/gm, '').split(';').map((s) => s.trim()).filter(Boolean)) await db.prepare(stmt).run();

// One origin: /api → Worker, everything else → built site (like Workers static assets).
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/')) {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const headers = { ...req.headers };
    const r = await mf.dispatchFetch(`${origin}${url.pathname}${url.search}`, { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined, redirect: 'manual' });
    const out = {};
    r.headers.forEach((v, k) => k !== 'set-cookie' && (out[k] = v));
    const cookies = r.headers.getSetCookie?.() ?? [];
    if (cookies.length) out['set-cookie'] = cookies;
    res.writeHead(r.status, out);
    res.end(Buffer.from(await r.arrayBuffer()));
    return;
  }
  let file = join(dist, decodeURIComponent(url.pathname));
  if (!extname(file)) file = join(file, 'index.html');
  try {
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
    res.end(await readFile(file));
  } catch {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(await readFile(join(dist, 'index.html')));
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://localhost:${server.address().port}`;

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};

const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/chromium'].find((p) => existsSync(p));
const browser = await chromium.launch({ executablePath: exe, headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
// Stand-in for Google's own sign-in + consent page: it "approves" and redirects back with a code.
await context.route('https://accounts.google.com/o/oauth2/v2/auth**', async (route) => {
  const u = new URL(route.request().url());
  fake.nonce = u.searchParams.get('nonce');
  fake.challenge = u.searchParams.get('code_challenge');
  await route.fulfill({ status: 302, headers: { Location: `${u.searchParams.get('redirect_uri')}?state=${u.searchParams.get('state')}&code=from-google` } });
});
const errors = [];
const page = await context.newPage();
page.on('pageerror', (e) => errors.push(e.message));
try {
  await page.goto(`${origin}/settings`);
  await page.waitForSelector('.cloud-card');
  check('App detects the cloud server', (await page.textContent('.cloud-card')).includes('Continue with Google'));

  await page.click('.cloud-card .google-btn');
  await page.waitForURL(`${origin}/settings`, { timeout: 15000 });
  await page.waitForSelector('.cloud-card.signed', { timeout: 15000 });
  const card = await page.textContent('.cloud-card.signed');
  check('Continue with Google signs in and creates a profile', card.includes('Sam Listener') && card.includes('Google + YouTube'));
  check('Address bar is cleaned after sign-in', !page.url().includes('signed_in'));
  await page.waitForTimeout(800);
  await page.screenshot({ path: join(shots, 'cloud-signed-in.png') });

  await page.click('a.nav-item[href="/library"]');
  await page.waitForSelector('.liked-hero', { timeout: 15000 });
  const lib = await page.textContent('.page');
  check('YouTube library loads through the server proxy', lib.includes('Midnight Drive') && lib.includes('Road trip') && lib.includes('Nova'));
  const leaked = await page.evaluate(() => document.cookie);
  check('Session cookie is not readable by page scripts', !leaked.includes('tecat_sid'));

  await page.reload();
  await page.waitForSelector('.liked-hero', { timeout: 15000 });
  check('Session persists after reload', (await page.textContent('.sidebar .pc-name')).includes('Sam Listener'));

  // Favorite a song → cloud sync
  await page.click('.tracklist .tl-row:not(.tl-head) button[aria-label="Add to favorites"]');
  await page.waitForTimeout(6000);
  const row = await db.prepare('SELECT data FROM user_data').first();
  check('Library changes sync to the cloud database', !!row && JSON.parse(row.data).favorites.some((f) => f.title === 'Midnight Drive'));

  await page.click('a.profile-chip[href="/settings"]');
  await page.click('.cloud-card button:has-text("Sign out")');
  await page.waitForSelector('.cloud-card:not(.signed)', { timeout: 10000 });
  check('Sign out ends the session', (await page.textContent('.cloud-card')).includes('Continue with Google'));
  check('No uncaught page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
} catch (e) {
  check('Full-stack flow', false, String(e.message).split('\n')[0]);
  await page.screenshot({ path: join(shots, 'cloud-failure.png') }).catch(() => undefined);
} finally {
  await browser.close();
  server.close();
  await mf.dispose();
}
const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
