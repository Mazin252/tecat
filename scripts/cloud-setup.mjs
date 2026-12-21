#!/usr/bin/env node
// One-time Cloudflare setup for Tecat (free plan, no credit card).
//   npm run cloud:setup
// 1. signs you in to Cloudflare in your browser (wrangler login)
// 2. creates the free D1 database and writes its id into wrangler.jsonc
// 3. generates the secret that protects sessions and tokens, and stores it as a Cloudflare secret
// 4. asks for your Google / Discord OAuth keys and stores them as secrets
// 5. builds, creates the tables and deploys → prints your public https URL
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const env = { ...process.env, WRANGLER_SEND_METRICS: 'false' };
const isWin = process.platform === 'win32';

function wrangler(args, { input, capture } = {}) {
  const r = spawnSync(isWin ? 'npx.cmd' : 'npx', ['wrangler', ...args], { cwd: root, env, input, encoding: 'utf8', stdio: capture || input ? ['pipe', 'pipe', 'inherit'] : 'inherit', shell: isWin });
  if (r.status !== 0) throw new Error(`wrangler ${args.join(' ')} failed`);
  return r.stdout ?? '';
}
function npm(args) {
  const r = spawnSync(isWin ? 'npm.cmd' : 'npm', args, { cwd: root, env, stdio: 'inherit', shell: isWin });
  if (r.status !== 0) throw new Error(`npm ${args.join(' ')} failed`);
}

const rl = createInterface({ input: process.stdin, output: process.stdout });
const ask = async (q) => (await rl.question(q)).trim();

console.log('\n▶ Tecat cloud setup (Cloudflare free plan)\n');

// 1. login
try {
  wrangler(['whoami'], { capture: true });
} catch {
  console.log('Opening your browser to sign in to Cloudflare (create a free account if you need one — no card required)…');
  wrangler(['login']);
}

// 2. database
const cfgPath = join(root, 'wrangler.jsonc');
let cfg = readFileSync(cfgPath, 'utf8');
if (cfg.includes('00000000-0000-0000-0000-000000000000')) {
  console.log('Creating the free D1 database "tecat"…');
  const out = wrangler(['d1', 'create', 'tecat'], { capture: true });
  const id = /database_id"?\s*[:=]\s*"([0-9a-f-]{36})"/i.exec(out)?.[1];
  if (!id) throw new Error(`Could not read the database id from:\n${out}`);
  cfg = cfg.replace('00000000-0000-0000-0000-000000000000', id);
  writeFileSync(cfgPath, cfg);
  console.log(`  database id ${id} saved to wrangler.jsonc`);
}

// 3. session and token secret
const setSecrets = (await ask('Generate and store a new session secret? (y/N; say y on first setup, a new one signs everybody out) ')).toLowerCase() === 'y';
if (setSecrets) {
  wrangler(['secret', 'put', 'BETTER_AUTH_SECRET'], { input: randomBytes(32).toString('base64') + '\n' });
  console.log('  BETTER_AUTH_SECRET stored (encrypted by Cloudflare, never in your files)');
}

// 4. OAuth keys (optional now, can be re-run later)
for (const [name, hint] of [
  ['GOOGLE_CLIENT_ID', 'Google OAuth client ID (…apps.googleusercontent.com)'],
  ['GOOGLE_CLIENT_SECRET', 'Google OAuth client secret'],
  ['DISCORD_CLIENT_ID', 'Discord application ID'],
  ['DISCORD_CLIENT_SECRET', 'Discord client secret'],
]) {
  const v = await ask(`${hint} — paste it, or press Enter to skip: `);
  if (v) wrangler(['secret', 'put', name], { input: v + '\n' });
}
rl.close();

// 5. build, migrate, deploy
npm(['run', 'build']);
const site = /"APP_ORIGIN":\s*"([^"]+)"/.exec(cfg)?.[1] ?? '';
wrangler(['d1', 'migrations', 'apply', 'tecat', '--remote']);
const out = wrangler(['deploy'], { capture: true });
process.stdout.write(out);
const url = /https:\/\/[a-z0-9.-]+\.workers\.dev/i.exec(out)?.[0];
console.log(`\n✔ The Tecat server is live${url ? ` at ${url}` : ''}.`);
if (url) {
  console.log(`
Send the website's /api calls to it by adding this to vercel.json, then push:
  "rewrites": [{ "source": "/api/:path*", "destination": "${url}/api/:path*" }]

Add these redirect URLs if you haven't yet:
  Google:   ${site}/api/auth/callback/google
            ${site}/api/auth/callback/youtube
  Discord:  ${site}/api/auth/callback/discord
            ${site}/api/auth/callback/discord-servers
Health check: ${url}/api/health
`);
}
