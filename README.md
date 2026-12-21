# Tecat

A completely free social music app: bring your YouTube Music playlists (link or Google Takeout), play them through YouTube's official player, share it into Discord, and listen together in rooms with a shared queue, votes, reactions and chat.

## Run the website
```bash
npm install
npm run build
npx serve dist        # serve the dist/ folder with any static web server
```
Opening `dist/index.html` straight from disk won't work — serve the folder.

## Put the website online (with the download page)
The site is static files plus one small function, `api/music.ts` (YouTube Music catalogue), made for Vercel's free plan:
* build command `npm run build`, output folder `dist`
* environment variables:
  * `VITE_RELEASES_REPO=your-github-name/tecat` — the download page (`/download`) then lists the newest Windows, Android and Linux files from that repository's Releases
  * `VITE_GOOGLE_CLIENT_ID=…apps.googleusercontent.com` — so visitors just press “Sign in with Google” (add the site's https address as an authorised JavaScript origin in Google Cloud)
  * `VITE_DISCORD_CLIENT_ID=…` — optional, for “Connect Discord”

Pushing a tag such as `v0.2.0` runs the pipelines that build the EXE/MSI/AppImage/DEB (`release.yml`) and the APK (`android.yml`) and attach them to that release — the download page picks them up automatically.

## Tests
```bash
npm test              # unit + integration tests
npm run e2e           # browser end-to-end test (needs Chrome or Edge installed)
npm run probe:live    # checks the real YouTube/Discord endpoints (needs internet)
```

## Desktop app
Tauri 2 shell in `src-tauri/`; see `docs/INSTALL.md` for building installers (Windows EXE/MSI/portable, AppImage, DEB, Arch) and `.github/workflows/release.yml` for the signed release pipeline.

## Rooms across devices
`npm run relay` starts the WebSocket relay (`server/relay.mjs`). Without it, rooms connect windows on the same device.

## Docs
* `docs/FEASIBILITY.md` — research, capability matrix, limits
* `docs/ARCHITECTURE.md` — modules and decisions
* `docs/INSTALL.md` — install, uninstall, connecting your own keys
* `docs/TESTING.md` — what was tested and measured
* `LICENSES.md`
