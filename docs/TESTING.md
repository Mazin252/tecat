# Testing — what ran and what it showed

All numbers below were measured on 2026-12-17 on the build machine (Windows 11, headless Chrome). Nothing is estimated.

## Automated suites
| Command | What | Result |
|---|---|---|
| `npm test` | 49 unit + integration tests: queue logic, room reducer (votes, idempotent advance, host hand-over, pruning, vote-skip), peer-message validation (hostile input), link/credential validation, stats, YouTube Data API client with mocked network (quota, auth header, network failure), vault encryption (round-trip, fresh IV, non-extractable key, tamper detection), relay over real sockets (room isolation, bad codes, flood rate-limit, reconnection, cleanup) | 49 / 49 pass |
| `npm run e2e` | Production build in Chrome: navigation of all pages, direct deep-link load, stats from history, accessible names on all controls, a listening room between two windows (join, chat, shared now-playing, collaborative queue, votes, reactions, host leaving), light theme, reduced motion, 900 px layout, frame rate, no uncaught errors | 24 / 24 pass |
| `npm run probe:live` | Real services, no accounts: official YouTube player playback, oEmbed, thumbnail CORS, Discord API CORS, webhook CORS, full-screen and mini player keeping the same visible player | all reachable; playback progressed past 30 s and kept playing in the mini player (same player instance) |
| `npm audit` | dependency vulnerabilities | 0 found |

## Measured performance (web build, headless Chrome)
* JS heap after launch (before the YouTube player loads): **4.5 MB**
* Idle frame rate: **58–60 fps**
* Bundle: main JS 315 KB (99 KB gzip), CSS 50 KB (11 KB gzip); each page is a separate lazy chunk of 3–13 KB.

## Not yet tested (needs things this environment does not have)
* Desktop shell compile/run on Windows and Linux (no Rust toolchain here) — run the CI pipeline.
* Real Discord OAuth sign-in and Rich Presence (needs your Discord application + Discord app running).
* Google sign-in (needs your OAuth client).
* Memory of the packaged desktop app (target < 200 MB idle) — measure with the in-app Performance panel, which reads the process's real resident memory on desktop.
* Screen-reader walkthrough (automated name checks only so far).
