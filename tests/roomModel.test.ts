import { describe, expect, it } from 'vitest';
import { createRoom, reduce, parseEvent, sortedQueue, expectedPosition, pruneMembers, voteSkipReached, makeRoomCode, type RoomItem, type Member } from '../src/social/roomModel';

const m = (id: string, at = 0): Member => ({ id, name: id.toUpperCase(), joinedAt: at, lastSeen: at });
const item = (uid: string, by: string, at: number, vid = 'abcdefghijk'): RoomItem => ({ uid, addedBy: by, addedAt: at, votes: {}, track: { id: `yt:${vid}`, source: 'youtube', videoId: vid, title: uid, artist: 'X' } });

function room() {
  let s = createRoom('ABC123', m('host'), 'Test', 0);
  s = reduce(s, { type: 'join', member: m('bob', 1) }, 1);
  s = reduce(s, { type: 'join', member: m('cat', 2) }, 2);
  return s;
}

describe('listening room model', () => {
  it('first added song starts immediately, later ones queue', () => {
    let s = room();
    s = reduce(s, { type: 'add', item: item('a', 'bob', 10) }, 10);
    expect(s.nowPlaying?.uid).toBe('a');
    expect(s.playback.playing).toBe(true);
    s = reduce(s, { type: 'add', item: item('b', 'cat', 11) }, 11);
    expect(s.queue.map((q) => q.uid)).toEqual(['b']);
  });

  it('votes reorder the queue; ties keep insertion order', () => {
    let s = room();
    for (const [uid, at] of [['now', 1], ['x', 2], ['y', 3], ['z', 4]] as const) s = reduce(s, { type: 'add', item: item(uid, 'bob', at) }, at);
    s = reduce(s, { type: 'vote', uid: 'z', memberId: 'bob', value: 1 }, 5);
    s = reduce(s, { type: 'vote', uid: 'z', memberId: 'cat', value: 1 }, 5);
    s = reduce(s, { type: 'vote', uid: 'x', memberId: 'cat', value: -1 }, 5);
    expect(sortedQueue(s.queue).map((q) => q.uid)).toEqual(['z', 'y', 'x']);
    // changing a vote replaces it, value 0 removes it
    s = reduce(s, { type: 'vote', uid: 'z', memberId: 'bob', value: 0 }, 6);
    expect(Object.keys(s.queue.find((q) => q.uid === 'z')!.votes)).toEqual(['cat']);
  });

  it('advance is idempotent and picks the highest-voted song', () => {
    let s = room();
    s = reduce(s, { type: 'add', item: item('now', 'bob', 1) }, 1);
    s = reduce(s, { type: 'add', item: item('x', 'bob', 2) }, 2);
    s = reduce(s, { type: 'add', item: item('y', 'bob', 3) }, 3);
    s = reduce(s, { type: 'vote', uid: 'y', memberId: 'cat', value: 1 }, 4);
    const a = reduce(s, { type: 'advance', fromUid: 'now', by: 'host' }, 5);
    expect(a.nowPlaying?.uid).toBe('y');
    const b = reduce(a, { type: 'advance', fromUid: 'now', by: 'bob' }, 5);
    expect(b).toBe(a); // duplicate advance ignored
  });

  it('only DJs control playback unless controls are open', () => {
    let s = room();
    s = reduce(s, { type: 'add', item: item('now', 'bob', 1) }, 1);
    const before = s.playback;
    s = reduce(s, { type: 'control', action: 'pause', positionSec: 30, by: 'cat' }, 2);
    expect(s.playback).toBe(before);
    s = reduce(s, { type: 'settings', by: 'host', openControls: true }, 3);
    s = reduce(s, { type: 'control', action: 'pause', positionSec: 30, by: 'cat' }, 4);
    expect(s.playback.playing).toBe(false);
    expect(s.playback.positionSec).toBe(30);
    // non-hosts can't change settings
    const t = reduce(s, { type: 'settings', by: 'cat', openControls: false }, 5);
    expect(t.openControls).toBe(true);
  });

  it('vote-skip lets a non-DJ advance once half the room votes down', () => {
    let s = room();
    s = reduce(s, { type: 'add', item: item('now', 'host', 1) }, 1);
    s = reduce(s, { type: 'add', item: item('next', 'host', 2) }, 2);
    expect(reduce(s, { type: 'advance', fromUid: 'now', by: 'cat' }, 3).nowPlaying?.uid).toBe('now');
    s = reduce(s, { type: 'vote', uid: 'now', memberId: 'cat', value: -1 }, 3);
    s = reduce(s, { type: 'vote', uid: 'now', memberId: 'bob', value: -1 }, 3);
    expect(voteSkipReached(s)).toBe(true);
    expect(reduce(s, { type: 'advance', fromUid: 'now', by: 'cat' }, 4).nowPlaying?.uid).toBe('next');
  });

  it('host leaving hands the room to the earliest member', () => {
    let s = room();
    s = reduce(s, { type: 'leave', memberId: 'host' }, 10);
    expect(s.hostId).toBe('bob');
    expect(s.members.bob.isDj).toBe(true);
  });

  it('prunes silent members but never yourself', () => {
    let s = room();
    s = reduce(s, { type: 'heartbeat', memberId: 'bob' }, 50_000);
    s = pruneMembers(s, 60_000, 'host');
    expect(Object.keys(s.members).sort()).toEqual(['bob', 'host']);
  });

  it('expected position advances only while playing', () => {
    expect(expectedPosition({ playing: true, positionSec: 10, updatedAt: 1000 }, 3000)).toBe(12);
    expect(expectedPosition({ playing: false, positionSec: 10, updatedAt: 1000 }, 3000)).toBe(10);
  });

  it('caps the chat/activity feed', () => {
    let s = room();
    for (let i = 0; i < 300; i++) s = reduce(s, { type: 'chat', id: `c${i}`, from: 'bob', text: 'hi' }, i);
    expect(s.feed.length).toBe(120);
  });

  it('makes 6-character codes from an unambiguous alphabet', () => {
    for (let i = 0; i < 50; i++) expect(makeRoomCode()).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
  });
});

describe('peer message validation', () => {
  it('rejects malformed and hostile input', () => {
    expect(parseEvent('not json', 0)).toBeNull();
    expect(parseEvent('{"type":"nope"}', 0)).toBeNull();
    expect(parseEvent({ type: 'vote', uid: 'a', memberId: 'b', value: 5 }, 0)).toBeNull();
    expect(parseEvent({ type: 'react', uid: 'a', from: 'b', emoji: '<script>' }, 0)).toBeNull();
    expect(parseEvent('x'.repeat(300_000), 0)).toBeNull();
    // local files and bad video ids can never be shared
    expect(parseEvent({ type: 'add', item: { uid: 'u', addedBy: 'b', track: { source: 'local', localId: 'x' } } }, 0)).toBeNull();
    expect(parseEvent({ type: 'add', item: { uid: 'u', addedBy: 'b', track: { source: 'youtube', videoId: '../../etc' } } }, 0)).toBeNull();
  });

  it('cleans text and drops unsafe artwork urls', () => {
    const e = parseEvent(
      { type: 'add', item: { uid: 'u', addedBy: 'b', votes: { b: 1 }, track: { source: 'youtube', videoId: 'dQw4w9WgXcQ', title: 'Hi\u0000‮there', artist: 'A', artwork: 'javascript:alert(1)' } } },
      0,
    );
    expect(e?.type).toBe('add');
    if (e?.type !== 'add') return;
    expect(e.item.track.title).toBe('Hi there');
    expect(e.item.track.artwork).toBeUndefined();
    expect(e.item.votes).toEqual({}); // votes can't be smuggled in with an add
  });

  it('re-bases snapshot and control positions by the reported delay', () => {
    const snap = parseEvent({ type: 'snapshot', elapsedMs: 2000, state: { ...room(), nowPlaying: item('a', 'bob', 1), playback: { playing: true, positionSec: 10, updatedAt: 0 } } }, 0);
    expect(snap?.type === 'snapshot' && snap.state.playback.positionSec).toBe(12);
    const ctl = parseEvent({ type: 'control', action: 'seek', positionSec: 5, elapsedMs: 500, by: 'x' }, 0);
    expect(ctl?.type === 'control' && ctl.positionSec).toBe(5.5);
  });
});
