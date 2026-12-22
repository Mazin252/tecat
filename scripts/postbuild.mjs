// Gives every top-level page its own folder in dist/ so the build works on any
// static web server (each page reachable at its own path, including reloads).
import { copyFileSync, mkdirSync, existsSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const pages = ['music', 'explore', 'community', 'rooms', 'library', 'activity', 'downloads', 'settings', 'download', 'privacy'];
const index = join(root, 'index.html');
if (!existsSync(index)) {
  console.error('postbuild: dist/index.html is missing');
  process.exit(1);
}
for (const page of pages) {
  mkdirSync(join(root, page), { recursive: true });
  copyFileSync(index, join(root, page, 'index.html'));
}
copyFileSync(index, join(root, '404.html'));
console.log(`postbuild: wrote ${pages.length} page entry points + 404.html`);

// Android Trusted Web Activity verification (Digital Asset Links), when configured.
const pkg = (process.env.TWA_PACKAGE ?? '').trim();
const sha = (process.env.TWA_SHA256 ?? '').trim().toUpperCase();
if (pkg && /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(sha)) {
  mkdirSync(join(root, '.well-known'), { recursive: true });
  writeFileSync(
    join(root, '.well-known', 'assetlinks.json'),
    JSON.stringify([{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: pkg, sha256_cert_fingerprints: [sha] } }], null, 2),
  );
  console.log(`postbuild: wrote .well-known/assetlinks.json for ${pkg}`);
}
