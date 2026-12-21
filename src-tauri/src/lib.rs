//! Tecat native shell.
//!
//! Exposes a deliberately small IPC surface to the web UI:
//!   * `secret_set` / `secret_get` / `secret_delete` — OS keychain storage
//!   * `presence_set` / `presence_clear`             — Discord Rich Presence (local IPC)
//!   * `process_memory`                               — measured resident memory
//! Everything else (UI, playback through the official YouTube player, rooms)
//! runs in the webview and is shared with the web build.

/// Desktop-only native features (Windows / Linux). Android uses the shared web
/// code paths: encrypted WebCrypto vault for secrets, no Rich Presence.
#[cfg(desktop)]
mod desktop {
    use std::sync::Mutex;

    use discord_rich_presence::{activity, DiscordIpc, DiscordIpcClient};
    use serde::{Deserialize, Serialize};
    use tauri::{Manager, State};

    const KEYCHAIN_SERVICE: &str = "app.tecat.desktop";
    const ALLOWED_SECRETS: [&str; 4] = ["ytApiKey", "discordToken", "googleToken", "webhookUrl"];

    fn check_secret_name(key: &str) -> Result<(), String> {
        if ALLOWED_SECRETS.contains(&key) {
            Ok(())
        } else {
            Err("unknown secret name".into())
        }
    }

    #[tauri::command]
    fn secret_set(key: String, value: String) -> Result<(), String> {
        check_secret_name(&key)?;
        if value.len() > 8192 {
            return Err("secret too large".into());
        }
        keyring::Entry::new(KEYCHAIN_SERVICE, &key)
            .and_then(|e| e.set_password(&value))
            .map_err(|e| e.to_string())
    }

    #[tauri::command]
    fn secret_get(key: String) -> Result<Option<String>, String> {
        check_secret_name(&key)?;
        let entry = keyring::Entry::new(KEYCHAIN_SERVICE, &key).map_err(|e| e.to_string())?;
        match entry.get_password() {
            Ok(v) => Ok(Some(v)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }

    #[tauri::command]
    fn secret_delete(key: String) -> Result<(), String> {
        check_secret_name(&key)?;
        let entry = keyring::Entry::new(KEYCHAIN_SERVICE, &key).map_err(|e| e.to_string())?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(e.to_string()),
        }
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct PresencePayload {
        client_id: String,
        details: String,
        state: String,
        large_image: Option<String>,
        large_text: Option<String>,
        start_timestamp: Option<i64>,
        end_timestamp: Option<i64>,
        button_label: Option<String>,
        button_url: Option<String>,
    }

    #[derive(Default)]
    struct Presence {
        client: Option<DiscordIpcClient>,
        client_id: String,
    }

    fn truncate(s: &str, max: usize) -> String {
        s.chars().take(max).collect()
    }

    #[tauri::command]
    fn presence_set(payload: PresencePayload, presence: State<'_, Mutex<Presence>>) -> Result<(), String> {
        if !payload.client_id.chars().all(|c| c.is_ascii_digit()) || payload.client_id.len() > 25 {
            return Err("invalid Discord application id".into());
        }
        let mut p = presence.lock().map_err(|_| "presence lock poisoned")?;
        // (Re)connect when needed or when the application id changed.
        if p.client.is_none() || p.client_id != payload.client_id {
            if let Some(mut old) = p.client.take() {
                let _ = old.close();
            }
            let mut client = DiscordIpcClient::new(&payload.client_id).map_err(|e| e.to_string())?;
            client.connect().map_err(|e| format!("Discord app not running or not reachable: {e}"))?;
            p.client = Some(client);
            p.client_id = payload.client_id.clone();
        }

        let details = truncate(&payload.details, 128);
        let state = truncate(&payload.state, 128);
        let large_image = payload.large_image.as_deref().map(|s| truncate(s, 256));
        let large_text = payload.large_text.as_deref().map(|s| truncate(s, 128));
        let button_label = payload.button_label.as_deref().map(|s| truncate(s, 32));
        let button_url = payload.button_url.as_deref().filter(|u| u.starts_with("https://")).map(|s| truncate(s, 512));

        let mut act = activity::Activity::new().details(&details).state(&state);
        let mut assets = activity::Assets::new();
        if let Some(img) = large_image.as_deref() {
            assets = assets.large_image(img);
        }
        if let Some(txt) = large_text.as_deref() {
            assets = assets.large_text(txt);
        }
        act = act.assets(assets);
        let mut ts = activity::Timestamps::new();
        if let Some(s) = payload.start_timestamp {
            ts = ts.start(s);
        }
        if let Some(e) = payload.end_timestamp {
            ts = ts.end(e);
        }
        act = act.timestamps(ts);
        if let (Some(label), Some(url)) = (button_label.as_deref(), button_url.as_deref()) {
            act = act.buttons(vec![activity::Button::new(label, url)]);
        }

        let client = p.client.as_mut().expect("connected above");
        if let Err(e) = client.set_activity(act) {
            // Discord was closed since we connected: drop the client so the next call reconnects.
            p.client = None;
            return Err(format!("Discord connection lost: {e}"));
        }
        Ok(())
    }

    #[tauri::command]
    fn presence_clear(presence: State<'_, Mutex<Presence>>) -> Result<(), String> {
        let mut p = presence.lock().map_err(|_| "presence lock poisoned")?;
        if let Some(client) = p.client.as_mut() {
            if client.clear_activity().is_err() {
                p.client = None;
            }
        }
        Ok(())
    }

    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct MemoryInfo {
        rss_bytes: u64,
    }

    #[tauri::command]
    fn process_memory() -> Result<MemoryInfo, String> {
        memory_stats::memory_stats()
            .map(|m| MemoryInfo { rss_bytes: m.physical_mem as u64 })
            .ok_or_else(|| "memory statistics unavailable on this platform".into())
    }


    /// The UI is served from http://localhost:PORT (tauri-plugin-localhost) because
    /// the official YouTube embedded player needs a normal http(s) origin/referrer;
    /// it also makes the Discord OAuth redirect (http://localhost:PORT/community) work.
    pub const UI_PORT: u16 = 14523;

    pub fn builder() -> tauri::Builder<tauri::Wry> {
        tauri::Builder::default()
            .plugin(tauri_plugin_localhost::Builder::new(UI_PORT).build())
            .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.set_focus();
                }
            }))
            .plugin(tauri_plugin_updater::Builder::new().build())
            .manage(Mutex::new(Presence::default()))
            .setup(|app| {
                let url: tauri::Url = format!("http://localhost:{UI_PORT}").parse().expect("valid url");
                tauri::WebviewWindowBuilder::new(app, "main", tauri::WebviewUrl::External(url))
                    .title("Tecat")
                    .inner_size(1360.0, 860.0)
                    .min_inner_size(820.0, 600.0)
                    // Keep audio and timers running at full speed when minimised (Tauri >= 2.3).
                    .background_throttling(tauri::utils::config::BackgroundThrottlingPolicy::Disabled)
                    .build()?;
                Ok(())
            })
            .invoke_handler(tauri::generate_handler![
                secret_set,
                secret_get,
                secret_delete,
                presence_set,
                presence_clear,
                process_memory
            ])
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(desktop)]
    let builder = desktop::builder();

    #[cfg(mobile)]
    let builder = tauri::Builder::default().setup(|app| {
        tauri::WebviewWindowBuilder::new(app, "main", tauri::WebviewUrl::App("index.html".into())).build()?;
        Ok(())
    });

    builder
        .run(tauri::generate_context!())
        .expect("error while running Tecat");
}
