// Generates src-tauri/app-icon.png (1024×1024) — the Tecat mark: a rounded
// square with a purple→black gradient and a white arc. Uses only Node's
// built-in zlib, so no image tools are needed. Then run:
//   npx @tauri-apps/cli icon src-tauri/app-icon.png
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

function render(S) {
const px = Buffer.alloc(S * S * 4);
const lerp = (a, b, t) => a + (b - a) * t;
const stops = [
  [0, [176, 110, 255]],
  [0.5, [112, 40, 220]],
  [1, [24, 6, 48]],
];
function grad(t) {
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i][0]) {
      const k = (t - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]);
      return stops[i - 1][1].map((c, j) => lerp(c, stops[i][1][j], k));
    }
  }
  return stops.at(-1)[1];
}
const R = S * 0.225; // corner radius
const cx = S / 2, cy = S * 0.62, rOuter = S * 0.293, rInner = S * 0.244; // arc ring
for (let y = 0; y < S; y++) {
  for (let x = 0; x < S; x++) {
    // rounded-rect coverage with 1px anti-aliasing
    const dx = Math.max(R - x, x - (S - 1 - R), 0);
    const dy = Math.max(R - y, y - (S - 1 - R), 0);
    const d = Math.hypot(dx, dy) - R;
    const a = Math.max(0, Math.min(1, 0.5 - d));
    let [r, g, b] = grad((x + y) / (2 * S));
    // white upper arc (a "resonating" wave)
    const dist = Math.hypot(x - cx, y - cy);
    const inRing = y < cy && dist < rOuter && dist > rInner;
    const edge = Math.min(dist - rInner, rOuter - dist);
    if (inRing) {
      const w = Math.max(0, Math.min(1, edge));
      r = lerp(r, 255, w); g = lerp(g, 255, w); b = lerp(b, 255, w);
    }
    const i = (y * S + x) * 4;
    px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = Math.round(a * 255);
  }
}
// PNG encoding
const raw = Buffer.alloc((S * 4 + 1) * S);
for (let y = 0; y < S; y++) px.copy(raw, y * (S * 4 + 1) + 1, y * S * 4, (y + 1) * S * 4);
const crcTable = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
const crc = (buf) => {
  let c = -1;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4);
  c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(S, 0);
ihdr.writeUInt32BE(S, 4);
ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
for (const [S, rel] of [[1024, 'src-tauri/app-icon.png'], [512, 'public/icons/icon-512.png'], [192, 'public/icons/icon-192.png']]) {
  const out = join(root, rel);
  mkdirSync(dirname(out), { recursive: true });
  const png = render(S);
  writeFileSync(out, png);
  console.log(`wrote ${rel} (${png.length} bytes)`);
}
