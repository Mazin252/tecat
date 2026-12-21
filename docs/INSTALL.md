# Installing Tecat

Tecat is completely free.

## Web build
```bash
npm install
npm run build        # outputs dist/
npx serve dist       # or any static web server; opening dist/index.html from disk will not work
```

## Desktop (from releases)
| Platform | File | Install | Uninstall |
|---|---|---|---|
| Windows 10/11 | `Tecat_x.y.z_x64-setup.exe` (per-user) | run it | Settings → Apps → Tecat → Uninstall |
| Windows 10/11 | `Tecat_x.y.z_x64_en-US.msi` | run it (admin) | Settings → Apps, or `msiexec /x` |
| Windows portable | `Tecat-portable.exe` | run directly (needs WebView2, preinstalled on Win 11) | delete the file and `%LOCALAPPDATA%\app.tecat.desktop` |
| Debian / Ubuntu | `tecat_x.y.z_amd64.deb` | `sudo apt install ./tecat_*.deb` | `sudo apt remove tecat` |
| Any glibc Linux (incl. Sputnik OS if glibc-based) | `tecat_x.y.z_amd64.AppImage` | `chmod +x` and run | delete the file and `~/.local/share/app.tecat.desktop` |
| Arch / Arch-based | `tecat-bin-x.y.z-1-x86_64.pkg.tar.zst` | `sudo pacman -U tecat-bin-*.pkg.tar.zst` | `sudo pacman -R tecat-bin` |

Updates are signed and offered by the built-in updater.

## Building the desktop app yourself
Prerequisites: Node 22+, Rust stable, and on Linux `libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf libdbus-1-dev`.
```bash
npm install
npx tauri signer generate -w ~/.tauri/tecat.key   # once; put the public key in src-tauri/tauri.conf.json
npx tauri build
```

## Connecting services (all optional, all your own keys)
1. **YouTube Music** — search, charts and playlist links need nothing.
2. **Your private library** — Google Cloud Console → enable *YouTube Data API v3* → create an OAuth client (Web application), authorised JavaScript origin = your site or `http://localhost:14523` → paste client ID → Connect. (Or import a Google Takeout file, which needs no setup.)
3. **Discord** — discord.com/developers → New Application → OAuth2 → add redirect `<your origin>/community` (desktop: `http://localhost:14523/community`) → paste the Application ID → Connect. The same ID enables Rich Presence in the desktop app.
4. **Share to a channel** — channel settings → Integrations → Webhooks → New → Copy URL → paste into Settings.
5. **Rooms across devices** — on a server: `PORT=8787 ALLOWED_ORIGINS=https://your.site npm run relay`, put TLS in front, enter `wss://…` in Settings.

## Removing your data
Settings → Privacy & data → **Delete all local data** revokes Discord/Google access and erases everything Tecat stored on the device.

## Install as an app right now (no build tools needed)
Open Tecat in Chrome or Edge on Windows, or Chrome on Android, and press **Install app** (or browser menu → *Install Tecat* / *Add to Home screen*). It opens in its own window with its own icon.

## Android APK
The `android-apk` workflow (`.github/workflows/android.yml`) builds the APK with Tauri 2 and saves it as a downloadable artifact. Add `ANDROID_KEYSTORE_*` secrets for a release-signed APK; otherwise it is debug-signed (sideload only).

## One-click "Sign in with Google"
Set `VITE_GOOGLE_CLIENT_ID` (and optionally `VITE_DISCORD_CLIENT_ID`) when building — in a `.env` file or as the `GOOGLE_CLIENT_ID` / `DISCORD_CLIENT_ID` repository secrets — so users only press the button. While the Google app is in "testing" mode, only listed test users can sign in; the `youtube.readonly` scope needs Google's verification for public release.

## Accounts server (Better Auth on Cloudflare's free plan)
`npm run cloud:setup` creates the D1 database, stores the secrets (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `BETTER_AUTH_SECRET`) and deploys. It then prints the `vercel.json` rewrite and the redirect addresses to register with Google and Discord.

For public registration, set the Google app to **In production**. Name, picture and email need no scope review. `youtube.readonly` stays limited to test accounts until Google has verified the app: list it only when you apply for that.
