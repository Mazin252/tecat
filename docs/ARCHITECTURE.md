# Tecat — architecture

## 1. Shape

```
┌──────────────── Tauri 2 shell (Rust, src-tauri/) ────────────────┐
│ keychain secrets · Discord Rich Presence (IPC) · memory stats     │
│ single-instance · signed updater · localhost UI server            │
│ ┌───────────── webview: React 19 + TypeScript (src/) ───────────┐ │
│ │ UI system · music engine · communication engine · rooms       │ │
│ └───────────────────────────────────────────────────────────────┘ │
└───────────────────────────────────────────────────────────────────┘
       │ YouTube IFrame player / YouTube Music catalogue / Google OAuth
       │ Discord OAuth2 REST / webhooks          │ optional WebSocket relay (server/)
```

The same front end is also a static website (`dist/`). Native-only features detect the shell (`src/core/platform.ts`) and report themselves unavailable in the browser instead of pretending.

## 2. Modules → code

| Module | Code |
|---|---|
| Music engine | `src/music/queue.ts` (pure queue logic), `src/music/controller.ts`, `src/music/ytmusic.ts` (catalogue), `src/music/importer.ts`, `src/music/takeout.ts`, `src/music/youtube.ts` (private library) |
| Audio manager | `src/music/engine.ts` (YouTube IFrame player + `<audio>` for local files) |
| Communication engine | `src/social/discord.ts`, `src/social/share.ts` |
| Integration layer | `src/social/roomModel.ts`, `src/social/rooms.ts`, `src/social/roomBridge.ts` |
| Authentication manager | `worker/auth.ts` (Better Auth), `src/core/server.ts`, `src/music/google.ts`, `src/social/discord.ts` |
| Notification manager | toasts in `src/core/store.ts` + `src/ui/common.tsx`, system notifications in `controller.ts` |
| Local database | `src/core/db.ts` (IndexedDB), `src/core/store.ts` (persisted state) |
| Secure storage | `src/core/vault.ts` (AES-GCM, non-extractable key) / OS keychain in `src-tauri/src/lib.rs` |
| UI system | `src/ui/**`, `src/styles/global.css` |
| Presence manager | `src/social/presence.ts` + Rust `presence_set/clear` |
| Settings manager | `src/core/store.ts` (`Settings`), `src/ui/pages/Settings.tsx` |
| Update manager | `tauri-plugin-updater` (signed `latest.json` from releases) |
| Privacy | `src/core/privacy.ts` (revoke, disconnect, wipe) |

## 3. Significant decisions

1. **Tauri + React/TS** as requested. Desktop and web share one UI; Rust holds only what a page cannot do.
2. **IndexedDB/localStorage instead of SQLite.** Library data is small (playlists, favorites, ≤2000 history rows) and must work identically in the browser build. `tauri-plugin-sql` (SQLite) can replace `core/db.ts` on desktop without UI changes if data grows.
3. **YouTube Music only.** `api/music.ts` (Vercel Function) serves the public catalogue, songs only; the app never lists ordinary videos. Private data is read only through Google's official API with permission (see FEASIBILITY.md).
4. **Rooms are event-sourced.** Every peer applies the same validated events to a deterministic reducer (`roomModel.reduce`); the host answers joins with a snapshot. Advances carry the current item id so duplicates are ignored. Positions are re-based to the receiver's clock; players re-seek when drift > 2.5 s.
5. **Peer input is untrusted.** `parseEvent` validates every field, cleans text, allows only known emoji, only YouTube tracks with valid ids, and only https artwork from known hosts.
6. **Secrets never in plaintext.** Browser: AES-256-GCM with a non-extractable WebCrypto key in IndexedDB. Desktop: OS keychain; Rust accepts only the four known secret names.
7. **Strict CSP** in `index.html` and `tauri.conf.json`; capability file grants the window `core:default` + `updater:default` only, and only for the app's own origin.
8. **UI served from localhost on desktop** so YouTube's embed and Discord OAuth redirect work with a normal origin.
9. **Performance:** lazy-loaded pages, the YouTube API is loaded only when something plays, progress ticks slow to 2 s while hidden, the perf meter runs only while visible, low-performance mode removes blur/animated layers, reduced-motion honours the OS.

## 4. State

A single external store (`useSyncExternalStore`) with selector hooks; persistence is debounced (400 ms) and limited to non-secret slices.

## 5. Room protocol (JSON over BroadcastChannel or WebSocket)

`join · leave · heartbeat(15 s) · request-state · snapshot · add · remove · vote(±1/0) · react · chat · control(play|pause|seek) · advance(fromUid) · settings · dj`.
Members silent for 45 s are pruned; if the host leaves, the earliest-joined member becomes host. Vote-skip: thumbs-down from half the room lets anyone advance.

## 6. Relay (`server/relay.mjs`)

Fan-out by `?room=CODE`, 64 KB message cap, per-connection token bucket (8 msg/s, burst 30), 50 members per room, ping/pong eviction, optional `ALLOWED_ORIGINS`. Stores nothing.

## 7. Accounts (`worker/`, Cloudflare Workers + D1, free plan)

* [Better Auth](https://github.com/better-auth/better-auth) (MIT), self-hosted in the Worker. Its tables live in the project's own D1 database.
* **Signing in** (Google `openid email profile`, Discord `identify email`) is separate from **permissions** (`youtube`, `discord-servers`), which can only be linked by a signed-in person and can never be used to sign in. Sign-in tokens are not stored; permission tokens are stored encrypted and never reach the browser.
* Sessions last 30 days (HttpOnly cookie), can be ended on other devices, and deleting an account needs a sign-in from the last 24 hours. New people register by signing in.
* The website on Vercel proxies `/api/*` to the Worker, so cookies and OAuth callbacks belong to the website's address. `/api/music` stays on Vercel. Rooms connect to the Worker directly.
* Callback addresses: `/api/auth/callback/google`, `/youtube`, `/discord`, `/discord-servers`.

## 8. Playlist sync and Takeout

`src/music/importer.ts` remembers which songs the online playlist had at the last sync and applies only what changed there, so edits made in Tecat stay. An empty, private or failed answer never removes saved songs. `src/music/takeout.ts` recognises files by content, because Takeout translates file names.

## 9. Bot design (experimental, not shipped)

A Discord bot (operator-hosted, token held server-side) could register slash commands `/tecat room create|queue|now`. It would create rooms on the relay and post invite links/embeds; it must not play YouTube audio in voice channels (that would re-stream protected audio). Requires: hosting, bot token, `applications.commands` scope.
