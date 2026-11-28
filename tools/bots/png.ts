// Tiny PNG encoder + doodles for bots (node zlib + crc32, no deps).
import { deflateSync } from 'node:zlib';

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

/** Grayscale 8-bit image (0 = black, 255 = white) -> PNG data URL. */
export function grayToPngDataUrl(px: Uint8Array, w: number, h: number): string {
  const raw = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w + 1)] = 0;
    for (let x = 0; x < w; x++) raw[y * (w + 1) + 1 + x] = px[y * w + x];
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 0; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${png.toString('base64')}`;
}

class Canvas {
  px: Uint8Array;
  constructor(readonly w = 224, readonly h = 224) { this.px = new Uint8Array(w * h).fill(255); }
  dot(x: number, y: number, r = 3) {
    for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
      const px = Math.round(x + dx), py = Math.round(y + dy);
      if (dx * dx + dy * dy <= r * r && px >= 0 && py >= 0 && px < this.w && py < this.h) this.px[py * this.w + px] = 0;
    }
  }
  line(x0: number, y0: number, x1: number, y1: number, r = 3) {
    const n = Math.max(2, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
    for (let i = 0; i <= n; i++) this.dot(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, r);
  }
  curve(fx: (t: number) => [number, number], steps = 600, r = 3) {
    let [px, py] = fx(0);
    for (let i = 1; i <= steps; i++) { const [x, y] = fx(i / steps); this.line(px, py, x, y, r); px = x; py = y; }
  }
  rect(x: number, y: number, w: number, h: number) {
    this.line(x, y, x + w, y); this.line(x + w, y, x + w, y + h); this.line(x + w, y + h, x, y + h); this.line(x, y + h, x, y);
  }
  toPng() { return grayToPngDataUrl(this.px, this.w, this.h); }
}

const jitter = (a: number) => (Math.random() - 0.5) * a;

export type Doodle = 'heart' | 'sun' | 'beer' | 'house' | 'scribble';
export const DOODLES: Doodle[] = ['heart', 'sun', 'beer', 'house', 'scribble'];

export function doodle(kind: Doodle): string {
  const c = new Canvas();
  const cx = 112 + jitter(16), cy = 112 + jitter(16), s = 0.9 + Math.random() * 0.25;
  switch (kind) {
    case 'heart':
      c.curve((t) => {
        const a = t * Math.PI * 2;
        const x = 16 * Math.sin(a) ** 3, y = 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a);
        return [cx + x * 5.2 * s, cy - 10 - y * 5.2 * s];
      });
      break;
    case 'sun':
      c.curve((t) => [cx + Math.cos(t * Math.PI * 2) * 38 * s, cy + Math.sin(t * Math.PI * 2) * 38 * s]);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        c.line(cx + Math.cos(a) * 50 * s, cy + Math.sin(a) * 50 * s, cx + Math.cos(a) * 80 * s, cy + Math.sin(a) * 80 * s);
      }
      break;
    case 'beer': {
      const x = cx - 45 * s, y = cy - 55 * s, w = 75 * s, h = 120 * s;
      c.rect(x, y, w, h);
      c.curve((t) => [x + w + Math.sin(t * Math.PI) * 32 * s, y + 25 * s + t * 60 * s]);
      c.curve((t) => [x + t * w, y - 8 + Math.sin(t * Math.PI * 4) * 8], 200); // foam
      for (let i = 1; i < 4; i++) c.line(x + (w * i) / 4, y + 20, x + (w * i) / 4, y + h - 15, 2);
      break;
    }
    case 'house':
      c.rect(cx - 55 * s, cy - 15 * s, 110 * s, 85 * s);
      c.line(cx - 65 * s, cy - 10 * s, cx, cy - 75 * s); c.line(cx, cy - 75 * s, cx + 65 * s, cy - 10 * s);
      c.rect(cx - 12 * s, cy + 25 * s, 24 * s, 45 * s);
      break;
    case 'scribble': {
      let x = cx, y = cy;
      for (let i = 0; i < 25; i++) { const nx = 30 + Math.random() * 164, ny = 30 + Math.random() * 164; c.line(x, y, nx, ny, 2); x = nx; y = ny; }
      break;
    }
  }
  return c.toPng();
}
