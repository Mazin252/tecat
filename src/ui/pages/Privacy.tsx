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
        <p>Tecat is a free music app. It plays music through YouTube’s official embedded player and connects to Google and Discord only when you choose to.</p>
        <h2>What we store</h2>
        <ul>
          <li>Your profile from the account you sign in with: name, profile picture, email address (Google) or username (Discord).</li>
          <li>No password and no sign-in token. Only if you also allow library or server-list access do we keep an access token for it, encrypted and used only by our server. Tokens are never shown to other people or sold.</li>
          <li>Your Tecat library if you are signed in: favorites, playlists, listening history and appearance settings, so they follow you to other devices.</li>
          <li>A session cookie that keeps you signed in for up to 30 days. With it we store the browser name and IP address of the sign-in, to protect your account; both are deleted when the session ends.</li>
        </ul>
        <h2>What we access at Google</h2>
        <p>
          <b>Signing in</b> asks only for <code>openid email profile</code>: your name, picture and email address.
        </p>
        <p>
          <b>Connecting your YouTube Music library</b> is a separate, optional step. It asks for the read-only permission <code>youtube.readonly</code> to show your playlists, liked songs and followed artists. Tecat cannot post, delete, like, subscribe or change anything in your account. Tecat’s use of information received from Google APIs adheres to the Google API Services User Data Policy, including the Limited Use requirements.
        </p>
        <h2>Playlist links and Takeout files</h2>
        <p>
          When you search or import a playlist link, our server looks it up on YouTube Music without telling YouTube who you are. A Google Takeout file is read on your device and never uploaded; only the video IDs in it are looked up, to find which ones are songs.
        </p>
        <h2>What we access at Discord</h2>
        <p>
          Signing in asks for <code>identify</code> and <code>email</code>. Showing your servers is a separate, optional permission (<code>guilds</code>). Tecat cannot read or send your messages.
        </p>
        <h2>What we never do</h2>
        <ul>
          <li>We never see or ask for your Google or Discord password — you sign in on their own pages.</li>
          <li>We do not sell data, show ads, or share your data with anyone except the providers needed to run the service (Vercel and Cloudflare hosting, Google, Discord).</li>
          <li>We do not download or re-stream YouTube audio.</li>
        </ul>
        <h2>Your choices</h2>
        <ul>
          <li>Disconnect your library or unlink an account at any time in Settings. Library and server-list access is revoked with Google or Discord.</li>
          <li>Delete your account in Settings → it permanently removes your profile, sessions, tokens and synced data from our database.</li>
          <li>You can also remove Tecat’s access at myaccount.google.com/permissions or in Discord → Settings → Authorized Apps.</li>
        </ul>
        <h2>Where data lives</h2>
        <p>The website runs on Vercel; accounts and synced data are on Cloudflare (Workers and D1 database). Listening-room messages are relayed live and not stored. Local audio files you add stay on your device.</p>
        <h2>Contact</h2>
        <p>Questions or deletion requests: use the contact link on the project’s GitHub page.</p>
      </article>
    </div>
  );
}
