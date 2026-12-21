// Listening-room relay as a Durable Object (one instance per room code), using
// the WebSocket Hibernation API so idle rooms cost nothing. It only forwards
// small JSON control messages between members — never audio.
import type { Env } from './lib';

const MAX_MEMBERS = 50;
const MAX_MESSAGE = 64 * 1024;
const RATE_PER_SEC = 8;
const BURST = 30;

interface Bucket {
  tokens: number;
  last: number;
}

export class RoomRelay implements DurableObject {
  constructor(private state: DurableObjectState, _env: Env) {}

  async fetch(req: Request): Promise<Response> {
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    if (this.state.getWebSockets().length >= MAX_MEMBERS) return new Response('Room is full', { status: 429 });
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair) as [WebSocket, WebSocket];
    this.state.acceptWebSocket(server);
    server.serializeAttachment({ tokens: BURST, last: Date.now() } satisfies Bucket);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (typeof message !== 'string' || message.length > MAX_MESSAGE) return;
    const b = (ws.deserializeAttachment() as Bucket | null) ?? { tokens: BURST, last: Date.now() };
    const t = Date.now();
    b.tokens = Math.min(BURST, b.tokens + ((t - b.last) / 1000) * RATE_PER_SEC);
    b.last = t;
    if (b.tokens < 1) {
      ws.serializeAttachment(b);
      return; // flood: drop silently
    }
    b.tokens -= 1;
    ws.serializeAttachment(b);
    for (const peer of this.state.getWebSockets()) {
      if (peer === ws) continue;
      try {
        peer.send(message);
      } catch {
        /* peer went away */
      }
    }
  }

  async webSocketClose(ws: WebSocket, code: number) {
    try {
      ws.close(code === 1005 ? 1000 : code, 'bye');
    } catch {
      /* already closed */
    }
  }

  async webSocketError(ws: WebSocket) {
    try {
      ws.close(1011, 'error');
    } catch {
      /* ignore */
    }
  }
}
