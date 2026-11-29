// v4 Formular 2 (Leidensnachweis, voice): one tile per phone with a live level equalizer (mic analysed
// on the phone, only the level number is sent), a ✓ when the phone's complaint target is reached, and a
// small face wireframe when that phone also streams a mesh. Fed by the same 'mesh' messages as the mesh wall.
import { useEffect, useRef, useState } from 'react';
import type { ServerMsg } from '@grant/shared';
import { MESH_EDGES } from '../net/mesh';

type Subscribe = (l: (m: ServerMsg) => void) => () => void;

interface Tile { id: string; nickname?: string; color: string; level: number; peak: number; done: boolean; doneAt: number; pts: number[]; seen: number; born: number }

export interface VoiceStats { phones: number; done: number }

const BARS = 9;
const PROFILE = [0.35, 0.55, 0.8, 0.95, 1, 0.92, 0.75, 0.55, 0.35];

export function VoiceWall({ subscribe, onStats, max = 24 }: { subscribe: Subscribe; onStats?: (s: VoiceStats) => void; max?: number }) {
  const tiles = useRef(new Map<string, Tile>());
  const [, setTick] = useState(0);
  const statsRef = useRef(onStats);
  statsRef.current = onStats;

  useEffect(() => subscribe((m) => {
    if (m.type !== 'mesh') return;
    const now = Date.now();
    for (const f of m.faces) {
      let t = tiles.current.get(f.id);
      if (!t) {
        t = { id: f.id, nickname: f.nickname, color: f.color ?? '#5ff3ff', level: 0, peak: 0, done: false, doneAt: 0, pts: [], seen: now, born: now };
        tiles.current.set(f.id, t);
      }
      const lv = Math.max(0, Math.min(1, f.level ?? 0));
      t.level = lv;
      t.peak = Math.max(lv, t.peak * 0.82);
      if (f.done && !t.done) t.doneAt = now;
      t.done = !!f.done;
      if (f.pts && f.pts.length >= 4) t.pts = f.pts;
      t.nickname = f.nickname ?? t.nickname;
      if (f.color) t.color = f.color;
      t.seen = now;
    }
    for (const [id, t] of tiles.current) if (now - t.seen > 3500) tiles.current.delete(id);
    const list = [...tiles.current.values()];
    statsRef.current?.({ phones: list.length, done: list.filter((x) => x.done).length });
    setTick((x) => x + 1);
  }), [subscribe]);

  const list = [...tiles.current.values()].sort((a, b) => a.born - b.born).slice(0, max);
  if (!list.length) {
    return <div className="voice-wall empty"><div className="mesh-empty">Warte auf Beschwerden …<small>Mikrofon am Handy freigeben</small></div></div>;
  }
  const n = list.length;
  const cols = n <= 4 ? n : n <= 6 ? 3 : n <= 12 ? 4 : n <= 20 ? 5 : 6;
  const rows = Math.ceil(n / cols);
  const t = Date.now() / 1000;

  return (
    <div
      className={`voice-wall ${rows >= 4 ? 'dense' : rows >= 3 ? 'mid' : ''}`}
      style={{
        gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
        gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
        height: `min(100%, ${rows * 200 + 32}px)`,
      }}
    >
      {list.map((v, i) => {
        const fresh = v.done && Date.now() - v.doneAt < 1200;
        return (
          <div key={v.id} className={`vt ${v.done ? 'done' : ''} ${fresh ? 'fresh' : ''} ${v.level > 0.12 ? 'loud' : ''}`} style={{ ['--pc' as string]: v.color }}>
            <div className="vt-top">
              {v.pts.length ? <FaceGlyph pts={v.pts} /> : <MicGlyph />}
              <span className="vt-chip" aria-hidden />
            </div>
            <div className="vt-eq">
              {PROFILE.map((p, b) => {
                const wob = 0.55 + 0.45 * Math.abs(Math.sin(t * (5 + b * 0.7) + i * 1.3 + b));
                const h = v.done ? 0.18 + 0.1 * p : Math.max(0.05, Math.min(1, v.level * 1.6 * p * wob + 0.04));
                return <i key={b} style={{ height: `${Math.round(h * 100)}%` }} />;
              })}
              <span className="vt-peak" style={{ bottom: `${Math.round(Math.min(1, v.peak * 1.6) * 100)}%` }} />
            </div>
            <div className="vt-foot">{v.done ? <b>✓ notiert</b> : <span>{v.level > 0.12 ? 'beschwert sich …' : 'still'}</span>}</div>
          </div>
        );
      })}
    </div>
  );
}

function FaceGlyph({ pts }: { pts: number[] }) {
  let d = '';
  for (const [a, b] of MESH_EDGES) {
    const ax = pts[a * 2], ay = pts[a * 2 + 1], bx = pts[b * 2], by = pts[b * 2 + 1];
    if (ax == null || bx == null) continue;
    d += `M${ax} ${ay}L${bx} ${by}`;
  }
  return (
    <svg className="vt-face" viewBox="0 0 255 255" aria-hidden>
      <path d={d} />
    </svg>
  );
}

function MicGlyph() {
  return (
    <svg className="vt-face mic" viewBox="0 0 24 24" aria-hidden>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M6 11a6 6 0 0 0 12 0M12 17v4M8.5 21h7" />
    </svg>
  );
}
