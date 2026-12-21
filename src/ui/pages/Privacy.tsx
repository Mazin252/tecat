import { navigate } from '../router';

/** Privacy policy (also required by Google before the sign-in can be verified). */
export default function Privacy() {
  return (
    <div className="site legal">
      <header className="site-nav">
        <a className="site-brand" href="/download" onClick={(e) => (e.preventDefault(), navigate('/download'))}>
          <span className="brand-mark" aria-hidden /> Tecat
        </a>
        <button className="btn small primary" onClick={() => navigate('/')}>
          Open Tecat
        </button>
      </header>
      <article className="legal-body">
        <h1>Privacy policy</h1>
        <p className="muted">Last updated: December 2026</p>
        <h2>What Tecat is</h2>
        <p>Tecat is a free music app. It plays music through YouTube’s official embedded player and connects to Google (YouTube) and Discord only when you choose to sign in.</p>
        <h2>What we store</h2>
        <ul>
          <li>Your profile from the account you sign in with: name, profile picture, email address (Google) or username (Discord).</li>
          <li>Access tokens Google and Discord give us, encrypted (AES-256-GCM) and used only by our server to load your library. They are never shown to other people or sold.</li>
          <li>Your Tecat library if you are signed in: favorites, playlists, listening history and appearance settings, so they follow you to other devices.</li>
          <li>A session cookie that keeps you signed in for up to 30 days. We store only a hash of it.</li>
        </ul>
        <h2>What we access at Google</h2>
        <p>
          With your permission Tecat requests <code>openid email profile</code> and the read-only YouTube scope <code>youtube.readonly</code> to show your playlists, liked videos and subscriptions. Tecat cannot post, delete, like, subscribe or change anything in your account. Tecat’s use of information received from Google APIs adheres to the Google API Services User Data Policy, including the Limited Use requirements.
        </p>
        <h2>What we access at Discord</h2>
        <p>With your permission Tecat requests <code>identify</code> and <code>guilds</code> (your profile and the list of servers you are in). Tecat cannot read or send your messages.</p>
        <h2>What we never do</h2>
        <ul>
          <li>We never see or ask for your Google or Discord password — you sign in on their own pages.</li>
          <li>We do not sell data, show ads, or share your data with anyone except the providers needed to run the service (Cloudflare hosting, Google, Discord).</li>
          <li>We do not download or re-stream YouTube audio.</li>
        </ul>
        <h2>Your choices</h2>
        <ul>
          <li>Unlink Google or Discord at any time in Settings — Tecat revokes its access with them.</li>
          <li>Delete your account in Settings → it permanently removes your profile, tokens and synced data from our database.</li>
          <li>You can also remove Tecat’s access at myaccount.google.com/permissions or in Discord → Settings → Authorized Apps.</li>
        </ul>
        <h2>Where data lives</h2>
        <p>Tecat runs on Cloudflare (Workers and D1 database). Listening-room messages are relayed live and not stored. Local audio files you add stay on your device.</p>
        <h2>Contact</h2>
        <p>Questions or deletion requests: use the contact link on the project’s GitHub page.</p>
      </article>
    </div>
  );
}
