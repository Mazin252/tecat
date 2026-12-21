// Screenshots of the download website (desktop + phone) and the Google setup guide.
//   npm run build && node tests-e2e/shots-site.mjs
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
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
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
const browser = await chromium.launch({ executablePath: exe, headless: true });
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base + '/download');
  await page.waitForSelector('.site-hero');
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(shots, 'site.png') });
  await page.locator('#download').scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(shots, 'site-download.png') });

  await page.goto(base + '/settings');
  await page.click('.account-card .google-btn');
  await page.waitForSelector('.modal');
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(shots, 'google-guide.png') });

  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36', isMobile: true, hasTouch: true });
  await phone.goto(base + '/download');
  await phone.waitForSelector('.site-hero');
  await phone.waitForTimeout(1000);
  await phone.screenshot({ path: join(shots, 'site-phone.png') });
  await phone.goto(base + '/');
  await phone.waitForSelector('.mobile-nav');
  await phone.waitForTimeout(1000);
  await phone.screenshot({ path: join(shots, 'app-phone.png') });
  console.log('mainButton:', await phone.goto(base + '/download').then(() => phone.textContent('.site-hero .btn.primary')));
} finally {
  await browser.close();
  server.close();
}
console.log(errors.length ? `page errors: ${errors.join(' | ')}` : 'no page errors');
