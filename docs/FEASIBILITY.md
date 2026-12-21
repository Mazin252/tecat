# Tecat — technical feasibility report

*Phase 1 output. Date: 2026-12-17. Tecat is completely free (no subscriptions, paid tiers or Tecat ads).*

This report records what can be integrated **through official, documented, permitted interfaces**, what was verified live, and what is restricted or unavailable. Nothing below relies on bypassing DRM, authentication, subscriptions, rate limits or platform security, and no ordinary Discord user account is automated.

## 1. YouTube / YouTube Music

| Area | Finding |
|---|---|
| Public API for YouTube **Music** | None. YouTube Music's own client uses private endpoints; using them (as unofficial libraries do) would violate the YouTube Terms of Service. **Not used.** |
| Playback | **YouTube IFrame Player API** (official). The audio/video stays inside YouTube's own player, so ads, region locks, age gates, account and Premium rules are enforced by YouTube. Tecat cannot and does not extract audio streams. |
| Catalogue | **YouTube Data API v3**: `search` (video/channel/playlist, `videoCategoryId=10` music), `videos`, `channels`, `playlists`, `playlistItems`. Requires an API key (free, daily quota ≈ 10 000 units; each search costs 100 units — Tecat runs 3 searches + 1 videos call per query). |
| Account data | Google OAuth (Google Identity Services token model) with **`youtube.readonly`** only: the user's playlists (`playlists?mine=true`) and liked videos (`videos?myRating=like`). Write scopes are not requested. |
| Recommendations | The Data API removed `relatedToVideoId` (2023). Tecat builds **local** recommendations from listening history (searches the user's most-played artist). |
| Background playback | Allowed while the app is open; the embedded player must remain visible (Tecat keeps a video dock / mini player on screen). Screen-off/locked playback is not offered. |
| Player visibility size | Tecat keeps the player at 356×200 (290×200 next to the side panel) as an estimate of the policy minimum — **open question**, see §6. |
| Desktop webview | YouTube's embed needs a normal http(s) origin/referrer; the desktop shell therefore serves the UI from `http://localhost:14523` via the official `tauri-plugin-localhost`. |

**Verified live (tests-e2e/probe-live.mjs):** a public video loaded in the official player from a `http://localhost` origin and playback progressed past 30 s; YouTube oEmbed returned the title; `i.ytimg.com` thumbnails are CORS-readable (artwork colour extraction works).

## 2. Discord

| Area | Finding |
|---|---|
| Account connection | **OAuth2** (implicit grant, scopes `identify guilds`) using the user's own Discord application ID. Gives profile + server list. Token kept encrypted; revocation via `/oauth2/token/revoke` plus local deletion. |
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
| Search, artists, albums/playlists | Supported | Data API v3 with user's key or Google sign-in |
| Your YouTube playlists & likes | Supported | `youtube.readonly` |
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
