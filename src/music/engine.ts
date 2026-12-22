// Audio manager: one visible official YouTube IFrame player for YouTube tracks
// (ads, regional rules and account restrictions stay with YouTube) and one
// <audio> element for the user's own local files. Only one plays at a time.
// IFrame Player API reference: https://developers.google.com/youtube/iframe_api_reference
import type { Track } from './types';
import { fileGet } from '../core/db';

/* Minimal typings for the parts of the IFrame API that are used. */
interface YTPlayer {
  loadVideoById(o: { videoId: string; startSeconds?: number }): void;
  cueVideoById(o: { videoId: string; startSeconds?: number }): void;
  playVideo(): void;
  pauseVideo(): void;
  stopVideo(): void;
  seekTo(s: number, allowSeekAhead: boolean): void;
  setVolume(v: number): void;
  mute(): void;
  unMute(): void;
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  destroy(): void;
}
declare global {
  interface Window {
    YT?: { Player: new (el: HTMLElement | string, opts: unknown) => YTPlayer; PlayerState: Record<string, number> };
    onYouTubeIframeAPIReady?: () => void;
  }
}

export interface EngineEvents {
  onPlaying(playing: boolean): void;
  onBuffering(b: boolean): void;
  onEnded(): void;
  onError(message: string, fatal: boolean): void;
  onDuration(sec: number): void;
  onReady(): void;
}

const YT_ERRORS: Record<number, string> = {
  2: 'This video link is not valid.',
  5: 'This video cannot be played in the HTML5 player.',
  100: 'This video was removed or is private.',
  101: 'The owner does not allow this video to be played outside YouTube.',
  150: 'The owner does not allow this video to be played outside YouTube.',
};

let apiPromise: Promise<void> | null = null;
function loadYouTubeApi(): Promise<void> {
  if (window.YT?.Player) return Promise.resolve();
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve();
    };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.async = true;
    s.onerror = () => {
      apiPromise = null;
      reject(new Error('The YouTube player could not be loaded. Check your connection or content blockers.'));
    };
    document.head.appendChild(s);
  });
  return apiPromise;
}

class AudioEngine {
  private yt: YTPlayer | null = null;
  private ytReady: Promise<void> | null = null;
  private audio: HTMLAudioElement | null = null;
  private objectUrl: string | null = null;
  private active: 'youtube' | 'local' | null = null;
  private volume = 70;
  private muted = false;
  private ev: EngineEvents | null = null;
  private loadToken = 0;
  /** True when the user (or Tecat) paused on purpose. */
  private userPaused = false;
  /** YouTube paused while the app was in the background. */
  pausedInBackground = false;

  bind(events: EngineEvents) {
    this.ev = events;
  }

  get kind() {
    return this.active;
  }

  /** Mounts the YouTube player into the visible video dock element. */
  private ensureYouTube(): Promise<void> {
    if (this.ytReady) return this.ytReady;
    this.ytReady = loadYouTubeApi().then(
      () =>
        new Promise<void>((resolve) => {
          const mount = document.getElementById('yt-player-mount');
          if (!mount) throw new Error('Video dock missing');
          const host = document.createElement('div');
          host.id = 'yt-player';
          mount.appendChild(host);
          // The player's methods only exist after onReady, so `this.yt` is set there;
          // calls made before that are safe no-ops.
          const player: YTPlayer = new window.YT!.Player(host, {
            width: '100%',
            height: '100%',
            // Tecat has its own controls, so YouTube's button bar is switched off with its
            // official options. The video itself stays visible and clickable (ads, "Skip").
            playerVars: { autoplay: 0, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3, playsinline: 1, rel: 0, origin: window.location.origin, enablejsapi: 1 },
            events: {
              onReady: () => {
                this.yt = player;
                this.yt.setVolume(this.volume);
                if (this.muted) this.yt!.mute();
                this.ev?.onReady();
                resolve();
              },
              onStateChange: (e: { data: number }) => {
                if (this.active !== 'youtube') return;
                // -1 unstarted, 0 ended, 1 playing, 2 paused, 3 buffering, 5 cued
                if (e.data === 1) {
                  this.ev?.onPlaying(true);
                  this.ev?.onBuffering(false);
                  const d = player.getDuration();
                  if (d > 0) this.ev?.onDuration(d);
                } else if (e.data === 2) {
                  // Paused by YouTube itself while the app was hidden (not by the user)?
                  if (document.hidden && !this.userPaused) this.pausedInBackground = true;
                  this.ev?.onPlaying(false);
                }
                else if (e.data === 3) this.ev?.onBuffering(true);
                else if (e.data === 0) {
                  this.ev?.onPlaying(false);
                  this.ev?.onEnded();
                }
              },
              onError: (e: { data: number }) => this.ev?.onError(YT_ERRORS[e.data] ?? 'YouTube could not play this track.', true),
            },
          });
        }),
    );
    this.ytReady.catch((err) => {
      this.ytReady = null;
      this.ev?.onError(String(err.message ?? err), true);
    });
    return this.ytReady;
  }

  private ensureAudio(): HTMLAudioElement {
    if (this.audio) return this.audio;
    const a = new Audio();
    a.preload = 'auto';
    a.addEventListener('playing', () => this.active === 'local' && (this.ev?.onPlaying(true), this.ev?.onBuffering(false)));
    a.addEventListener('pause', () => this.active === 'local' && this.ev?.onPlaying(false));
    a.addEventListener('waiting', () => this.active === 'local' && this.ev?.onBuffering(true));
    a.addEventListener('ended', () => this.active === 'local' && this.ev?.onEnded());
    a.addEventListener('loadedmetadata', () => this.active === 'local' && Number.isFinite(a.duration) && this.ev?.onDuration(a.duration));
    a.addEventListener('error', () => this.active === 'local' && this.ev?.onError('This audio file could not be played.', true));
    this.audio = a;
    return a;
  }

  async load(track: Track, autoplay: boolean, startSec = 0): Promise<void> {
    this.userPaused = !autoplay;
    this.pausedInBackground = false;
    const token = ++this.loadToken;
    if (track.source === 'youtube' && track.videoId) {
      this.audio?.pause();
      this.active = 'youtube';
      await this.ensureYouTube();
      if (token !== this.loadToken || !this.yt) return;
      if (autoplay) this.yt.loadVideoById({ videoId: track.videoId, startSeconds: startSec });
      else this.yt.cueVideoById({ videoId: track.videoId, startSeconds: startSec });
    } else if (track.source === 'local' && track.localId) {
      if (this.yt && this.active === 'youtube') this.yt.pauseVideo();
      this.active = 'local';
      const file = await fileGet(track.localId);
      if (token !== this.loadToken) return;
      if (!file) {
        this.ev?.onError('This local file is no longer in your library.', true);
        return;
      }
      const a = this.ensureAudio();
      if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = URL.createObjectURL(file.blob);
      a.src = this.objectUrl;
      a.volume = this.volume / 100;
      a.muted = this.muted;
      a.currentTime = startSec;
      if (autoplay) await a.play().catch(() => this.ev?.onPlaying(false));
    }
  }

  play() {
    this.userPaused = false;
    this.pausedInBackground = false;
    if (this.active === 'youtube') this.yt?.playVideo();
    else if (this.active === 'local') this.audio?.play().catch(() => this.ev?.onPlaying(false));
  }

  pause() {
    this.userPaused = true;
    if (this.active === 'youtube') this.yt?.pauseVideo();
    else if (this.active === 'local') this.audio?.pause();
  }

  stop() {
    this.loadToken++;
    if (this.active === 'youtube') this.yt?.stopVideo();
    if (this.audio) {
      this.audio.pause();
      this.audio.removeAttribute('src');
    }
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = null;
    this.active = null;
  }

  seek(sec: number) {
    if (this.active === 'youtube') this.yt?.seekTo(sec, true);
    else if (this.active === 'local' && this.audio) this.audio.currentTime = sec;
  }

  position(): number {
    try {
      if (this.active === 'youtube') return this.yt?.getCurrentTime() ?? 0;
      if (this.active === 'local') return this.audio?.currentTime ?? 0;
    } catch {
      /* player not ready */
    }
    return 0;
  }

  duration(): number {
    try {
      if (this.active === 'youtube') return this.yt?.getDuration() ?? 0;
      if (this.active === 'local') return Number.isFinite(this.audio?.duration) ? this.audio!.duration : 0;
    } catch {
      /* not ready */
    }
    return 0;
  }

  setVolume(v: number) {
    this.volume = Math.max(0, Math.min(100, Math.round(v)));
    this.yt?.setVolume(this.volume);
    if (this.audio) this.audio.volume = this.volume / 100;
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.yt) m ? this.yt.mute() : this.yt.unMute();
    if (this.audio) this.audio.muted = m;
  }
}

export const engine = new AudioEngine();
