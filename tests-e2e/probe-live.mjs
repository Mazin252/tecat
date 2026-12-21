// Live interoperability probes against the real services (needs internet).
//   npm run build && node tests-e2e/probe-live.mjs
// Uses no accounts and no personal data: a well-known public YouTube video, and
// deliberately invalid Discord credentials to see whether browsers may call the
// endpoints (CORS) and how they answer.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = createServer(async (req, res) => {
  let file = join(dist, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!extname(file)) file = join(file, 'index.html');
  try {
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
    res.end(await readFile(file));
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://localhost:${server.address().port}`;
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/chromium'].find((p) => existsSync(p));
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const out = {};
try {
  await page.goto(base + '/');
  await page.waitForSelector('.linkbox input');

  // 1) Official embedded player with a public video
  await page.fill('.linkbox input', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  await page.click('.linkbox button');
  await page.waitForSelector('#yt-player[src*="youtube.com/embed/dQw4w9WgXcQ"], iframe#yt-player', { timeout: 20000 });
  out.iframeSrc = await page.getAttribute('iframe#yt-player', 'src');
  await page.waitForTimeout(6000);
  await page.screenshot({ path: join(dirname(fileURLToPath(import.meta.url)), 'shots', 'live-panel.png') });
  const started = await page.waitForFunction(() => Number(document.querySelector('.pb-center .seek .time')?.textContent?.split(':').join('')) > 2, null, { timeout: 25000 }).then(() => true).catch(() => false);
  out.youtubePlaybackProgressed = started;
  out.nowPlayingTitle = await page.textContent('.pb-title').catch(() => null);
  out.playerError = await page.textContent('.pb-artist .err').catch(() => null);
  await page.screenshot({ path: join(dirname(fileURLToPath(import.meta.url)), 'shots', 'live-youtube.png') });

  // 2) CORS checks from the page origin
  out.cors = await page.evaluate(async () => {
    const tryFetch = async (url, init) => {
      try {
        const r = await fetch(url, init);
        return { readable: true, status: r.status };
      } catch (e) {
        return { readable: false, error: String(e) };
      }
    };
    return {
      lrclibLyrics: await tryFetch('https://lrclib.net/api/get?track_name=Never%20Gonna%20Give%20You%20Up&artist_name=Rick%20Astley'),
      ytimgThumbnail: await tryFetch('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg', { mode: 'cors' }),
      youtubeOembed: await tryFetch('https://www.youtube.com/oembed?format=json&url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DdQw4w9WgXcQ'),
      discordUsersMeInvalidToken: await tryFetch('https://discord.com/api/v10/users/@me', { headers: { Authorization: 'Bearer invalid-token-for-cors-probe' } }),
      discordWebhookInvalid: await tryFetch('https://discord.com/api/webhooks/100000000000000000/invalid-token-for-cors-probe-000000', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: 'probe' }),
      }),
    };
  });
  out.artColor = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--art').trim());

  // 3) Full player and mini player keep the official player visible
  const shotsDir = join(dirname(fileURLToPath(import.meta.url)), 'shots');
  await page.click('body');
  await page.keyboard.press('f');
  await page.waitForTimeout(900);
  out.syncedLyricsShown = await page.waitForSelector('.expanded .ly-line.on', { timeout: 15000 }).then(() => true).catch(() => false);
  await page.waitForTimeout(800);
  await page.screenshot({ path: join(shotsDir, 'live-expanded.png') });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(600);
  await page.evaluate(() => document.querySelector('.video-dock iframe')?.setAttribute('data-probe', '1'));
  await page.click('button[aria-label="Mini player"]');
  await page.waitForTimeout(900);
  await page.screenshot({ path: join(shotsDir, 'live-mini.png') });
  out.samePlayerAfterMini = await page.evaluate(() => !!document.querySelector('.video-dock iframe[data-probe="1"]'));
  const t1 = await page.textContent('.mini-player .seek .time');
  await page.waitForTimeout(2500);
  const t2 = await page.textContent('.mini-player .seek .time');
  out.miniKeepsPlaying = t1 !== t2 ? `${t1} → ${t2}` : false;
  out.videoVisibleInMini = await page.evaluate(() => {
    const r = document.querySelector('.video-dock')?.getBoundingClientRect();
    return r ? { w: Math.round(r.width), h: Math.round(r.height) } : null;
  });
} catch (e) {
  out.error = String(e?.message ?? e).split('\n')[0];
} finally {
  await browser.close();
  server.close();
}
console.log(JSON.stringify(out, null, 2));
