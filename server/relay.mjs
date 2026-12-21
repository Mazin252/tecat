// Tecat room relay — a tiny WebSocket fan-out server for listening rooms
// across devices. It forwards small JSON control messages between members of
// the same room. It never sees, stores or streams audio, and keeps no history.
//
//   PORT=8787 ALLOWED_ORIGINS=https://your-site.example node server/relay.mjs
//
// Put it behind TLS (wss://) in production, e.g. with Caddy or nginx.
import { WebSocketServer } from 'ws';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

const ROOM_RE = /^[A-Z0-9]{6}$/;

export function createRelay({ port = 8787, host = '0.0.0.0', allowedOrigins = [], maxPerRoom = 50, maxMessageBytes = 64 * 1024, ratePerSec = 8, burst = 30 } = {}) {
  const rooms = new Map(); // code -> Set<ws>
  const server = createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  const wss = new WebSocketServer({ server, maxPayload: maxMessageBytes });

  wss.on('connection', (ws, req) => {
    const origin = req.headers.origin ?? '';
    if (allowedOrigins.length && !allowedOrigins.includes(origin)) return ws.close(1008, 'origin not allowed');
    const url = new URL(req.url ?? '/', 'http://relay');
    const code = (url.searchParams.get('room') ?? '').toUpperCase();
    if (!ROOM_RE.test(code)) return ws.close(1008, 'bad room code');
    let members = rooms.get(code);
    if (!members) rooms.set(code, (members = new Set()));
    if (members.size >= maxPerRoom) return ws.close(1013, 'room full');
    members.add(ws);

    ws.isAlive = true;
    ws.tokens = burst;
    ws.lastRefill = Date.now();
    ws.on('pong', () => (ws.isAlive = true));
    ws.on('message', (data, isBinary) => {
      if (isBinary) return;
      // token-bucket rate limit per connection
      const now = Date.now();
      ws.tokens = Math.min(burst, ws.tokens + ((now - ws.lastRefill) / 1000) * ratePerSec);
      ws.lastRefill = now;
      if (ws.tokens < 1) return;
      ws.tokens -= 1;
      const text = data.toString();
      for (const peer of members) if (peer !== ws && peer.readyState === 1) peer.send(text);
    });
    ws.on('close', () => {
      members.delete(ws);
      if (!members.size) rooms.delete(code);
    });
    ws.on('error', () => ws.terminate());
  });

  // Drop dead connections so rooms empty out.
  const interval = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, 30_000);

  return new Promise((resolve) => {
    server.listen(port, host, () => {
      resolve({
        port: server.address().port,
        rooms,
        close: () =>
          new Promise((r) => {
            clearInterval(interval);
            for (const ws of wss.clients) ws.terminate();
            wss.close(() => server.close(() => r()));
          }),
      });
    });
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const port = Number(process.env.PORT ?? 8787);
  const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  createRelay({ port, allowedOrigins }).then((r) => console.log(`Tecat relay listening on :${r.port}${allowedOrigins.length ? ` (origins: ${allowedOrigins.join(', ')})` : ''}`));
}
