// Capability matrix shown in the app (Community page) and mirrored in docs/FEASIBILITY.md.
export interface Capability {
  feature: string;
  status: 'Supported' | 'Desktop app' | 'Restricted' | 'Experimental' | 'Unavailable';
  how: string;
}

export const CAPABILITIES: Capability[] = [
  { feature: 'Price', status: 'Supported', how: 'Tecat is completely free — no subscriptions, paid tiers or Tecat ads. YouTube’s own ads and Premium rules are unchanged.' },
  { feature: 'Play YouTube music', status: 'Supported', how: 'Official YouTube IFrame Player, kept visible. Ads, region and account rules stay with YouTube.' },
  { feature: 'Search, artists, albums/playlists', status: 'Supported', how: 'YouTube Data API v3 with your own API key or Google sign-in (daily quota applies).' },
  { feature: 'Your YouTube playlists & likes', status: 'Supported', how: 'Google sign-in, read-only scope. Editing your YouTube playlists is not requested.' },
  { feature: 'YouTube Music library, uploads, Premium-only audio', status: 'Unavailable', how: 'YouTube Music has no public API; unofficial access would break YouTube’s terms.' },
  { feature: 'Official recommendations', status: 'Restricted', how: 'The Data API no longer offers related videos; Tecat recommends locally from your history.' },
  { feature: 'Background / screen-off playback', status: 'Restricted', how: 'PCs keep playing when minimised; your own files play in the background everywhere. On phones YouTube may pause its player while the app is hidden — Tecat resumes when you return (it does not bypass YouTube).' },
  { feature: 'Queue, shuffle, repeat, favorites, playlists, history', status: 'Supported', how: 'Stored locally on this device.' },
  { feature: 'Media keys & OS media controls', status: 'Supported', how: 'Media Session API (browser and desktop webview).' },
  { feature: 'Your own audio files', status: 'Supported', how: 'Stored and played locally; never uploaded or shared.' },
  { feature: 'Discord sign-in, profile, server list', status: 'Supported', how: 'Discord OAuth2 with `identify` and `guilds` scopes, using your own Discord application ID.' },
  { feature: 'Share songs, playlists, invites to a channel', status: 'Supported', how: 'A channel webhook you create in Discord (Server Settings → Integrations).' },
  { feature: 'Rich Presence (now playing on your profile)', status: 'Desktop app', how: 'Needs the local Discord app’s IPC socket — available in the Tecat desktop build only.' },
  { feature: 'Open servers and channels', status: 'Supported', how: 'Official discord.com links open the Discord app.' },
  { feature: 'Read or send your Discord messages, DMs, voice', status: 'Unavailable', how: 'Only possible by automating your user account, which Discord forbids. Use the Discord app.' },
  { feature: 'Bot music commands in servers', status: 'Experimental', how: 'Requires a separately hosted bot; documented in docs/ARCHITECTURE.md, not shipped in this build.' },
  { feature: 'Listening rooms, voting, reactions, room chat', status: 'Supported', how: 'Same device: built-in. Across devices: the included relay server (you host it).' },
  { feature: 'Friends’ listening activity', status: 'Restricted', how: 'Shown for people in your rooms. Discord does not let apps read friends’ activity.' },
];
