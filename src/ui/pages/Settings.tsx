import { ConnectLibrary, NeedsGoogleReview } from '../ImportMusic';
import { regionCode } from '../../music/recommend';
import { BUILD_GOOGLE_CLIENT_ID, BUILD_DISCORD_CLIENT_ID } from '../../config';
import { discordLoginAvailable, useDiscordOn } from '../../social/discord';
import { CloudAccount } from '../CloudAccount';
import { useEffect, useRef, useState } from 'react';
import { useApp, updateSettings, toast, setState, type ThemeMode } from '../../core/store';
import { Avatar, Badge, Modal, SectionHead, Toggle } from '../common';
import { disconnectGoogle } from '../../music/google';
import { startDiscordLogin, disconnectDiscord, saveWebhook, redirectUri, postToWebhook } from '../../social/discord';
import { isDiscordClientId, isGoogleClientId, isRelayUrl } from '../../core/validate';
import { deleteAllLocalData, disconnectAll, exportDiagnostics } from '../../core/privacy';
import { isDesktop, nativeMemory } from '../../core/platform';
import { storageEstimate } from '../../core/db';
import { updatePresence } from '../../social/presence';
import { cls } from '../util';
import { copyText } from '../../social/share';

const ACCENTS = ['#8b6cff', '#ff4d7d', '#22c7b8', '#4f8cff', '#ffb547', '#7ad94f', '#e46cff'];

export default function Settings() {
  const s = useApp((x) => x.settings);
  const secrets = useApp((x) => x.secrets);
  const discord = useApp((x) => x.discord);
  const discordOn = useDiscordOn();
  const google = useApp((x) => x.google);
  const presence = useApp((x) => x.presence);
  const [confirmWipe, setConfirmWipe] = useState(false);

  return (
    <div className="page settings">
      <div className="kicker">Settings</div>
      <h1 className="page-title">Make it yours</h1>

      <section className="glass-soft pad-lg">
        <SectionHead title="Profile" />
        <Field label="Display name" hint="Shown to people in your listening rooms.">
          <input className="field" value={s.displayName} maxLength={40} placeholder={discord.user?.global_name ?? 'Listener'} onChange={(e) => updateSettings({ displayName: e.target.value })} />
        </Field>
      </section>

      <section className="glass-soft pad-lg">
        <CloudAccount />
        <SectionHead kicker="Optional" title="YouTube Music library" />
        <div className="account-card">
          <Avatar src={google.user?.avatar} name={google.user?.name ?? 'G'} size={52} />
          <div className="tl-text">
            <b>
              {google.status === 'connected' ? (google.user?.name ?? 'Connected') : 'Not connected'} {google.status !== 'connected' && <NeedsGoogleReview />}
            </b>
            <span className="muted small">
              {google.status === 'connected' ? `${google.liked.length} liked songs · ${google.playlists.length} playlists · ${google.artists.length} artists` : google.error ?? 'Loads your private playlists, liked songs and artists (read-only). Separate from signing in. Playlist links and Takeout files work without it.'}
            </span>
          </div>
          {google.status === 'connected' ? (
            <button className="btn small ghost" onClick={disconnectGoogle}>
              Disconnect & revoke
            </button>
          ) : (
            <ConnectLibrary />
          )}
        </div>
        <details className="advanced">
          <summary>Advanced: Google client ID</summary>
          <Field label="Google OAuth client ID" hint={<>{BUILD_GOOGLE_CLIENT_ID ? 'This build already includes one; only fill this to use your own.' : 'Needed once to connect a library in this copy of Tecat.'} Create a “Web application” OAuth client in Google Cloud Console, enable YouTube Data API v3 and add <code>{window.location.origin}</code> as an authorised JavaScript origin.</>}>
            <input className={cls('field', s.googleClientId && !isGoogleClientId(s.googleClientId) && 'invalid')} value={s.googleClientId} placeholder={BUILD_GOOGLE_CLIENT_ID ? 'Built-in (leave empty)' : '123…apps.googleusercontent.com'} onChange={(e) => updateSettings({ googleClientId: e.target.value.trim() })} />
          </Field>
        </details>
      </section>

      <section className="glass-soft pad-lg">
        <SectionHead title="Playback" />
        <Toggle
          checked={s.resumeOnReturn}
          onChange={(v) => updateSettings({ resumeOnReturn: v })}
          label="Keep the music going in the background"
          hint="Music keeps playing when Tecat is minimised or you switch apps, and lock-screen and media keys keep working. Your own files always play in the background; if YouTube pauses a song on a phone while Tecat is hidden, Tecat continues it as soon as you come back."
        />
        <Toggle checked={s.autoplay} onChange={(v) => updateSettings({ autoplay: v })} label="Keep playing similar songs" hint="When your queue ends, Tecat continues with songs like the last one, from YouTube Music’s own radio." />
        <Toggle checked={s.lyrics} onChange={(v) => updateSettings({ lyrics: v })} label="Show lyrics" hint="Time-synced lyrics from LRCLIB, a free and open lyrics database." />
        <Field label="Trending region" hint={`Country code for “Trending songs for you”. Empty = automatic (${regionCode()}).`}>
          <input className="field short" value={s.trendingRegion} maxLength={2} placeholder={regionCode()} onChange={(e) => updateSettings({ trendingRegion: e.target.value.toUpperCase().replace(/[^A-Z]/g, '') })} />
        </Field>
      </section>

      <section className="glass-soft pad-lg">
        <SectionHead kicker={discordOn ? 'Accounts' : 'Optional'} title={discordOn ? 'Discord' : 'Share to a Discord channel'} />
        {discordOn && <><Field label="Discord application ID" hint={<>Create an application at discord.com/developers → OAuth2 and add this redirect: <button className="link-btn inline" onClick={() => copyText(redirectUri())}>{redirectUri()}</button></>}>
          <input className={cls('field', s.discordClientId && !isDiscordClientId(s.discordClientId) && 'invalid')} value={s.discordClientId} inputMode="numeric" placeholder={BUILD_DISCORD_CLIENT_ID ? 'Built-in (leave empty)' : '123456789012345678'} onChange={(e) => updateSettings({ discordClientId: e.target.value.trim() })} />
        </Field>
        <div className="row-gap">
          {discord.status === 'connected' ? (
            <>
              <Badge tone="ok">Signed in as {discord.user?.global_name ?? discord.user?.username}</Badge>
              <button className="btn small ghost" onClick={disconnectDiscord}>
                Disconnect & revoke
              </button>
            </>
          ) : (
            <button className="btn small discord" disabled={!discordLoginAvailable()} onClick={startDiscordLogin}>
              Connect Discord
            </button>
          )}
          {discord.error && <span className="warn small">{discord.error}</span>}
        </div></>}
        <SecretField
          label="Channel webhook (for sharing)"
          hint="In your Discord server: channel settings → Integrations → Webhooks → New Webhook → Copy URL. Anyone with this link can post to that channel, so it is stored encrypted."
          saved={secrets.webhook}
          placeholder="https://discord.com/api/webhooks/…"
          onSave={async (v) => ((await saveWebhook(v)) ? (toast(v ? 'Webhook saved (encrypted)' : 'Webhook removed', undefined, 'success'), true) : false)}
          invalidText="That isn’t a Discord webhook URL."
          extra={secrets.webhook && <button className="btn small ghost" onClick={() => postToWebhook({ title: 'Tecat is connected', description: 'Songs and room invites shared from Tecat will appear here.' })}>Send test</button>}
        />
        {discordOn && <Toggle
          checked={s.presence}
          onChange={(v) => {
            updateSettings({ presence: v });
            updatePresence();
          }}
          label="Show what I’m listening to on Discord (Rich Presence)"
          hint={presence.detail || 'Desktop app only.'}
        />}
      </section>

      <section className="glass-soft pad-lg">
        <SectionHead title="Appearance" />
        <Field label="Theme">
          <div className="seg">
            {(['dark', 'light', 'system'] as ThemeMode[]).map((t) => (
              <button key={t} className={cls(s.theme === t && 'on')} onClick={() => updateSettings({ theme: t })}>
                {t[0].toUpperCase() + t.slice(1)}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Accent colour">
          <div className="swatches">
            {ACCENTS.map((c) => (
              <button key={c} className={cls('swatch', s.accent === c && 'on')} style={{ background: c }} aria-label={`Accent ${c}`} onClick={() => updateSettings({ accent: c })} />
            ))}
            <label className="swatch custom" aria-label="Custom accent">
              <input type="color" value={s.accent} onChange={(e) => updateSettings({ accent: e.target.value })} />
            </label>
          </div>
        </Field>
        <Field label={`Glass strength — ${Math.round(s.glass * 100)}%`}>
          <input type="range" aria-label="Glass strength" min={0.2} max={0.9} step={0.05} value={s.glass} style={{ ['--pct' as string]: `${((s.glass - 0.2) / 0.7) * 100}%` }} onChange={(e) => updateSettings({ glass: Number(e.target.value) })} />
        </Field>
        <Field label={`Background blur — ${s.blur}px`}>
          <input type="range" aria-label="Background blur" min={0} max={40} step={1} value={s.blur} style={{ ['--pct' as string]: `${(s.blur / 40) * 100}%` }} onChange={(e) => updateSettings({ blur: Number(e.target.value) })} />
        </Field>
        <Toggle checked={s.dynamicColor} onChange={(v) => updateSettings({ dynamicColor: v })} label="Colours follow the album artwork" />
        <Field label="Motion">
          <div className="seg">
            {(['system', 'on', 'off'] as const).map((m) => (
              <button key={m} className={cls(s.reducedMotion === m && 'on')} onClick={() => updateSettings({ reducedMotion: m })}>
                {m === 'system' ? 'Follow system' : m === 'on' ? 'Reduced' : 'Full'}
              </button>
            ))}
          </div>
        </Field>
        <Toggle checked={s.lowPerf} onChange={(v) => updateSettings({ lowPerf: v })} label="Low-performance mode" hint="Turns off blur, animated backgrounds and shadows for older hardware." />
        <Toggle checked={s.communityPanel} onChange={(v) => updateSettings({ communityPanel: v })} label="Show the community panel" />
      </section>

      <section className="glass-soft pad-lg">
        <SectionHead title="Notifications" />
        <Toggle checked={s.notifications} onChange={(v) => updateSettings({ notifications: v })} label="In-app notifications" />
        <Toggle
          checked={s.systemNotifications}
          onChange={async (v) => {
            if (v && 'Notification' in window && Notification.permission !== 'granted') {
              const p = await Notification.requestPermission();
              if (p !== 'granted') return toast('Notifications blocked', 'Allow them in your browser or system settings.', 'error');
            }
            updateSettings({ systemNotifications: v });
          }}
          label="System notification when the song changes in the background"
          disabled={!('Notification' in window)}
        />
      </section>

      <section className="glass-soft pad-lg">
        <SectionHead title="Listening rooms" />
        <Field label="Relay server address (optional)" hint="Leave empty for rooms between windows on this device. For rooms across devices, run the included relay (npm run relay) on a server and enter its wss:// address.">
          <input className={cls('field', s.relayUrl && !isRelayUrl(s.relayUrl) && 'invalid')} value={s.relayUrl} placeholder="wss://relay.example.org" onChange={(e) => updateSettings({ relayUrl: e.target.value.trim() })} />
        </Field>
      </section>

      <section className="glass-soft pad-lg">
        <SectionHead title="Privacy & data" />
        <Toggle checked={s.diagnostics} onChange={(v) => updateSettings({ diagnostics: v })} label="Keep a diagnostic log on this device" hint="Off by default. Nothing is ever sent anywhere; you can export it yourself to report a problem." />
        <DiagLog />
        <div className="row-gap wrap">
          <button className="btn ghost" onClick={disconnectAll}>
            Disconnect all accounts
          </button>
          <button className="btn danger" onClick={() => setConfirmWipe(true)}>
            Delete all local data
          </button>
        </div>
      </section>

      <PerformancePanel />

      <section className="glass-soft pad-lg">
        <SectionHead title="Keyboard shortcuts" />
        <dl className="shortcuts">
          {[
            ['Space', 'Play / pause'],
            ['Ctrl + → / ←', 'Next / previous'],
            ['Ctrl + ↑ / ↓', 'Volume'],
            ['M', 'Mute'],
            ['L', 'Favorite current song'],
            ['F', 'Full player'],
            ['Ctrl + K', 'Search'],
            ['Media keys', 'Play, pause, next, previous'],
          ].map(([k, v]) => (
            <div key={k}>
              <dt>
                <kbd>{k}</kbd>
              </dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <p className="muted small">Tecat {__APP_VERSION__} · {isDesktop() ? 'Desktop app' : 'Web build'} · Completely free, no subscriptions · Open-source licences are listed in the project’s LICENSES file.</p>
      </section>

      {confirmWipe && (
        <Modal title="Delete everything on this device?" onClose={() => setConfirmWipe(false)}>
          <p className="muted">This signs you out of Discord and Google (revoking access), and erases your playlists, favorites, history, local audio files, keys and settings. It can’t be undone.</p>
          <div className="row-gap end">
            <button className="btn ghost" onClick={() => setConfirmWipe(false)}>
              Cancel
            </button>
            <button className="btn danger" onClick={deleteAllLocalData}>
              Delete everything
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="field-row">
      <div className="field-label">{label}</div>
      {children}
      {hint && <div className="field-hint">{hint}</div>}
    </div>
  );
}

function SecretField({ label, hint, saved, placeholder, onSave, invalidText, extra }: { label: string; hint: React.ReactNode; saved: boolean; placeholder: string; onSave: (v: string) => Promise<boolean>; invalidText: string; extra?: React.ReactNode }) {
  const [v, setV] = useState('');
  const [bad, setBad] = useState(false);
  return (
    <div className="field-row">
      <div className="field-label">
        {label} {saved ? <Badge tone="ok">Saved · encrypted</Badge> : <Badge>Not set</Badge>}
      </div>
      <form
        className="row-gap"
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await onSave(v);
          setBad(!ok);
          if (ok) setV('');
        }}
      >
        <input className={cls('field', bad && 'invalid')} type="password" autoComplete="off" spellCheck={false} value={v} placeholder={saved ? '•••••••• (hidden)' : placeholder} onChange={(e) => (setV(e.target.value), setBad(false))} />
        <button className="btn small" disabled={!v.trim()}>
          Save
        </button>
        {saved && (
          <button type="button" className="btn small ghost" onClick={() => onSave('')}>
            Remove
          </button>
        )}
        {extra}
      </form>
      {bad && <div className="warn small">{invalidText}</div>}
      <div className="field-hint">{hint}</div>
    </div>
  );
}

function DiagLog() {
  const entries = useApp((s) => s.diagnostics);
  if (!entries.length) return null;
  return (
    <div className="diag">
      <div className="row-gap">
        <span className="muted small">{entries.length} entries</span>
        <button className="btn small ghost" onClick={() => copyText(exportDiagnostics(), 'Diagnostic log copied')}>
          Copy log
        </button>
        <button className="btn small ghost" onClick={() => setState({ diagnostics: [] })}>
          Clear
        </button>
      </div>
      <pre>{entries.slice(-8).map((e) => `${new Date(e.at).toLocaleTimeString()} ${e.level.toUpperCase()} ${e.message}`).join('\n')}</pre>
    </div>
  );
}

/** Live, measured numbers — nothing here is estimated. */
function PerformancePanel() {
  const [m, setM] = useState<{ fps: number; heap?: number; dom: number; storage?: number; rss?: number }>({ fps: 0, dom: 0 });
  const frames = useRef(0);
  useEffect(() => {
    let raf = 0;
    let alive = true;
    const loop = () => {
      frames.current++;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    const iv = setInterval(async () => {
      const mem = (performance as any).memory?.usedJSHeapSize as number | undefined;
      const st = await storageEstimate();
      const rss = isDesktop() ? await nativeMemory().then((r) => r.rssBytes).catch(() => undefined) : undefined;
      if (alive) setM({ fps: frames.current, heap: mem, dom: document.getElementsByTagName('*').length, storage: st?.usage, rss });
      frames.current = 0;
    }, 1000);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      clearInterval(iv);
    };
  }, []);
  const mb = (b?: number) => (b === undefined ? 'not available here' : `${(b / 1048576).toFixed(1)} MB`);
  return (
    <section className="glass-soft pad-lg">
      <SectionHead title="Performance (measured live)" />
      <div className="perf">
        <div>
          <b>{m.fps}</b>
          <span>frames / second</span>
        </div>
        <div>
          <b>{mb(m.heap)}</b>
          <span>JavaScript memory{m.heap === undefined ? ' (Chromium only)' : ''}</span>
        </div>
        <div>
          <b>{mb(m.rss)}</b>
          <span>app process memory (desktop)</span>
        </div>
        <div>
          <b>{m.dom}</b>
          <span>page elements</span>
        </div>
        <div>
          <b>{mb(m.storage)}</b>
          <span>stored on device</span>
        </div>
      </div>
      <p className="muted small">This meter only runs while Settings is open. The YouTube player’s own memory is counted by the browser separately.</p>
    </section>
  );
}
