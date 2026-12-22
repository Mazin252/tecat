// Capability matrix shown in the app (Community page) and mirrored in docs/FEASIBILITY.md.
export interface Capability {
  feature: string;
  status: 'Supported' | 'Desktop app' | 'Restricted' | 'Needs Google’s verification' | 'Experimental' | 'Unavailable';
  how: string;
  /** Only shown when Discord sign-in is set up on this site. */
  discordAccount?: boolean;
}

export const CAPABILITIES: Capability[] = [
  { feature: 'Price', status: 'Supported', how: 'Tecat is completely free — no subscriptions, paid tiers or Tecat ads. YouTube’s own ads and Premium rules are unchanged.' },
  { feature: 'Play YouTube music', status: 'Supported', how: 'Official YouTube IFrame Player, kept visible. Ads, region and account rules stay with YouTube.' },
  { feature: 'Search, charts, artists, albums and playlists', status: 'Supported', how: 'Public YouTube Music catalogue, songs only. No sign-in, API key or Google permission. Read with the open-source YouTube.js; it is unofficial, so a change at YouTube can interrupt it until it is updated.' },
  { feature: 'Import and sync playlists from a link', status: 'Supported', how: 'Public and unlisted YouTube Music playlists. No Google permission needed.' },
  { feature: 'Import private playlists, saved songs and history', status: 'Supported', how: 'From a Google Takeout file, read on your device. No Google permission needed.' },
  { feature: 'Sign in to a Tecat account', status: 'Supported', how: 'Only your name, picture and email. Open to everyone; no Google review of sensitive permissions needed.' },
  { feature: 'Load private playlists, likes and artists automatically', status: 'Needs Google’s verification', how: 'Optional read-only permission (youtube.readonly), separate from signing in. Until Google verifies Tecat it only works for invited test accounts, up to 100.' },
  { feature: 'YouTube Music uploads, Premium-only audio', status: 'Unavailable', how: 'Google offers no permission for these.' },
  { feature: 'Recommendations', status: 'Supported', how: 'Built on your device from your history, favorites and imported music.' },
  { feature: 'Background / screen-off playback', status: 'Restricted', how: 'PCs keep playing when minimised; your own files play in the background everywhere. On phones YouTube may pause its player while the app is hidden — Tecat resumes when you return (it does not bypass YouTube).' },
  { feature: 'Queue, shuffle, repeat, favorites, playlists, history', status: 'Supported', how: 'Stored locally on this device.' },
  { feature: 'Media keys & OS media controls', status: 'Supported', how: 'Media Session API (browser and desktop webview).' },
  { feature: 'Your own audio files', status: 'Supported', how: 'Stored and played locally; never uploaded or shared.' },
  { discordAccount: true, feature: 'Discord sign-in, profile, server list', status: 'Supported', how: 'Your profile when you sign in; your server list only if you allow it separately.' },
  { feature: 'Share songs, playlists, invites to a channel', status: 'Supported', how: 'A channel webhook you create in Discord (Server Settings → Integrations).' },
  { discordAccount: true, feature: 'Rich Presence (now playing on your profile)', status: 'Desktop app', how: 'Needs the local Discord app’s IPC socket — available in the Tecat desktop build only.' },
  { discordAccount: true, feature: 'Open servers and channels', status: 'Supported', how: 'Official discord.com links open the Discord app.' },
  { discordAccount: true, feature: 'Read or send your Discord messages, DMs, voice', status: 'Unavailable', how: 'Only possible by automating your user account, which Discord forbids. Use the Discord app.' },
  { feature: 'Bot music commands in servers', status: 'Experimental', how: 'Requires a separately hosted bot; documented in docs/ARCHITECTURE.md, not shipped in this build.' },
  { feature: 'Listening rooms, voting, reactions, room chat', status: 'Supported', how: 'Same device: built-in. Across devices: the included relay server (you host it).' },
  { feature: 'Friends’ listening activity', status: 'Restricted', how: 'Shown for people in your rooms.' },
];
