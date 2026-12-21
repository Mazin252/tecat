-- Tecat cloud database (Cloudflare D1 / SQLite).
-- Every private row is keyed by user_id; the API only ever reads rows for the
-- signed-in session's user, so users' data is isolated.

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  display_name TEXT,
  avatar TEXT,
  email TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Linked Google / Discord accounts. Tokens are AES-256-GCM encrypted with a
-- server secret (TOKEN_KEY) and never sent to the browser.
CREATE TABLE IF NOT EXISTS accounts (
  provider TEXT NOT NULL,
  provider_user_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email TEXT,
  name TEXT,
  avatar TEXT,
  scopes TEXT,
  access_token TEXT,
  refresh_token TEXT,
  expires_at INTEGER,
  profile TEXT,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (provider, provider_user_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS accounts_user_provider ON accounts(user_id, provider);

-- Only a SHA-256 hash of each session id is stored.
CREATE TABLE IF NOT EXISTS sessions (
  id_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  user_agent TEXT
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);

-- Short-lived OAuth state (CSRF protection, PKCE verifier and OIDC nonce stay server-side).
CREATE TABLE IF NOT EXISTS oauth_states (
  state TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  verifier TEXT,
  nonce TEXT,
  return_to TEXT,
  link_user_id TEXT,
  scopes TEXT,
  created_at INTEGER NOT NULL
);

-- Synced library: settings, favorites, playlists, listening history.
CREATE TABLE IF NOT EXISTS user_data (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Listening rooms seen by the relay (for cleanup and stats; room state lives in the Durable Object).
CREATE TABLE IF NOT EXISTS rooms (
  code TEXT PRIMARY KEY,
  last_active INTEGER NOT NULL,
  connections INTEGER NOT NULL DEFAULT 0
);
