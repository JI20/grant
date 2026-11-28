// Mock-only: hand-drawn-looking bribe sketches rendered to PNG data URLs for the gallery.
import { DRAWING_SIZE } from '@grant/shared';

type Ctx = CanvasRenderingContext2D;
const S = DRAWING_SIZE;
const j = (v: number, a = 3) => v + (Math.random() - 0.5) * a;

function line(c: Ctx, pts: [number, number][], close = false) {
  c.beginPath();
  pts.forEach(([x, y], i) => (i ? c.lineTo(j(x), j(y)) : c.moveTo(j(x), j(y))));
  if (close) c.closePath();
  c.stroke();
}
function circle(c: Ctx, x: number, y: number, r: number) {
  const pts: [number, number][] = [];
  for (let a = 0; a <= Math.PI * 2 + 0.2; a += 0.25) pts.push([x + Math.cos(a) * r, y + Math.sin(a) * r]);
  line(c, pts);
}

const SHAPES: Record<string, (c: Ctx) => void> = {
  heart: (c) => {
    const pts: [number, number][] = [];
    for (let t = 0; t <= Math.PI * 2 + 0.1; t += 0.15) {
      const x = 16 * Math.sin(t) ** 3, y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
      pts.push([112 + x * 5.2, 105 - y * 5.2]);
    }
    c.strokeStyle = '#d62828'; line(c, pts);
  },
  sun: (c) => {
    c.strokeStyle = '#e9a400'; circle(c, 112, 112, 38);
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 6) line(c, [[112 + Math.cos(a) * 52, 112 + Math.sin(a) * 52], [112 + Math.cos(a) * 80, 112 + Math.sin(a) * 80]]);
  },
  beer: (c) => {
    line(c, [[60, 60], [60, 185], [140, 185], [140, 60]]);
    line(c, [[140, 85], [175, 90], [175, 150], [140, 155]]);
    c.strokeStyle = '#c98a00';
    for (let x = 70; x < 135; x += 14) line(c, [[x, 100], [x + 4, 175]]);
    c.strokeStyle = '#111'; line(c, [[52, 62], [70, 45], [95, 55], [115, 42], [140, 52], [150, 64]]);
  },
  pretzel: (c) => {
    c.strokeStyle = '#8a4b14';
    const pts: [number, number][] = [];
    for (let t = 0; t <= Math.PI * 2 + 0.1; t += 0.12) pts.push([112 + 70 * Math.sin(t), 115 - 55 * Math.sin(2 * t) * 0.6 - 30 * Math.cos(t)]);
    line(c, pts);
    line(c, [[70, 160], [112, 110], [154, 160]]);
  },
  house: (c) => {
    line(c, [[55, 110], [112, 50], [169, 110]]);
    line(c, [[70, 105], [70, 185], [155, 185], [155, 105]]);
    line(c, [[100, 185], [100, 140], [125, 140], [125, 185]]);
  },
  smiley: (c) => {
    c.strokeStyle = '#e9a400'; circle(c, 112, 112, 70);
    c.strokeStyle = '#111'; circle(c, 88, 95, 6); circle(c, 136, 95, 6);
    const pts: [number, number][] = [];
    for (let a = 0.2; a <= Math.PI - 0.2; a += 0.15) pts.push([112 + Math.cos(a) * 40, 120 + Math.sin(a) * 30]);
    line(c, pts);
  },
  flower: (c) => {
    c.strokeStyle = '#2a9d3a'; line(c, [[112, 125], [110, 200]]);
    c.strokeStyle = '#d6336c';
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 3) circle(c, 112 + Math.cos(a) * 28, 90 + Math.sin(a) * 28, 18);
    c.strokeStyle = '#e9a400'; circle(c, 112, 90, 12);
  },
  coffee: (c) => {
    line(c, [[65, 90], [75, 180], [145, 180], [155, 90]], true);
    line(c, [[155, 110], [180, 115], [178, 150], [150, 155]]);
    c.strokeStyle = '#6b4226';
    line(c, [[95, 75], [90, 55], [98, 35]]); line(c, [[120, 75], [115, 55], [123, 35]]);
  },
};

export const FAKE_LABELS = Object.keys(SHAPES);

/** PNG data URL of a quick sketch for `label` (falls back to a scribble). */
export function fakeDrawing(label: string): string {
  const cv = document.createElement('canvas');
  cv.width = S; cv.height = S;
  const c = cv.getContext('2d');
  if (!c) return '';
  c.fillStyle = '#fff'; c.fillRect(0, 0, S, S);
  c.lineWidth = 6; c.lineCap = 'round'; c.lineJoin = 'round'; c.strokeStyle = '#111';
  (SHAPES[label] ?? ((cx: Ctx) => line(cx, Array.from({ length: 12 }, () => [40 + Math.random() * 140, 40 + Math.random() * 140] as [number, number]))))(c);
  return cv.toDataURL('image/png');
}
