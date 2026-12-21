export type TrackSource = 'youtube' | 'local';

export interface Track {
  /** Stable id: `yt:<videoId>` or `local:<fileId>` */
  id: string;
  source: TrackSource;
  title: string;
  artist: string;
  artwork?: string;
  durationSec?: number;
  videoId?: string;
  localId?: string;
  channelId?: string;
}

export type RepeatMode = 'off' | 'all' | 'one';

export interface QueueState {
  tracks: Track[];
  index: number; // -1 when empty
  shuffle: boolean;
  repeat: RepeatMode;
  /** Order before shuffling, used to restore when shuffle is turned off. */
  unshuffled: Track[] | null;
}

export interface Playlist {
  id: string;
  name: string;
  tracks: Track[];
  createdAt: number;
  /** Set when imported from a YouTube playlist. */
  remoteId?: string;
}

export interface HistoryEntry {
  track: Track;
  at: number;
  listenedSec: number;
}

export interface SearchResults {
  tracks: Track[];
  artists: ArtistSummary[];
  playlists: PlaylistSummary[];
  nextPageToken?: string;
}

export interface ArtistSummary {
  id: string;
  name: string;
  artwork?: string;
  description?: string;
}

export interface PlaylistSummary {
  id: string;
  title: string;
  owner: string;
  artwork?: string;
  count?: number;
}
