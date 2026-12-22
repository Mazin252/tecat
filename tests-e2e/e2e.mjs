// End-to-end test against the production build in a real Chromium-based browser.
//   npm run build && node tests-e2e/e2e.mjs [path-to-chrome-or-edge]
// Starts a temporary static server, drives two browser windows through the app
// (navigation, a listening room between two windows, chat, votes, theme switch,
// accessibility and responsiveness checks), saves screenshots to tests-e2e/shots,
// then shuts everything down and exits non-zero on any failure.
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, '..', 'dist');
const shots = join(here, 'shots');
await mkdir(shots, { recursive: true });
const browserPath =
  process.argv[2] ??
  ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/chromium', '/usr/bin/google-chrome'].find((p) => existsSync(p));

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (path === '/api/music') {
    // The public YouTube Music catalogue is stubbed; its own tests are in tests/ytmusic.test.ts.
    const t = { id: 'yt:cccccccccc1', source: 'youtube', videoId: 'cccccccccc1', title: 'Chart Song', artist: 'Chart Artist', durationSec: 200 };
    const p = { id: 'OLAK5uy_abcdefghijkl', title: 'New Album', owner: 'Sample Artist', year: new Date().getFullYear() };
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ id: 'PLc', title: 'Charts', owner: '', tracks: [t], removed: 0, truncated: false, songs: [t], artists: [], playlists: [p], albums: [p], singles: [p], lists: [p], groups: [{ title: 'Genres', items: [{ title: 'Jazz', params: 'ggMPOg1uX1JOQWZF', color: '#7c3aed' }] }], sections: [{ title: 'Jazz hits', lists: [p] }], info: { id: 'UC' + 'c'.repeat(22), name: 'Sample Artist' } }));
  }
  let file = join(dist, path);
  if (!extname(file)) file = join(file, 'index.html');
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/html' });
    res.end(await readFile(join(dist, '404.html')));
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};

const browser = await chromium.launch({ executablePath: browserPath, headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
context.setDefaultTimeout(10_000);
// Seed a little listening history so stats and "add songs" have content.
await context.addInitScript(() => {
  if (localStorage.getItem('tecat:v1:history')) return;
  const now = Date.now();
  const mk = (id, title, artist, ago, sec) => ({ track: { id: `yt:${id}`, source: 'youtube', videoId: id, title, artist, durationSec: 210, artwork: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` }, at: now - ago, listenedSec: sec });
  localStorage.setItem('tecat:v1:history', JSON.stringify([
    mk('aaaaaaaaaa1', 'Sample Song One', 'Sample Artist', 86400000, 200),
    mk('aaaaaaaaaa2', 'Sample Song Two', 'Another Artist', 7200000, 150),
    mk('aaaaaaaaaa1', 'Sample Song One', 'Sample Artist', 3600000, 180),
  ]));
});

const errors = [];
const watch = (page, label) => {
  page.on('pageerror', (e) => errors.push(`${label}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/youtube|ytimg|googlevideo|doubleclick|Failed to load resource/i.test(m.text()) && errors.push(`${label} console: ${m.text()}`));
};

try {
  const a = await context.newPage();
  watch(a, 'A');
  const t0 = Date.now();
  await a.goto(base + '/');
  await a.waitForSelector('.shell');
  await a.waitForSelector('#splash', { state: 'detached', timeout: 5000 }).catch(() => undefined);
  check('Home renders', await a.locator('.page-title').isVisible(), `${Date.now() - t0} ms to interactive shell`);
  await a.waitForSelector('text=Chart Song', { timeout: 8000 });
  check('Trending, albums and new releases show without signing in', (await a.textContent('.page')).includes('New Album'));
  await a.waitForTimeout(400);
  await a.screenshot({ path: join(shots, 'home.png'), fullPage: true });

  const heap = await a.evaluate(() => performance.memory?.usedJSHeapSize ?? null);
  check('JS heap after launch measured', heap !== null, heap ? `${(heap / 1048576).toFixed(1)} MB` : 'not exposed');

  for (const [path, label] of [['/music', 'Music'], ['/explore', 'Explore'], ['/community', 'Community'], ['/library', 'Library'], ['/activity', 'Activity'], ['/downloads', 'Downloads'], ['/settings', 'Settings']]) {
    await a.click(`a.nav-item[href="${path}"], a.profile-chip[href="${path}"]`);
    await a.waitForURL(`**${path}`);
    await a.waitForSelector('.page-title');
    const ok = new URL(a.url()).pathname === path;
    check(`Navigate to ${label}`, ok);
    await a.waitForTimeout(250);
    await a.screenshot({ path: join(shots, `${label.toLowerCase()}.png`) });
  }
  // Direct load of a deep page (static entry point exists)
  const direct = await context.newPage();
  await direct.goto(base + '/activity');
  check('Direct load of /activity', (await direct.locator('.page-title').textContent())?.includes('Listening stats'));
  check('Stats computed from history', (await direct.locator('.stat b').first().textContent()) !== '0');
  await direct.close();

  // Accessibility: every button needs an accessible name
  const unnamed = await a.evaluate(() =>
    [...document.querySelectorAll('button, a[href], input, [role="switch"]')].filter((el) => {
      const name = (el.getAttribute('aria-label') || el.textContent || el.getAttribute('title') || el.getAttribute('placeholder') || '').trim();
      const labelled = el.id && document.querySelector(`label[for="${el.id}"]`);
      return !name && !labelled && !el.closest('label') && el.type !== 'file';
    }).map((el) => el.outerHTML.slice(0, 80)),
  );
  check('All controls have accessible names (Settings page)', unnamed.length === 0, unnamed.slice(0, 3).join(' | '));

  // Listening room between two windows on this device
  await a.click('a[href="/rooms"]');
  await a.fill('.room-form input', 'E2E session');
  await a.click('button:has-text("Create room")');
  await a.waitForSelector('.room-hero');
  const code = (await a.locator('.room-hero .mono').textContent()).trim();
  check('Room created with a 6-char code', /^[A-Z0-9]{6}$/.test(code), code);

  const b = await context.newPage();
  watch(b, 'B');
  await b.goto(`${base}/rooms?join=${code}`);
  await b.waitForSelector('.room-hero h1:has-text("E2E session")', { timeout: 8000 });
  await a.waitForFunction(() => document.querySelectorAll('.djs .dj').length === 2, null, { timeout: 8000 });
  check('Second window joined and both see 2 listeners', true);

  await b.fill('.composer input', 'hello from B');
  await b.press('.composer input', 'Enter');
  await a.waitForSelector('.feed-text:has-text("hello from B")', { timeout: 5000 });
  check('Room chat delivered', true);
  await a.click('a.nav-item[href="/explore"]');
  await a.waitForSelector('.community .chat .feed-text:has-text("hello from B")');
  await a.click('.mood:has-text("Jazz")');
  await a.waitForSelector('h2:has-text("Jazz hits")');
  check('Explore opens a genre, with the room chat in the side panel', true);
  await a.click('button[aria-label="Toggle community panel"]');
  await b.fill('.composer input', 'are you there?');
  await b.press('.composer input', 'Enter');
  await a.waitForSelector('.nav-live:has-text("1")', { timeout: 5000 });
  await a.waitForSelector('.toast:has-text("are you there?")', { timeout: 5000 });
  check('A new message shows a badge and a notice while the chat is closed', true);
  await a.click('button[aria-label="Toggle community panel"]');
  await a.click('a.nav-item[href="/rooms"]');
  await a.locator('.room-chat').scrollIntoViewIfNeeded();
  await a.waitForSelector('.nav-live:has-text("LIVE")', { timeout: 5000 });
  check('Reading the chat clears the badge', true);
  await a.click('.composer button[aria-label="Emoji"]');
  await a.click('.chat-emoji button >> nth=0');
  await a.click('.composer button[aria-label="Send"]');
  await b.waitForSelector('.feed-text:has-text("😀")', { timeout: 5000 });
  check('Emoji can be sent', true);

  await a.click('.section-head button:has-text("Add songs")');
  await a.click('.pick button[aria-label^="Add Sample Song One"]');
  await a.click('.pick button[aria-label^="Add Sample Song Two"]');
  await a.keyboard.press('Escape');
  await b.waitForSelector('.np-room b:has-text("Sample Song One")', { timeout: 5000 });
  check('Shared now-playing synced to the other window', true);
  await b.waitForSelector('.room-queue .tl-name:has-text("Sample Song Two")', { timeout: 5000 });
  check('Collaborative queue synced', true);

  await b.click('.np-room .vote.up');
  await a.waitForFunction(() => document.querySelector('.np-room .vote.up')?.textContent?.trim().startsWith('1'), null, { timeout: 5000 });
  check('Vote counted on the other window', true);
  await b.click('.reaction-bar.inline button[aria-label="React 🔥"]');
  await a.waitForSelector('.reaction-bar.inline button:has-text("🔥") em', { timeout: 5000 });
  check('Reaction counted on the other window', true);
  await a.waitForTimeout(400);
  await a.screenshot({ path: join(shots, 'room.png') });
  await a.locator('.room-chat').scrollIntoViewIfNeeded();
  await a.waitForTimeout(300);
  await a.screenshot({ path: join(shots, 'room-chat.png') });
  await b.setViewportSize({ width: 390, height: 844 });
  await b.click('.composer input', { position: { x: 20, y: 10 }, force: true });
  await b.focus('.composer input');
  await b.waitForTimeout(900);
  const covered = await b.evaluate(() => {
    const c = document.querySelector('.composer').getBoundingClientRect();
    const v = document.querySelector('.video-dock').getBoundingClientRect();
    return c.bottom > v.top;
  });
  check('On a phone the video does not cover the message box', !covered);
  await b.screenshot({ path: join(shots, 'room-chat-phone.png') });
  await b.setViewportSize({ width: 1440, height: 900 });

  // Host leaves → B becomes host
  await a.click('button:has-text("Leave")');
  await b.waitForFunction(() => document.querySelectorAll('.djs .dj').length === 1, null, { timeout: 8000 });
  check('Host left; room continues for the remaining listener', await b.locator('.dj-badge').isVisible());
  await b.close();

  // Theme + motion
  await a.click('a[href="/settings"]');
  await a.click('.seg button:has-text("Light")');
  check('Light theme applies', (await a.evaluate(() => document.documentElement.dataset.theme)) === 'light');
  await a.click('a.nav-item[href="/"]');
  await a.waitForTimeout(1200);
  await a.screenshot({ path: join(shots, 'home-light.png') });
  await a.click('a.profile-chip[href="/settings"]');
  await a.waitForSelector('.seg');
  await a.click('.seg button:has-text("Reduced")');
  check('Reduced motion applies', await a.evaluate(() => document.documentElement.classList.contains('reduce-motion')));
  await a.click('.seg button:has-text("Dark")');

  // Responsiveness: narrow window and frame budget
  await a.setViewportSize({ width: 900, height: 760 });
  await a.click('a[href="/"]');
  await a.waitForTimeout(500);
  const overflow = await a.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  check('No horizontal overflow at 900 px', !overflow);
  await a.screenshot({ path: join(shots, 'home-narrow.png') });
  await a.setViewportSize({ width: 1440, height: 900 });
  const fps = await a.evaluate(
    () =>
      new Promise((resolve) => {
        let n = 0;
        const start = performance.now();
        const f = () => (performance.now() - start < 1000 ? (n++, requestAnimationFrame(f)) : resolve(n));
        requestAnimationFrame(f);
      }),
  );
  check('UI frame rate (headless, idle)', fps >= 30, `${fps} fps`);

  // A site without Discord sign-in shows nothing that needs a Discord account.
  const c = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  c.setDefaultTimeout(10_000);
  await c.route('**/api/me', (r) => r.fulfill({ json: { server: 'tecat', configured: { google: true, discord: false }, user: null, accounts: {} } }));
  const n = await c.newPage();
  watch(n, 'no-discord');
  const left = [];
  for (const path of ['/', '/community', '/settings']) {
    await n.goto(base + path);
    await n.waitForSelector(path === '/settings' ? '.cloud-card' : '.page-title');
    if (await n.locator('button:has-text("Connect Discord"), :text("Discord app ID"), :text("Discord application ID"), :text("Google or Discord")').count()) left.push(path);
    if (path === '/community') await n.screenshot({ path: join(shots, 'community-no-discord.png') });
  }
  await n.goto(base + '/rooms');
  await n.waitForSelector('.page-title');
  check('Rooms page says friends can join from anywhere on the hosted site', (await n.locator(':text("Friends can join from any computer")').count()) > 0 && !(await n.locator(':text("on this device only")').count()));
  check('No Discord buttons when Discord is not set up', !left.length, left.join(', '));
  await c.close();

  check('No uncaught page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (e) {
  check('E2E flow', false, String(e?.message ?? e).split('\n').slice(0, 4).join(' ') + ' ' + errors.slice(0, 3).join(' | '));
  await Promise.all(context.pages().map((p, i) => p.screenshot({ path: join(shots, `failure-${i}.png`) }).catch(() => undefined)));
} finally {
  await browser.close();
  server.close();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
