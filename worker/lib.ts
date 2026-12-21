// Shared helpers for the Tecat Worker: responses, cookies, crypto, security.

export interface Env {
  DB: D1Database;
  ROOMS: DurableObjectNamespace;
  ASSETS?: Fetcher;
  APP_ORIGIN?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  DISCORD_CLIENT_ID?: string;
  DISCORD_CLIENT_SECRET?: string;
  /** base64 of 32 random bytes — encrypts OAuth tokens at rest. */
  TOKEN_KEY?: string;
}

export class HttpError extends Error {
  constructor(public status: number, public code: string, message?: string) {
    super(message ?? code);
  }
}

export const SECURITY_HEADERS: Record<string, string> = {
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
};

export function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SECURITY_HEADERS, ...headers },
  });
}

export function redirect(location: string, cookies: string[] = []): Response {
  const h = new Headers({ Location: location, 'Cache-Control': 'no-store', ...SECURITY_HEADERS });
  for (const c of cookies) h.append('Set-Cookie', c);
  return new Response(null, { status: 302, headers: h });
}

export function appOrigin(req: Request, env: Env): string {
  return (env.APP_ORIGIN || new URL(req.url).origin).replace(/\/+$/, '');
}

export const isSecure = (req: Request) => new URL(req.url).protocol === 'https:';

export const sessionCookieName = (req: Request) => (isSecure(req) ? '__Host-tecat_sid' : 'tecat_sid');
export const oauthCookieName = (req: Request) => (isSecure(req) ? '__Host-tecat_oauth' : 'tecat_oauth');

export function cookie(req: Request, name: string, value: string, maxAgeSec: number): string {
  const secure = isSecure(req) ? '; Secure' : '';
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure}`;
}

export function readCookie(req: Request, name: string): string | null {
  const raw = req.headers.get('Cookie') ?? '';
  for (const part of raw.split(/;\s*/)) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i) === name) return part.slice(i + 1);
  }
  return null;
}

// ---------------- crypto ----------------
const enc = new TextEncoder();
const dec = new TextDecoder();

export function b64url(bytes: ArrayBuffer | Uint8Array): string {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (const b of u) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromB64url(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

export const randomToken = (bytes = 32) => b64url(crypto.getRandomValues(new Uint8Array(bytes)));

export async function sha256(s: string): Promise<string> {
  return b64url(await crypto.subtle.digest('SHA-256', enc.encode(s)));
}

/** PKCE S256 challenge for a verifier. */
export const pkceChallenge = (verifier: string) => sha256(verifier);

let keyCache: { raw: string; key: CryptoKey } | null = null;
async function tokenKey(env: Env): Promise<CryptoKey> {
  const raw = env.TOKEN_KEY ?? '';
  if (keyCache?.raw === raw) return keyCache.key;
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(raw), (c) => c.charCodeAt(0));
  } catch {
    bytes = new Uint8Array();
  }
  if (bytes.length !== 32) throw new HttpError(500, 'server_misconfigured', 'TOKEN_KEY must be 32 random bytes in base64.');
  const key = await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
  keyCache = { raw, key };
  return key;
}

export async function encrypt(env: Env, plain: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await tokenKey(env), enc.encode(plain));
  return `v1.${b64url(iv)}.${b64url(ct)}`;
}

export async function decrypt(env: Env, sealed: string | null): Promise<string | null> {
  if (!sealed) return null;
  const [v, iv, ct] = sealed.split('.');
  if (v !== 'v1' || !iv || !ct) return null;
  try {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64url(iv) }, await tokenKey(env), fromB64url(ct));
    return dec.decode(pt);
  } catch {
    return null;
  }
}

/**
 * CSRF protection for state-changing API calls: the request must come from our
 * own origin and carry a custom header (which cross-site forms cannot set).
 */
export function assertSameOrigin(req: Request, env: Env) {
  if (req.headers.get('X-Tecat-Csrf') !== '1') throw new HttpError(403, 'csrf', 'Missing CSRF header.');
  const origin = req.headers.get('Origin');
  const site = req.headers.get('Sec-Fetch-Site');
  if (origin && origin !== appOrigin(req, env)) throw new HttpError(403, 'csrf', 'Cross-origin request blocked.');
  if (!origin && site && site !== 'same-origin') throw new HttpError(403, 'csrf', 'Cross-site request blocked.');
}

/** Only allow relative in-app return paths (prevents open redirects). */
export function safeReturn(p: string | null | undefined): string {
  if (!p || !p.startsWith('/') || p.startsWith('//') || p.startsWith('/\\') || p.startsWith('/api/')) return '/';
  return p.slice(0, 300);
}

export const now = () => Date.now();
