import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { newVaultKey, seal, unseal } from '../src/core/vault';
// @ts-expect-error plain ESM module without types
import { createRelay } from '../server/relay.mjs';

describe('secret vault encryption', () => {
  it('round-trips and never stores plaintext', async () => {
    const key = await newVaultKey();
    const secret = 'AIzaSyEXAMPLE-not-a-real-key-000000000';
    const sealed = await seal(key, secret);
    const bytes = new TextDecoder().decode(new Uint8Array(sealed.data));
    expect(bytes.includes('AIza')).toBe(false);
    expect(await unseal(key, sealed)).toBe(secret);
  });
  it('uses a fresh IV each time and keys are not extractable', async () => {
    const key = await newVaultKey();
    const a = await seal(key, 'x');
    const b = await seal(key, 'x');
    expect(Buffer.from(a.iv).equals(Buffer.from(b.iv))).toBe(false);
    await expect(crypto.subtle.exportKey('raw', key)).rejects.toBeTruthy();
  });
  it('rejects tampered ciphertext', async () => {
    const key = await newVaultKey();
    const s = await seal(key, 'hello');
    new Uint8Array(s.data)[0] ^= 1;
    await expect(unseal(key, s)).rejects.toBeTruthy();
  });
});

describe('room relay (real WebSockets on localhost)', () => {
  let relay: { port: number; close: () => Promise<void>; rooms: Map<string, Set<unknown>> };
  beforeAll(async () => {
    relay = await createRelay({ port: 0, host: '127.0.0.1', burst: 5, ratePerSec: 1 });
  });
  afterAll(() => relay.close());

  const connect = (room: string) =>
    new Promise<WebSocket>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${relay.port}/?room=${room}`);
      ws.once('open', () => resolve(ws));
      ws.once('error', reject);
    });
  const nextMessage = (ws: WebSocket, ms = 500) =>
    new Promise<string | null>((resolve) => {
      const t = setTimeout(() => resolve(null), ms);
      ws.once('message', (d) => {
        clearTimeout(t);
        resolve(d.toString());
      });
    });

  it('forwards messages to other members of the same room only', async () => {
    const a = await connect('ROOM01');
    const b = await connect('ROOM01');
    const c = await connect('OTHER1');
    const gotB = nextMessage(b);
    const gotC = nextMessage(c, 300);
    const gotA = nextMessage(a, 300);
    a.send(JSON.stringify({ type: 'chat', text: 'hi' }));
    expect(JSON.parse((await gotB)!)).toEqual({ type: 'chat', text: 'hi' });
    expect(await gotC).toBeNull();
    expect(await gotA).toBeNull(); // no echo to the sender
    [a, b, c].forEach((w) => w.close());
  });

  it('rejects bad room codes', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${relay.port}/?room=bad!`);
    const code = await new Promise<number>((r) => ws.once('close', (c) => r(c)));
    expect(code).toBe(1008);
  });

  it('rate-limits floods', async () => {
    const a = await connect('FLOOD1');
    const b = await connect('FLOOD1');
    let received = 0;
    b.on('message', () => received++);
    for (let i = 0; i < 40; i++) a.send('{"type":"heartbeat","memberId":"a"}');
    await new Promise((r) => setTimeout(r, 300));
    expect(received).toBeGreaterThan(0);
    expect(received).toBeLessThanOrEqual(6);
    a.close();
    b.close();
  });

  it('a member can reconnect after a dropped connection and keep receiving', async () => {
    const a = await connect('RECON1');
    let b = await connect('RECON1');
    b.terminate();
    await new Promise((r) => setTimeout(r, 100));
    b = await connect('RECON1');
    const got = nextMessage(b);
    a.send('{"type":"heartbeat","memberId":"a"}');
    expect(await got).toContain('heartbeat');
    a.close();
    b.close();
    await new Promise((r) => setTimeout(r, 100));
    expect(relay.rooms.has('RECON1')).toBe(false); // empty rooms are cleaned up
  });
});
