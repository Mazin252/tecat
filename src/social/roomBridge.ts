// Breaks the import cycle between the playback controller and listening rooms.
// rooms.ts fills these in; the controller asks them whether a room is driving playback.
import type { Track } from '../music/types';

export const roomHooks = {
  inRoom: (): boolean => false,
  current: (): Track | null => null,
  onEnded: (): void => undefined,
  togglePlay: (): void => undefined,
  skip: (): void => undefined,
  seek: (_sec: number): void => undefined,
  addTrack: (_t: Track): void => undefined,
  onLocalPlayState: undefined as ((playing: boolean) => void) | undefined,
};
