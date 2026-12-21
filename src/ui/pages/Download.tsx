import { useAsync } from '../useAsync';
import { latestRelease, detectPlatform, fmtSize, RELEASES_REPO, type Asset, type ReleaseResult } from '../../releases';
import { navigate } from '../router';
import { installApp, useCanInstall, isInstalledApp } from '../../core/install';
import { IDownload, IGoogle, ILyrics, IRooms, IDiscord, IShield, ISpark, IExternal, IPlay, IInstall } from '../Icons';
import { cls } from '../util';

type Plat = 'windows' | 'android' | 'linux';

const PLATFORMS: { key: Plat; name: string; sub: string; logo: string; files: { k: Parameters<typeof pick>[1]; label: string }[] }[] = [
  { key: 'windows', name: 'Windows', sub: 'Windows 10 and 11', logo: '⊞', files: [{ k: 'windowsExe', label: 'Installer (.exe)' }, { k: 'windowsMsi', label: 'MSI package' }, { k: 'windowsPortable', label: 'Portable (.exe)' }] },
  { key: 'android', name: 'Android', sub: 'Android 7.0 or newer', logo: '◢', files: [{ k: 'android', label: 'APK' }] },
  { key: 'linux', name: 'Linux', sub: 'Ubuntu, Debian, Arch and more', logo: '◆', files: [{ k: 'appImage', label: 'AppImage' }, { k: 'deb', label: 'Debian / Ubuntu (.deb)' }, { k: 'arch', label: 'Arch (.pkg.tar.zst)' }] },
];

function pick(r: ReleaseResult | null, k: 'windowsExe' | 'windowsMsi' | 'windowsPortable' | 'android' | 'appImage' | 'deb' | 'arch'): Asset | undefined {
  return r?.state === 'ok' ? r.release.assets[k] : undefined;
}

export default function Download() {
  const rel = useAsync((signal) => latestRelease(signal), []);
  const here = detectPlatform();
  const canInstall = useCanInstall();
  const r = rel.data;
  const mainPlat = PLATFORMS.find((p) => p.key === here);
  const mainAsset = mainPlat ? pick(r, mainPlat.files[0].k) : undefined;

  return (
    <div className="site">
      <header className="site-nav">
        <a className="site-brand" href="/download" onClick={(e) => e.preventDefault()}>
          <span className="brand-mark" aria-hidden /> Tecat
        </a>
        <nav>
          <a href="#features">Features</a>
          <a href="#download">Download</a>
          <a href="#faq">FAQ</a>
        </nav>
        <button className="btn small primary" onClick={() => navigate('/')}>
          Open Tecat
        </button>
      </header>

      <section className="site-hero">
        <div className="site-hero-text">
          <span className="site-pill">Free forever · no subscriptions</span>
          <h1>
            Your music.
            <br />
            <span className="grad">Together.</span>
          </h1>
          <p>Paste a YouTube Music playlist link and your music is there: playlists that stay in sync, mixes made for you, trending songs, new releases, live lyrics and listening rooms with friends.</p>
          <div className="hero-actions">
            {mainPlat ? (
              mainAsset ? (
                <a className="btn primary big" href={mainAsset.url}>
                  <IDownload size={18} /> Download for {mainPlat.name}
                  <em>{fmtSize(mainAsset.size)}</em>
                </a>
              ) : (
                <a className="btn primary big" href="#download">
                  <IDownload size={18} /> Get Tecat for {mainPlat.name}
                </a>
              )
            ) : (
              <a className="btn primary big" href="#download">
                <IDownload size={18} /> Download
              </a>
            )}
            <button className="btn ghost big" onClick={() => navigate('/')}>
              <IPlay size={16} /> Use it in your browser
            </button>
          </div>
          {r?.state === 'ok' && <p className="muted small">Latest version {r.release.version}</p>}
        </div>
        <AppMock />
      </section>

      <section id="features" className="site-section">
        <h2>Everything in one app</h2>
        <div className="feature-grid">
          {[
            [<IGoogle size={22} />, 'Your YouTube Music', 'Bring playlists with a link, or your whole library with a Google Takeout file. Music only, never ordinary videos.'],
            [<ISpark size={22} />, 'Made for you', 'Listen again, song mixes, trending songs for you, albums for you and new releases.'],
            [<ILyrics size={22} />, 'Live lyrics', 'Lines light up as the song plays. Tap a line to jump to it.'],
            [<IRooms size={22} />, 'Listening rooms', 'Hear the same song at the same moment with friends, vote on what plays next and react.'],
            [<IDiscord size={22} />, 'Discord built in', 'Share songs and room invites to your server and show what you’re playing.'],
            [<IShield size={22} />, 'Private and free', 'Read-only access, keys encrypted on your device, no ads from Tecat, no paid tiers.'],
          ].map(([icon, title, body], i) => (
            <div key={i} className="feature glass-soft">
              <div className="feature-icon">{icon}</div>
              <h3>{title}</h3>
              <p>{body}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="download" className="site-section">
        <h2>Download Tecat</h2>
        {rel.loading && <p className="muted">Checking for the latest version…</p>}
        {r?.state === 'unconfigured' && <p className="notice">The app files haven’t been published yet. Until then you can install Tecat straight from your browser below — it works the same way.</p>}
        {r?.state === 'none' && (
          <p className="notice">
            No release has been published yet.{' '}
            <a className="link-btn inline" href={`${r.repoUrl}/releases`} target="_blank" rel="noopener noreferrer">
              Releases page <IExternal size={12} />
            </a>
          </p>
        )}
        {r?.state === 'error' && <p className="notice">{r.message} Meanwhile, use the browser version below.</p>}
        <div className="platform-grid">
          {PLATFORMS.map((p) => (
            <div key={p.key} className={cls('platform glass-soft', p.key === here && 'mine')}>
              <div className="platform-head">
                <span className="platform-logo" aria-hidden>
                  {p.logo}
                </span>
                <div>
                  <h3>{p.name}</h3>
                  <p className="muted small">{p.sub}</p>
                </div>
                {p.key === here && <span className="badge badge-accent">This device</span>}
              </div>
              <div className="platform-files">
                {p.files.map((f) => {
                  const a = pick(r, f.k);
                  return a ? (
                    <a key={f.k} className="file-btn" href={a.url}>
                      <IDownload size={16} /> {f.label}
                      <em>{fmtSize(a.size)}</em>
                    </a>
                  ) : (
                    <span key={f.k} className="file-btn off" aria-disabled>
                      {f.label} <em>coming soon</em>
                    </span>
                  );
                })}
              </div>
              {p.key === 'android' && <p className="muted small">After downloading, open the APK and allow “Install unknown apps” for your browser when Android asks.</p>}
              {p.key === 'windows' && <p className="muted small">If Windows SmartScreen appears, choose “More info → Run anyway” (new apps are not yet known to Microsoft).</p>}
            </div>
          ))}
          <div className={cls('platform glass-soft web', 'mine')}>
            <div className="platform-head">
              <span className="platform-logo" aria-hidden>
                <IInstall size={22} />
              </span>
              <div>
                <h3>Install from your browser</h3>
                <p className="muted small">Works now on PC (Chrome, Edge) and Android (Chrome)</p>
              </div>
            </div>
            <div className="platform-files">
              {isInstalledApp() ? (
                <span className="file-btn off">Already installed</span>
              ) : (
                <button className="file-btn" onClick={installApp}>
                  <IInstall size={16} /> {canInstall ? 'Install Tecat now' : 'How to install'}
                </button>
              )}
              <button className="file-btn" onClick={() => navigate('/')}>
                <IPlay size={14} /> Open in browser
              </button>
            </div>
            <p className="muted small">Gets its own icon and window, opens instantly and updates itself.</p>
          </div>
        </div>
      </section>

      <section id="faq" className="site-section faq">
        <h2>Questions</h2>
        {[
          ['Is Tecat really free?', 'Yes. There are no subscriptions, paid tiers or ads from Tecat. Music plays through YouTube’s own player, so YouTube may show its usual ads unless you have YouTube Premium.'],
          ['Do I have to connect my Google account?', 'No. Playlist links and Google Takeout files work without any Google permission. Loading a private library automatically is optional and read-only; until Google has verified Tecat, it only works for invited test accounts.'],
          ['Can Tecat download songs from YouTube?', 'No. That isn’t allowed by YouTube. The Downloads section is for audio files you already own.'],
          ['Is my data safe?', 'Tecat never sees your passwords. Without a Tecat account your library stays on your device. You can sign out and delete everything from Settings at any time.'],
          ['Does it work with Discord?', 'Yes — connect your Discord account to see your servers, share songs and room invites into a channel, and (in the Windows/Linux app) show what you’re listening to on your profile.'],
        ].map(([q, a]) => (
          <details key={q} className="faq-item glass-soft">
            <summary>{q}</summary>
            <p>{a}</p>
          </details>
        ))}
      </section>

      <footer className="site-foot">
        <span>
          <span className="brand-mark small" aria-hidden /> Tecat — free social music
        </span>
        <span className="muted small">
          Not affiliated with YouTube, Google or Discord.{' '}
          <a className="link-btn inline" href="/privacy" onClick={(e) => (e.preventDefault(), navigate('/privacy'))}>
            Privacy
          </a>{' '}
          {RELEASES_REPO && (
            <a className="link-btn inline" href={`https://github.com/${RELEASES_REPO}`} target="_blank" rel="noopener noreferrer">
              Source code
            </a>
          )}
        </span>
      </footer>
    </div>
  );
}

/** Stylised preview of the app (drawn with CSS — no third-party artwork). */
function AppMock() {
  return (
    <div className="app-mock" aria-hidden>
      <div className="mock-desktop">
        <div className="mock-side">
          <i className="mock-logo" />
          {Array.from({ length: 6 }, (_, i) => (
            <i key={i} className={cls('mock-nav', i === 0 && 'on')} />
          ))}
        </div>
        <div className="mock-main">
          <i className="mock-title" />
          <div className="mock-tiles">
            {Array.from({ length: 6 }, (_, i) => (
              <i key={i} style={{ ['--h' as string]: String(260 + i * 14) }} />
            ))}
          </div>
          <i className="mock-sub" />
          <div className="mock-cards">
            {Array.from({ length: 4 }, (_, i) => (
              <i key={i} style={{ ['--h' as string]: String(250 + i * 22) }} />
            ))}
          </div>
        </div>
        <div className="mock-player">
          <i />
          <b />
          <i />
        </div>
      </div>
      <div className="mock-phone">
        <i className="mock-art" />
        <i className="mock-line w1" />
        <i className="mock-line w2" />
        <div className="mock-lyrics">
          <i />
          <i className="on" />
          <i />
        </div>
        <b className="mock-play" />
      </div>
    </div>
  );
}
