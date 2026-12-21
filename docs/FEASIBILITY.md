# Tecat — technical feasibility report

*Phase 1 output. Date: 2026-12-17. Tecat is completely free (no subscriptions, paid tiers or Tecat ads).*

This report records what can be integrated **through official, documented, permitted interfaces**, what was verified live, and what is restricted or unavailable. The one exception, the public YouTube Music catalogue, is marked as unofficial below. Nothing relies on bypassing DRM, authentication, subscriptions, rate limits or platform security, and no ordinary Discord user account is automated.

## 1. YouTube / YouTube Music

| Area | Finding |
|---|---|
| Public API for YouTube **Music** | None from Google. Tecat reads the **public** catalogue (search, charts, artists, albums, public and unlisted playlists) anonymously through YouTube Music's own web interface with [YouTube.js](https://github.com/LuanRT/YouTube.js) (MIT), in `api/music.ts`. This interface is **unofficial**: it can change or be blocked without notice, and YouTube's terms do not offer it to third parties. No account, cookie, key or token is ever sent to it, and private data is never read this way. |
| Music only | Each item has a `musicVideoType` (rules as documented by [ytmusicapi](https://github.com/sigma67/ytmusicapi), MIT). Official audio and official music videos are kept; user uploads only if YouTube Music itself lists them as a song; everything else is dropped. |
| Playback | **YouTube IFrame Player API** (official). The audio/video stays inside YouTube's own player, so ads, region locks, age gates, account and Premium rules are enforced by YouTube. Tecat cannot and does not extract audio streams. |
| Private library | Optional and separate from signing in: Google OAuth with **`youtube.readonly`** and the YouTube Data API v3 (own playlists, likes, follows; then reduced to music). This is a *sensitive* scope: **Google must verify the app** before everyone can use it. Until then only listed test accounts can (100 at most). |
| Without that permission | Public/unlisted playlist **links** (kept in sync) and **Google Takeout** files (private playlists, saved songs, history; read on the device). |
| Recommendations | Built on the device from history, favorites and imported music, with charts and artist pages from the public catalogue. |
| Background playback | Allowed while the app is open; the embedded player must remain visible (Tecat keeps a video dock / mini player on screen). Screen-off/locked playback is not offered. |
| Player visibility size | Tecat keeps the player at 356×200 (290×200 next to the side panel) as an estimate of the policy minimum — **open question**, see §6. |
| Desktop webview | YouTube's embed needs a normal http(s) origin/referrer; the desktop shell therefore serves the UI from `http://localhost:14523` via the official `tauri-plugin-localhost`. |

**Verified live (tests-e2e/probe-live.mjs):** a public video loaded in the official player from a `http://localhost` origin and playback progressed past 30 s; YouTube oEmbed returned the title; `i.ytimg.com` thumbnails are CORS-readable (artwork colour extraction works).

## 2. Discord

| Area | Finding |
|---|---|
| Account connection | **OAuth2** on the Tecat server: `identify email` to sign in, and `guilds` only as a separate optional permission. (Without the server: implicit grant with your own application ID.) Token kept encrypted; revocation via `/oauth2/token/revoke` plus local deletion. |
| Server channels, messages, DMs, voice | **Unavailable to apps acting as a user.** Reading/sending a user's messages or joining voice as the user requires automating the account ("self-bot"), which Discord forbids. Tecat links to `https://discord.com/channels/<guild>` to open the official app instead. |
| Sharing into channels | **Channel webhooks** created by the user (Server → Integrations). Execute-webhook is documented and verified CORS-readable from a web page. |
| Rich Presence | Only via the **local Discord client's IPC socket** — reachable from native code, not from a web page. Implemented in the Tauri shell (Rust `discord-rich-presence`). Web build reports "unavailable" rather than faking it. |
| Friends' activity | Not exposed to third-party apps. Tecat shows activity of people in your listening rooms. |
| Bot music commands | Possible with a separately hosted bot (gateway + slash commands) that posts room links; a bot must **not** stream YouTube audio into voice. Designed (docs/ARCHITECTURE.md §7), **not shipped**: it needs hosting and a bot token owned by the operator. |
| Embedded App SDK (Activities) | Officially supported way to run inside Discord voice calls; requires Discord's app review and a hosted backend. Recorded as a future option. |

**Verified live:** `GET /api/v10/users/@me` with an invalid token returns a readable 401 from a browser origin (CORS permitted); webhook POST with an invalid token returns a readable 404. Full OAuth sign-in needs the user's own Discord application and was **not** run.

## 3. Listening rooms (original feature)

Only control messages (track id, play/pause/seek, votes, reactions, chat) are exchanged; each listener plays from their **own** YouTube player — no audio is redistributed.

* Same device: `BroadcastChannel` (no server). Verified end-to-end with two windows.
* Across devices: a minimal WebSocket relay (`server/relay.mjs`, rate-limited, origin allow-list, no storage). Verified with real sockets on localhost; **public hosting is up to the operator**.

## 4. Capability matrix

| Feature | Status | How |
|---|---|---|
| Price | Supported | Free — no subscriptions or paid tiers |
| Play YouTube music | Supported | Official IFrame player (verified live) |
| Search, charts, artists, albums, playlists | Supported (unofficial interface) | Public YouTube Music catalogue, no sign-in |
| Import and sync a playlist link; Takeout import | Supported | No Google permission needed |
| Google / Discord sign-in | Supported | Name, picture, email only; no sensitive scopes |
| Private playlists, likes, artists automatically | Needs Google's verification | `youtube.readonly`, optional |
| YouTube Music library / uploads / Premium-only audio | Unavailable | No public API |
| Official recommendations | Restricted | Local recommendations instead |
| Background / screen-off playback | Restricted | Visible player required |
| Queue, shuffle, repeat, favorites, playlists, history | Supported | Local |
| Media keys / OS media controls | Supported | Media Session API |
| Mini-player | Supported | In-app compact mode keeping the player visible |
| Own audio files ("Downloads") | Supported | Local only, never shared |
| Discord sign-in, profile, servers | Supported | OAuth2 `identify guilds` |
| Share songs/playlists/invites | Supported | Channel webhook (verified CORS) |
| Rich Presence | Desktop app | Local IPC via Rust |
| Open servers/channels | Supported | Official deep links |
| Messages, DMs, voice as the user | Unavailable | Would require forbidden self-bot automation |
| Bot music commands | Experimental | Designed, not shipped |
| Rooms, collaborative queue, votes, reactions, chat | Supported | BroadcastChannel / relay |
| Friends' activity | Restricted | Room members only |

## 5. Licensing

All runtime dependencies are MIT or Apache-2.0/MIT (see LICENSES.md). Tecat is MIT. YouTube API Services Terms and Discord Developer Terms apply to whoever registers the API key / applications; Tecat ships none of its own.

## 6. Open questions

* Exact minimum embedded-player size in the current YouTube Developer Policies (estimate used: 200 px height).
* Desktop shell has not been compiled here (no Rust toolchain in the build environment); CI pipeline is provided.
* "Sputnik OS": base distribution unknown — AppImage (glibc-based x86_64) and .deb are the targets most likely to work.
* Relay hosting location for cross-device rooms.
