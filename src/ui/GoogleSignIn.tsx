import { useState } from 'react';
import { useApp, updateSettings, toast } from '../core/store';
import { isServerMode } from '../core/server';
import { connectGoogle, googleSignInAvailable } from '../music/google';
import { isGoogleClientId } from '../core/validate';
import { Modal } from './common';
import { IGoogle, IExternal } from './Icons';
import { copyText } from '../social/share';
import { isNativeApp } from '../core/platform';

/**
 * "Sign in with Google". On the Tecat server this only signs you in; without a
 * server it connects the YouTube Music library in this browser. Google only shows
 * its sign-in window to apps that have their own OAuth client ID. If this copy of Tecat has none yet, the button opens
 * a short guide to create one (free) and paste it — then signs in straight away.
 */
export function GoogleSignInButton({ wide }: { wide?: boolean }) {
  const g = useApp((s) => s.google);
  useApp((s) => s.settings.googleClientId);
  const [guide, setGuide] = useState(false);
  const ready = googleSignInAvailable();
  return (
    <>
      <button
        className="google-btn"
        style={wide ? { width: '100%', justifyContent: 'center' } : undefined}
        disabled={g.status === 'connecting'}
        onClick={() =>
          ready
            ? connectGoogle()
            : isServerMode()
              ? toast('Google sign-in isn’t switched on yet', 'The site owner still needs to add the Google keys to the server (see the deployment guide).', 'error')
              : setGuide(true)
        }
      >
        <IGoogle size={18} /> {g.status === 'connecting' ? 'Connecting…' : g.remembered ? 'Continue with Google' : 'Sign in with Google'}
      </button>
      {guide && <GoogleSetupGuide onClose={() => setGuide(false)} />}
    </>
  );
}

export function GoogleSetupGuide({ onClose }: { onClose: () => void }) {
  const [id, setId] = useState('');
  const valid = isGoogleClientId(id);
  const origin = window.location.origin;
  const link = (href: string, label: string) => (
    <a className="link-btn inline" href={href} target="_blank" rel="noopener noreferrer">
      {label} <IExternal size={12} />
    </a>
  );
  return (
    <Modal title="Turn on “Sign in with Google” (one time, free)" onClose={onClose} width={600}>
      <p className="muted">
        Google only lets an app show its sign-in window after the app is registered with Google. This copy of Tecat isn’t registered yet, so do this once (about 5 minutes). Whoever publishes Tecat can build the ID in so nobody else has to.
      </p>
      <ol className="guide">
        <li>Open {link('https://console.cloud.google.com/projectcreate', 'Google Cloud')} and create a project (free, no card needed).</li>
        <li>Turn on the {link('https://console.cloud.google.com/apis/library/youtube.googleapis.com', 'YouTube Data API v3')} for that project.</li>
        <li>
          Open {link('https://console.cloud.google.com/auth/overview', 'Google Auth Platform')} → <b>Get started</b>: app name “Tecat”, choose <b>External</b>, then under <b>Audience</b> add your Gmail address as a <b>test user</b>.
        </li>
        <li>
          Go to {link('https://console.cloud.google.com/apis/credentials', 'Credentials')} → <b>Create credentials → OAuth client ID → Web application</b>. Under <b>Authorised JavaScript origins</b> add:
          <button className="origin-chip" onClick={() => copyText(origin, 'Address copied')}>
            {origin} <span className="muted small">copy</span>
          </button>
        </li>
        <li>Copy the <b>Client ID</b> it shows (ends with <code>.apps.googleusercontent.com</code>) and paste it here:</li>
      </ol>
      {isNativeApp() && <p className="warn small">In the installed desktop/Android app Google may refuse sign-in inside the app window; if that happens, use Tecat in Chrome or Edge (or its “Install app” version).</p>}
      {origin.startsWith('file:') && <p className="warn small">Google sign-in needs Tecat to be opened from a web address (http/https), not from a file.</p>}
      <form
        className="row-gap wrap"
        onSubmit={(e) => {
          e.preventDefault();
          if (!valid) return;
          updateSettings({ googleClientId: id.trim() });
          onClose();
          connectGoogle();
        }}
      >
        <input className={id && !valid ? 'field invalid' : 'field'} style={{ flex: 1, minWidth: 260 }} value={id} onChange={(e) => setId(e.target.value.trim())} placeholder="1234567890-abc123.apps.googleusercontent.com" aria-label="Google client ID" autoFocus />
        <button className="btn primary" disabled={!valid}>
          Save & sign in
        </button>
      </form>
      {id && !valid && <p className="warn small">That doesn’t look like a client ID yet — it should end with .apps.googleusercontent.com</p>}
      <p className="muted small">Tecat only asks Google for read-only access to your YouTube Music library. The ID is stored on this device; you can change it in Settings → Advanced.</p>
    </Modal>
  );
}
