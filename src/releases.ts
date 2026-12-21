// Finds the newest Tecat installers on the project's GitHub Releases page
// (public GitHub REST API, no key). The repository is set at build time:
//   VITE_RELEASES_REPO=your-github-name/tecat
// Download buttons only ever link to files that really exist in a release.

const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
export const RELEASES_REPO = (env.VITE_RELEASES_REPO ?? '').trim();

export type PlatformKey = 'windowsExe' | 'windowsMsi' | 'windowsPortable' | 'android' | 'appImage' | 'deb' | 'arch';

export interface Asset {
  name: string;
  url: string;
  size: number;
}

export interface ReleaseInfo {
  version: string;
  publishedAt: string;
  pageUrl: string;
  assets: Partial<Record<PlatformKey, Asset>>;
}

export type ReleaseResult = { state: 'unconfigured' } | { state: 'none'; repoUrl: string } | { state: 'ok'; release: ReleaseInfo } | { state: 'error'; message: string };

const MATCH: [PlatformKey, RegExp][] = [
  ['windowsPortable', /portable.*\.exe$/i],
  ['windowsExe', /setup\.exe$/i],
  ['windowsMsi', /\.msi$/i],
  ['android', /\.apk$/i],
  ['appImage', /\.appimage$/i],
  ['deb', /\.deb$/i],
  ['arch', /\.pkg\.tar\.zst$/i],
];

export function classifyAssets(list: { name: string; browser_download_url: string; size: number }[]): Partial<Record<PlatformKey, Asset>> {
  const out: Partial<Record<PlatformKey, Asset>> = {};
  for (const a of list) {
    if (/\.sig$|\.json$|\.tar\.gz$|\.zip$/i.test(a.name)) continue; // updater files
    const hit = MATCH.find(([, re]) => re.test(a.name));
    if (hit && !out[hit[0]]) out[hit[0]] = { name: a.name, url: a.browser_download_url, size: a.size };
  }
  return out;
}

export async function latestRelease(signal?: AbortSignal): Promise<ReleaseResult> {
  if (!/^[\w.-]+\/[\w.-]+$/.test(RELEASES_REPO)) return { state: 'unconfigured' };
  try {
    const res = await fetch(`https://api.github.com/repos/${RELEASES_REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' }, signal });
    if (res.status === 404) return { state: 'none', repoUrl: `https://github.com/${RELEASES_REPO}` };
    if (res.status === 403 || res.status === 429) return { state: 'error', message: 'GitHub is rate-limiting this network; try again in a few minutes.' };
    if (!res.ok) return { state: 'error', message: `GitHub answered ${res.status}.` };
    const j = await res.json();
    return {
      state: 'ok',
      release: { version: String(j.tag_name ?? ''), publishedAt: String(j.published_at ?? ''), pageUrl: String(j.html_url ?? `https://github.com/${RELEASES_REPO}/releases`), assets: classifyAssets(Array.isArray(j.assets) ? j.assets : []) },
    };
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    return { state: 'error', message: 'Could not reach GitHub.' };
  }
}

export function detectPlatform(): 'windows' | 'android' | 'linux' | 'other' {
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return 'android';
  if (/Windows/i.test(ua)) return 'windows';
  if (/Linux|X11|CrOS/i.test(ua)) return 'linux';
  return 'other';
}

export const fmtSize = (b: number) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
