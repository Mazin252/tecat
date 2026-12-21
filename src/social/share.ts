// Sharing: system share sheet, clipboard, or a Discord channel webhook.
import type { Track, PlaylistSummary } from '../music/types';
import { toast } from '../core/store';
import { postToWebhook } from './discord';

export const trackUrl = (t: Track) => (t.videoId ? `https://music.youtube.com/watch?v=${t.videoId}` : undefined);
export const playlistUrl = (id: string) => `https://music.youtube.com/playlist?list=${id}`;
export const artistUrl = (id: string) => `https://music.youtube.com/channel/${id}`;

export async function copyText(text: string, label = 'Link copied') {
  try {
    await navigator.clipboard.writeText(text);
    toast(label, text.length > 60 ? text.slice(0, 57) + '…' : text, 'success');
  } catch {
    toast('Could not copy', 'Your browser blocked clipboard access.', 'error');
  }
}

export function shareTrackToDiscord(t: Track) {
  if (t.source !== 'youtube') {
    toast('Local files cannot be shared', 'Only YouTube links can be shared — your files stay on your device.', 'error');
    return;
  }
  return postToWebhook({ title: `${t.title} — ${t.artist}`, url: trackUrl(t), description: '🎧 Listening on Tecat', thumbnail: t.artwork });
}

export function sharePlaylistToDiscord(p: PlaylistSummary) {
  return postToWebhook({ title: p.title, url: playlistUrl(p.id), description: `Playlist by ${p.owner}`, thumbnail: p.artwork });
}

export function shareRoomToDiscord(name: string, code: string, link: string) {
  return postToWebhook({ title: `Join “${name}” on Tecat`, url: link, description: `Listening room · code **${code}**\nEveryone plays music from their own YouTube player.` });
}

export async function shareTrack(t: Track) {
  const url = trackUrl(t);
  if (!url) return;
  if (navigator.share) {
    try {
      await navigator.share({ title: t.title, text: `${t.title} — ${t.artist}`, url });
      return;
    } catch {
      /* cancelled — fall through to copy */
    }
  }
  copyText(url);
}
