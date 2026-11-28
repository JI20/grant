// Big-screen face-mesh wall: live glowing wireframes of every player (numbers only, never images).
// Subscribes to 'mesh' messages, interpolates between frames and draws on a single canvas.
import { useEffect, useRef } from 'react';
import type { FaceState, ServerMsg } from '@grant/shared';
import { MESH_EDGES } from '../net/mesh';

export const STATE_COLOR: Record<FaceState, string> = {
  neutral: '#5ff3ff', grumpy: '#ff9a2e', laughing: '#ffe14a', ECHT: '#4ee07a', FAKE: '#ff4d6a',
};
const STATE_TAG: Partial<Record<FaceState, string>> = {
  grumpy: 'GRANTIG', laughing: 'LACHT', ECHT: 'ECHT', FAKE: 'FAKE',
};

interface Tracked {
  id: string; nickname?: string; state: FaceState; grumpy: number;
  cur: Float32Array; tgt: Float32Array; seen: number; born: number; flash: number;
}

export interface MeshStats { faces: number; framesPerSec: number }

type Subscribe = (l: (m: ServerMsg) => void) => () => void;

export function MeshWall({ subscribe, max = 24, compact = false, onStats, forceState }: {
  subscribe: Subscribe;
  max?: number;
  compact?: boolean;               // small strip (lobby): no tags, tighter
  onStats?: (s: MeshStats) => void;
  forceState?: FaceState | null;   // e.g. finale: everyone ECHT
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const faces = useRef(new Map<string, Tracked>());
  const frames = useRef(0);
  const statsRef = useRef(onStats);
  statsRef.current = onStats;
  const forceRef = useRef(forceState);
  forceRef.current = forceState;

  useEffect(() => subscribe((m) => {
    if (m.type !== 'mesh') return;
    const now = performance.now();
    frames.current += m.faces.length;
    for (const f of m.faces) {
      if (!f.pts || f.pts.length < 4) continue;
      let t = faces.current.get(f.id);
      if (!t || t.tgt.length !== f.pts.length) {
        t = {
          id: f.id, nickname: f.nickname, state: f.state ?? 'neutral', grumpy: f.grumpy ?? 0,
          cur: Float32Array.from(f.pts), tgt: Float32Array.from(f.pts), seen: now, born: now, flash: 0,
        };
        faces.current.set(f.id, t);
      } else {
        t.tgt.set(f.pts);
      }
      const st = f.state ?? 'neutral';
      if (st !== t.state && st !== 'neutral') t.flash = now;
      t.state = st;
      t.grumpy = f.grumpy ?? 0;
      t.nickname = f.nickname;
      t.seen = now;
    }
  }), [subscribe]);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let lastStats = last;
    let lastFrames = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const cv = canvasRef.current;
      if (!cv) return;
      const now = performance.now();
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const W = cv.clientWidth, H = cv.clientHeight;
      if (!W || !H) return;
      if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
        cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      }
      const c = cv.getContext('2d');
      if (!c) return;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, W, H);

      // prune stale faces
      for (const [id, t] of faces.current) if (now - t.seen > 3500) faces.current.delete(id);
      const list = [...faces.current.values()].sort((a, b) => a.born - b.born).slice(0, max);

      if (now - lastStats > 1000) {
        statsRef.current?.({ faces: list.length, framesPerSec: ((frames.current - lastFrames) * 1000) / (now - lastStats) });
        lastFrames = frames.current; lastStats = now;
      }
      if (!list.length) return;

      // best grid
      const n = list.length;
      let cols = 1, cell = 0;
      for (let k = 1; k <= n; k++) {
        const rows = Math.ceil(n / k);
        const s = Math.min(W / k, (H) / rows);
        if (s > cell) { cell = s; cols = k; }
      }
      const rows = Math.ceil(n / cols);
      const labelH = compact ? 0 : Math.round(Math.max(22, Math.min(38, cell / 7)));
      const offX = (W - cols * cell) / 2, offY = (H - rows * cell) / 2;
      const k = Math.min(1, dt * 12);

      list.forEach((t, i) => {
        for (let j = 0; j < t.cur.length; j++) t.cur[j] += (t.tgt[j] - t.cur[j]) * k;
        const col = i % cols, row = Math.floor(i / cols);
        const x0 = offX + col * cell, y0 = offY + row * cell;
        const pad = cell * (compact ? 0.08 : 0.1);
        const size = cell - pad * 2 - labelH;
        const fx = x0 + (cell - size) / 2, fy = y0 + pad;
        const state = forceRef.current ?? t.state;
        const color = STATE_COLOR[state] ?? STATE_COLOR.neutral;
        const fresh = Math.max(0, 1 - (now - t.flash) / 700);

        // card
        if (!compact) {
          c.save();
          c.globalAlpha = 0.09 + fresh * 0.2;
          c.fillStyle = color;
          roundRect(c, x0 + pad * 0.4, y0 + pad * 0.4, cell - pad * 0.8, cell - pad * 0.8, 10);
          c.fill();
          c.globalAlpha = 0.35 + fresh * 0.5;
          c.strokeStyle = color; c.lineWidth = 1;
          c.stroke();
          c.restore();
        }

        // wireframe
        const P = (idx: number) => [fx + (t.cur[idx * 2] / 255) * size, fy + (t.cur[idx * 2 + 1] / 255) * size] as const;
        c.save();
        c.strokeStyle = color;
        c.lineWidth = Math.max(1, size / 150);
        c.shadowColor = color;
        c.shadowBlur = size / 14;
        c.lineJoin = 'round'; c.lineCap = 'round';
        c.beginPath();
        for (const [a, b] of MESH_EDGES) {
          const [ax, ay] = P(a); const [bx, by] = P(b);
          c.moveTo(ax, ay); c.lineTo(bx, by);
        }
        c.stroke();
        c.shadowBlur = 0;
        c.fillStyle = '#ffffff';
        c.globalAlpha = 0.55;
        const r = Math.max(0.8, size / 220);
        c.beginPath();
        for (let p = 0; p < t.cur.length / 2; p++) { const [px, py] = P(p); c.rect(px - r / 2, py - r / 2, r, r); }
        c.fill();
        c.restore();

        if (!compact) {
          // label
          c.save();
          c.font = `700 ${Math.max(12, Math.min(26, cell / 8.5))}px Archivo, system-ui, sans-serif`;
          c.textAlign = 'center'; c.textBaseline = 'middle';
          const ly = y0 + cell - pad - labelH / 2 + 2;
          c.fillStyle = 'rgba(220,232,250,.85)';
          const tag = STATE_TAG[state];
          const name = (t.nickname || 'Gast').slice(0, 12);
          if (cell < 150) {
            // small cells: one word only (state tag wins)
            c.fillStyle = tag ? color : 'rgba(220,232,250,.85)';
            c.fillText(tag ?? name, x0 + cell / 2, ly);
          } else {
            const left = tag ? `${name} · ` : name;
            const wl = c.measureText(left).width, wt = tag ? c.measureText(tag).width : 0;
            const sx = x0 + cell / 2 - (wl + wt) / 2;
            c.textAlign = 'left';
            c.fillStyle = 'rgba(220,232,250,.85)';
            c.fillText(left, sx, ly);
            if (tag) { c.fillStyle = color; c.fillText(tag, sx + wl, ly); }
          }
          c.restore();
        }
      });

      // scan line
      const sy = ((now / 2600) % 1) * H;
      const grad = c.createLinearGradient(0, sy - 40, 0, sy + 2);
      grad.addColorStop(0, 'rgba(95,243,255,0)');
      grad.addColorStop(1, 'rgba(95,243,255,0.10)');
      c.fillStyle = grad;
      c.fillRect(0, sy - 40, W, 42);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [max, compact]);

  return <canvas ref={canvasRef} className={`mesh-canvas ${compact ? 'compact' : ''}`} />;
}

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}
