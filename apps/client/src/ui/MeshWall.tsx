// Big-screen face-mesh wall: live glowing wireframes of every player (numbers only, never images).
// Subscribes to 'mesh' messages, interpolates between frames and draws on a single canvas.
// v5: no names during challenges — each wireframe is drawn in the player's random colour; the face state
// (ECHT / FAKE / LACHT …) shows as the card glow + a tag under the face.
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
  id: string; nickname?: string; color: string; state: FaceState; grumpy: number;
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
          id: f.id, nickname: f.nickname, color: f.color ?? STATE_COLOR.neutral, state: f.state ?? 'neutral', grumpy: f.grumpy ?? 0,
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
      if (f.color) t.color = f.color;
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
        const stateColor = STATE_COLOR[state] ?? STATE_COLOR.neutral;
        const color = t.color;                       // wireframe = the player's colour (identity)
        const active = state !== 'neutral';
        const fresh = Math.max(0, 1 - (now - t.flash) / 700);

        // card: tinted with the player's colour, glowing in the state colour when something happens
        if (!compact) {
          c.save();
          c.globalAlpha = active ? 0.14 + fresh * 0.22 : 0.06;
          c.fillStyle = active ? stateColor : color;
          roundRect(c, x0 + pad * 0.4, y0 + pad * 0.4, cell - pad * 0.8, cell - pad * 0.8, 10);
          c.fill();
          c.globalAlpha = active ? 0.75 + fresh * 0.25 : 0.3;
          c.strokeStyle = active ? stateColor : color;
          c.lineWidth = active ? Math.max(2, cell / 70) : 1;
          if (active) { c.shadowColor = stateColor; c.shadowBlur = 14 + fresh * 18; }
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
          // label: colour dot (who) + state tag (what) — no names on the big screen during challenges
          c.save();
          const fs = Math.max(12, Math.min(26, cell / 8.5));
          c.font = `800 ${fs}px Archivo, system-ui, sans-serif`;
          c.textBaseline = 'middle';
          const ly = y0 + cell - pad - labelH / 2 + 2;
          const tag = STATE_TAG[state];
          const dotR = Math.max(5, fs * 0.38);
          const tw = tag ? c.measureText(tag).width + dotR * 0.9 : 0;
          const sx = x0 + cell / 2 - (dotR * 2 + tw) / 2;
          c.fillStyle = color;
          c.shadowColor = color; c.shadowBlur = 10;
          c.beginPath(); c.arc(sx + dotR, ly, dotR, 0, Math.PI * 2); c.fill();
          c.shadowBlur = 0;
          if (tag) { c.textAlign = 'left'; c.fillStyle = stateColor; c.fillText(tag, sx + dotR * 2 + dotR * 0.9, ly); }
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
