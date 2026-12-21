// Formatting and colour helpers.

export function fmtTime(sec: number | undefined): string {
  if (!sec || !Number.isFinite(sec) || sec < 0) return '0:00';
  const s = Math.floor(sec % 60);
  const m = Math.floor(sec / 60) % 60;
  const h = Math.floor(sec / 3600);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

export function timeAgo(t: number, now = Date.now()): string {
  const d = Math.max(0, now - t) / 1000;
  if (d < 45) return 'just now';
  if (d < 3600) return `${Math.round(d / 60)} min ago`;
  if (d < 86400) return `${Math.round(d / 3600)} hr ago`;
  if (d < 86400 * 7) return `${Math.round(d / 86400)} d ago`;
  return new Date(t).toLocaleDateString();
}

export function clockTime(t: number): string {
  return new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function hashHue(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h % 360;
}

/** Deterministic placeholder gradient for items without artwork. */
export function gradientFor(seed: string): string {
  const h = hashHue(seed || 'tecat');
  return `linear-gradient(135deg, hsl(${h} 70% 55%), hsl(${(h + 60) % 360} 75% 40%))`;
}

export function fallbackColor(seed: string): string {
  return `hsl(${hashHue(seed)} 65% 55%)`;
}

const colorCache = new Map<string, string | null>();

/**
 * Average a downscaled artwork image to get a vivid accent colour. Needs the
 * image host to allow CORS; otherwise returns null and callers use a fallback.
 */
export function extractColor(src: string): Promise<string | null> {
  if (colorCache.has(src)) return Promise.resolve(colorCache.get(src)!);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = c.height = 24;
        const ctx = c.getContext('2d', { willReadFrequently: true })!;
        ctx.drawImage(img, 0, 0, 24, 24);
        const { data } = ctx.getImageData(0, 0, 24, 24);
        let r = 0, g = 0, b = 0, w = 0;
        for (let i = 0; i < data.length; i += 4) {
          const R = data[i], G = data[i + 1], B = data[i + 2];
          const max = Math.max(R, G, B), min = Math.min(R, G, B);
          const sat = max ? (max - min) / max : 0;
          const weight = 0.15 + sat * sat * (max / 255);
          r += R * weight; g += G * weight; b += B * weight; w += weight;
        }
        const out = w ? boost(r / w, g / w, b / w) : null;
        colorCache.set(src, out);
        resolve(out);
      } catch {
        colorCache.set(src, null);
        resolve(null);
      }
    };
    img.onerror = () => {
      colorCache.set(src, null);
      resolve(null);
    };
    img.src = src;
  });
}

function boost(r: number, g: number, b: number): string {
  // Convert to HSL and push saturation/lightness into a pleasant accent range.
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0;
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  h = Math.round(h * 60 + 360) % 360;
  return `hsl(${h} ${Math.round(Math.max(45, Math.min(85, s * 100 + 20)))}% ${Math.round(Math.max(48, Math.min(66, l * 100 + 10)))}%)`;
}

export function cls(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

export function uid(): string {
  return crypto.randomUUID();
}
