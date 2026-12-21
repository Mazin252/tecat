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
  /** Long random string: signs session cookies and encrypts permission tokens (Better Auth). */
  BETTER_AUTH_SECRET?: string;
  /** Where the YouTube Music catalogue (api/music.ts) runs, when this Worker also serves the website. */
  MUSIC_ORIGIN?: string;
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

export function appOrigin(req: Request, env: Env): string {
  return (env.APP_ORIGIN || new URL(req.url).origin).replace(/\/+$/, '');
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

export const now = () => Date.now();
