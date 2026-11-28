// Mock-only: synthesises plausible face-mesh wireframes in MESH_INDICES wire order (0..255 pairs),
// so the big-screen mesh wall can be designed without real phones.
import { FaceLandmarker } from '@mediapipe/tasks-vision';
import { MESH_INDICES } from '../net/mesh';

type Conn = { start: number; end: number };
type P = { x: number; y: number };

function paths(conns: Conn[]): number[][] {
  const out: number[][] = [];
  let cur: number[] | null = null;
  for (const c of conns) {
    if (cur && cur[cur.length - 1] === c.start) cur.push(c.end);
    else { cur = [c.start, c.end]; out.push(cur); }
  }
  return out;
}

export interface FaceParams {
  tilt: number;    // radians
  smile: number;   // -1 (frown) .. 1 (smile)
  open: number;    // 0..1 mouth open
  brow: number;    // -1 (lowered/grumpy) .. 1 (raised)
  blink: number;   // 0..1 (1 = closed)
  look: number;    // -1..1 iris x offset
  squash: number;  // 0.9..1.1 face width factor
}

const F = FaceLandmarker;
const OVAL = paths(F.FACE_LANDMARKS_FACE_OVAL);
const LIPS = paths(F.FACE_LANDMARKS_LIPS);
const LEYE = paths(F.FACE_LANDMARKS_LEFT_EYE);
const REYE = paths(F.FACE_LANDMARKS_RIGHT_EYE);
const LBROW = paths(F.FACE_LANDMARKS_LEFT_EYEBROW);
const RBROW = paths(F.FACE_LANDMARKS_RIGHT_EYEBROW);
const LIRIS = paths(F.FACE_LANDMARKS_LEFT_IRIS);
const RIRIS = paths(F.FACE_LANDMARKS_RIGHT_IRIS);
const NOSE = [168, 6, 197, 195, 5, 4, 1, 19, 94, 2];

export function synthFace(p: FaceParams): number[] {
  const pos = new Map<number, P>();
  const set = (i: number, x: number, y: number) => { if (!pos.has(i)) pos.set(i, { x, y }); };

  // face oval: closed loop from the forehead top
  const oval = OVAL[0] ?? [];
  const n = oval.length - 1;
  oval.forEach((idx, k) => {
    const a = -Math.PI / 2 + (k / n) * Math.PI * 2;
    const ry = Math.sin(a) > 0 ? 0.47 : 0.44; // chin a bit longer
    set(idx, 0.5 + Math.cos(a) * 0.36 * p.squash, 0.5 + Math.sin(a) * ry);
  });

  // lips: [outer lower, outer upper, inner lower, inner upper], each left -> right
  const mouthY = 0.79;
  LIPS.forEach((path, k) => {
    const outer = k < 2, lower = k % 2 === 0;
    const rx = outer ? 0.15 : 0.11;
    const ry = outer ? (lower ? 0.05 + p.open * 0.06 : 0.035) : (lower ? 0.01 + p.open * 0.07 : 0.008);
    path.forEach((idx, j) => {
      const t = j / (path.length - 1);
      const x = 0.5 - rx + 2 * rx * t;
      const arc = Math.sin(Math.PI * t);
      const corner = (1 - arc) * -p.smile * 0.045; // corners up when smiling
      const yy = mouthY + corner + (lower ? arc * ry : -arc * ry) - (outer ? 0 : 0) + (lower ? p.open * 0.02 : 0);
      set(idx, x, yy);
    });
  });

  // eyes: two lids from outer to inner corner
  const eye = (ps: number[][], cx: number, side: number) => ps.forEach((path, k) => {
    path.forEach((idx, j) => {
      const t = j / (path.length - 1);
      const x = cx + side * 0.085 * Math.cos(Math.PI * t);
      const open = (k === 0 ? 0.028 : -0.04) * (1 - p.blink * 0.9) * (1 - Math.max(0, p.smile) * 0.35);
      set(idx, x, 0.43 + Math.sin(Math.PI * t) * open);
    });
  });
  eye(LEYE, 0.66, 1);
  eye(REYE, 0.34, -1);

  // brows: two edges from outer to inner
  const brow = (ps: number[][], cx: number, side: number) => ps.forEach((path, k) => {
    path.forEach((idx, j) => {
      const t = j / (path.length - 1);
      const x = cx + side * (0.11 - 0.2 * t);
      const inner = t; // grumpy: inner ends drop
      const y = 0.335 - Math.sin(Math.PI * (0.2 + t * 0.6)) * 0.025 - (k === 1 ? 0.02 : 0)
        - p.brow * 0.03 + Math.max(0, -p.brow) * inner * 0.035;
      set(idx, x, y);
    });
  });
  brow(LBROW, 0.65, 1);
  brow(RBROW, 0.35, -1);

  // irises
  const iris = (ps: number[][], cx: number) => ps.forEach((path) => path.forEach((idx, j) => {
    const a = (j / (path.length - 1)) * Math.PI * 2;
    set(idx, cx + p.look * 0.02 + Math.cos(a) * 0.022, 0.43 + Math.sin(a) * 0.022 * (1 - p.blink));
  }));
  iris(LIRIS, 0.66);
  iris(RIRIS, 0.34);

  // nose line
  NOSE.forEach((idx, k) => set(idx, 0.5 + (k > 6 ? (k - 6) * 0.004 : 0), 0.43 + (k / (NOSE.length - 1)) * 0.25));

  const c = Math.cos(p.tilt), s = Math.sin(p.tilt);
  const out: number[] = [];
  for (const i of MESH_INDICES) {
    const q = pos.get(i) ?? { x: 0.5, y: 0.5 };
    const dx = q.x - 0.5, dy = q.y - 0.5;
    const x = 0.5 + dx * c - dy * s, y = 0.5 + dx * s + dy * c;
    out.push(Math.max(0, Math.min(255, Math.round(x * 255))), Math.max(0, Math.min(255, Math.round(y * 255))));
  }
  return out;
}
