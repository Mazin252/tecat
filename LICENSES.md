# Licences

Tecat is released under the MIT licence and is completely free.

## Runtime dependencies (web)
| Package | Version | Licence |
|---|---|---|
| react, react-dom | 19.3.1 | MIT |
| scheduler | 0.28.0 | MIT |
| @tauri-apps/api | 2.13.0 | Apache-2.0 OR MIT |
| ws (relay server) | 8.23.3 | MIT |
| better-auth (accounts server) | 1.7.31 | MIT |
| youtubei.js (YouTube.js, music catalogue) | 18.3.0 | MIT |
| fflate (reads Takeout ZIP files) | 0.8.4 | MIT |

## Build and test tools
vite 8.4.4 (MIT), @vitejs/plugin-react 6.3.1 (MIT), typescript 7.0.2 (Apache-2.0), vitest 5.1.2 (MIT), playwright-core (Apache-2.0), @tauri-apps/cli (Apache-2.0 OR MIT).

## Desktop shell (Rust crates, declared in src-tauri/Cargo.toml)
tauri 2, tauri-build, tauri-plugin-updater, tauri-plugin-single-instance, tauri-plugin-localhost (Apache-2.0 OR MIT); serde, serde_json (MIT OR Apache-2.0); keyring 3 (MIT OR Apache-2.0); discord-rich-presence 0.2 (MIT); memory-stats 1 (MIT OR Apache-2.0). Run `cargo about` or `cargo license` after the first desktop build for the full transitive list.

## Third-party services
YouTube (YouTube API Services Terms of Service and Developer Policies) and Discord (Developer Terms of Service and Policy) apply to the API key, OAuth clients and applications **you** register. Tecat does not ship credentials, does not download or re-stream YouTube media, and does not automate user accounts. YouTube and Discord are trademarks of their owners; Tecat is not affiliated with them.
