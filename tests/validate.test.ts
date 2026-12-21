import { describe, expect, it } from 'vitest';
import { parseYouTubeLink, isDiscordWebhookUrl, isYouTubeApiKey, isRelayUrl, cleanText, safeImageUrl, isGoogleClientId, isDiscordClientId } from '../src/core/validate';

describe('YouTube link parsing', () => {
  it.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', { videoId: 'dQw4w9WgXcQ' }],
    ['https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=PLabcdefghij', { videoId: 'dQw4w9WgXcQ', playlistId: 'PLabcdefghij' }],
    ['youtu.be/dQw4w9WgXcQ?t=5', { videoId: 'dQw4w9WgXcQ' }],
    ['https://youtube.com/shorts/dQw4w9WgXcQ', { videoId: 'dQw4w9WgXcQ' }],
    ['https://music.youtube.com/playlist?list=OLAK5uy_abcdefghijk', { playlistId: 'OLAK5uy_abcdefghijk' }],
    ['https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv', { channelId: 'UCabcdefghijklmnopqrstuv' }],
    ['dQw4w9WgXcQ', { videoId: 'dQw4w9WgXcQ' }],
  ])('%s', (input, expected) => {
    expect(parseYouTubeLink(input)).toEqual(expected);
  });

  it('rejects other sites and junk', () => {
    expect(parseYouTubeLink('https://evil.example/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(parseYouTubeLink('hello world')).toBeNull();
    expect(parseYouTubeLink('')).toBeNull();
  });
});

describe('credential and url validation', () => {
  it('webhooks', () => {
    expect(isDiscordWebhookUrl('https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz_-0123456789')).toBe(true);
    expect(isDiscordWebhookUrl('http://discord.com/api/webhooks/1/abc')).toBe(false);
    expect(isDiscordWebhookUrl('https://discord.com.evil.example/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz')).toBe(false);
  });
  it('keys and ids', () => {
    expect(isYouTubeApiKey('AIza' + 'a'.repeat(35))).toBe(true);
    expect(isYouTubeApiKey('AIza123')).toBe(false);
    expect(isGoogleClientId('1234-abc123.apps.googleusercontent.com')).toBe(true);
    expect(isDiscordClientId('123456789012345678')).toBe(true);
    expect(isDiscordClientId('12ab')).toBe(false);
  });
  it('relay urls must be websockets', () => {
    expect(isRelayUrl('wss://relay.example.org')).toBe(true);
    expect(isRelayUrl('https://relay.example.org')).toBe(false);
  });
  it('cleans text', () => {
    expect(cleanText('  a\u0000b\n\nc  ')).toBe('a b c');
    expect(cleanText(42)).toBe('');
    expect(cleanText('x'.repeat(500), 10)).toHaveLength(10);
  });
  it('allows only https artwork from known hosts', () => {
    expect(safeImageUrl('https://i.ytimg.com/vi/x/hqdefault.jpg')).toBeTruthy();
    expect(safeImageUrl('http://i.ytimg.com/vi/x/hqdefault.jpg')).toBeUndefined();
    expect(safeImageUrl('https://tracker.example/pixel.gif')).toBeUndefined();
  });
});
