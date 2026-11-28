// Synthetic face meshes for bots: lays out the real MESH_INDICES/MESH_EDGES graph (apps/client/src/net/mesh.ts)
// as a stylised face (oval, eyes, irises, brows, nose, lips) so bot faces look right on the screen's mesh wall.
import type { FaceState } from '@grant/shared';
import { MESH_EDGES, MESH_INDICES } from '../../apps/client/src/net/mesh';

type Pt = { x: number; y: number };
type Kind = 'oval' | 'lipsOuter' | 'lipsInner' | 'eyeR' | 'eyeL' | 'irisR' | 'irisL' | 'browR' | 'browL' | 'nose' | 'other';

// Landmark ids that identify each MediaPipe contour group.
const MARKERS: Array<[Kind, number]> = [
  ['oval', 10], ['lipsOuter', 61], ['lipsInner', 78], ['eyeR', 33], ['eyeL', 263],
  ['irisR', 469], ['irisL', 474], ['browR', 70], ['browL', 300], ['browR', 46], ['browL', 276], ['nose', 4],
];

interface Comp { kind: Kind; order: number[] /* positions into MESH_INDICES */; loop: boolean; lower: boolean }

function components(): Comp[] {
  const n = MESH_INDICES.length;
  const adj: number[][] = Array.from({ length: n }, () => []);
  for (const [a, b] of MESH_EDGES) { if (a === b) continue; adj[a].push(b); adj[b].push(a); }
  const seen = new Array(n).fill(false);
  const comps: Comp[] = [];
  for (let s = 0; s < n; s++) {
    if (seen[s]) continue;
    // collect component
    const nodes: number[] = [];
    const stack = [s]; seen[s] = true;
    while (stack.length) { const v = stack.pop()!; nodes.push(v); for (const w of adj[v]) if (!seen[w]) { seen[w] = true; stack.push(w); } }
    // walk order: start at an endpoint if any (chain), else anywhere (loop); greedy neighbour walk
    const ends = nodes.filter((v) => adj[v].length === 1);
    const start = ends[0] ?? nodes[0];
    const order: number[] = [];
    const used = new Set<number>();
    let cur: number | undefined = start;
    while (cur !== undefined) {
      order.push(cur); used.add(cur);
      cur = adj[cur].find((w) => !used.has(w));
      if (cur === undefined) { const rest = nodes.find((v) => !used.has(v)); cur = rest; }
    }
    const ids = new Set(nodes.map((v) => MESH_INDICES[v]));
    const kind = MARKERS.find(([, id]) => ids.has(id))?.[0] ?? 'other';
    comps.push({ kind, order, loop: ends.length === 0, lower: ids.has(46) || ids.has(276) });
  }
  return comps;
}

const COMPS = components();

export interface FaceParams { smile: number; frown: number; open: number; squint: number; brow: number; tilt: number; dx: number; dy: number; scale: number }

export function faceParams(state: FaceState, t: number, seed: number): FaceParams {
  const wob = (f: number) => Math.sin(t / 1000 * f + seed);
  const p: FaceParams = { smile: 0.1, frown: 0, open: 0.05, squint: 0, brow: 0, tilt: wob(0.7) * 0.05, dx: wob(0.5) * 0.02, dy: wob(0.9) * 0.015, scale: 1 + wob(0.3) * 0.02 };
  if (state === 'ECHT') { p.smile = 1; p.squint = 0.5; p.open = 0.25; }
  else if (state === 'FAKE') { p.smile = 0.8; p.open = 0.05; }
  else if (state === 'laughing') { p.smile = 1; p.open = 0.9 + wob(12) * 0.1; p.squint = 0.6; }
  else if (state === 'grumpy') { p.frown = 1; p.brow = 1; p.smile = 0; }
  return p;
}

/** Quantised flat [x,y,…] array (0..255) in MESH_INDICES order. */
export function synthMesh(state: FaceState, t: number, seed: number): number[] {
  const P = faceParams(state, t, seed);
  const pts: Pt[] = new Array(MESH_INDICES.length).fill(null).map(() => ({ x: 0.5, y: 0.5 }));
  for (const c of COMPS) {
    const N = c.order.length;
    c.order.forEach((pos, i) => {
      const u = c.loop ? i / N : i / Math.max(1, N - 1);
      const a = u * Math.PI * 2;
      let x = 0.5, y = 0.5;
      switch (c.kind) {
        case 'oval': x = 0.5 + Math.sin(a) * 0.42; y = 0.5 - Math.cos(a) * 0.5; break;
        case 'lipsOuter': case 'lipsInner': {
          const rx = c.kind === 'lipsOuter' ? 0.17 : 0.12;
          const ry = c.kind === 'lipsOuter' ? 0.05 + P.open * 0.04 : 0.008 + P.open * 0.05;
          const cx = 0.5, cy = 0.78;
          x = cx + Math.cos(a) * rx; y = cy + Math.sin(a) * ry;
          const k = ((x - cx) / rx) ** 2;
          y += (-P.smile * 0.05 + P.frown * 0.05) * k;
          break;
        }
        case 'eyeR': case 'eyeL': {
          const cx = c.kind === 'eyeR' ? 0.67 : 0.33;
          x = cx + Math.cos(a) * 0.085; y = 0.42 + Math.sin(a) * 0.035 * (1 - P.squint * 0.6);
          break;
        }
        case 'irisR': case 'irisL': {
          const cx = c.kind === 'irisR' ? 0.67 : 0.33;
          x = cx + Math.cos(a) * 0.022; y = 0.42 + Math.sin(a) * 0.022 * (1 - P.squint * 0.5);
          break;
        }
        case 'browR': case 'browL': {
          const cx = c.kind === 'browR' ? 0.67 : 0.33;
          const rel = c.loop ? Math.cos(a) : u * 2 - 1;
          x = cx + rel * 0.11;
          y = 0.31 + (c.loop ? Math.sin(a) * 0.012 : 0) + (c.lower ? 0.02 : 0) - P.smile * 0.01;
          const inner = c.kind === 'browR' ? -rel : rel; // +1 at the inner end (towards the nose)
          y += P.brow * 0.035 * Math.max(0, inner);
          break;
        }
        case 'nose': x = 0.5; y = 0.42 + u * 0.24; break;
        default: break;
      }
      // head motion
      x = 0.5 + (x - 0.5) * P.scale + P.dx; y = 0.5 + (y - 0.5) * P.scale + P.dy;
      const rx = x - 0.5, ry = y - 0.5;
      pts[pos] = { x: 0.5 + rx * Math.cos(P.tilt) - ry * Math.sin(P.tilt), y: 0.5 + rx * Math.sin(P.tilt) + ry * Math.cos(P.tilt) };
    });
  }
  const out: number[] = [];
  for (const p of pts) out.push(Math.max(0, Math.min(255, Math.round(p.x * 255))), Math.max(0, Math.min(255, Math.round(p.y * 255))));
  return out;
}
