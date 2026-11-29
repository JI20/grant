// v5 lobby "Wartebereich": every player who joins blobs up as a bubble in their random colour, then floats
// gently; leaving players fade out. Slots are fixed (scattered order) so existing bubbles never jump.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { RosterEntry } from '@grant/shared';
import * as sfx from './sfx';

interface Bubble extends RosterEntry { born: number; leaving: number | null }

// 16 slots on a 4x4 grid, filled in a scattered order so the cloud looks organic, not like a table
const SCATTER = [5, 10, 2, 13, 7, 8, 0, 15, 11, 4, 14, 1, 6, 9, 3, 12];
const LEAVE_MS = 650;

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

const MAX_BUBBLES = 24; // big audience: only the newest names float, the rest is a counter

export function LobbyBubbles({ roster: all, total = 0, sound }: { roster: RosterEntry[]; total?: number; sound: boolean }) {
  const roster = useMemo(() => all.slice(-MAX_BUBBLES), [all]);
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const first = useRef(true);
  const soundRef = useRef(sound);
  soundRef.current = sound;

  useEffect(() => {
    const now = Date.now();
    setBubbles((prev) => {
      const ids = new Set(roster.map((r) => r.id));
      const known = new Map(prev.map((b) => [b.id, b]));
      const next: Bubble[] = [];
      // keep existing order (stable slots); update names/colours; mark leavers
      for (const b of prev) {
        if (ids.has(b.id)) {
          const r = roster.find((x) => x.id === b.id)!;
          next.push({ ...b, nickname: r.nickname, color: r.color, leaving: null });
        } else if (b.leaving == null) next.push({ ...b, leaving: now });
        else if (now - b.leaving < LEAVE_MS) next.push(b);
      }
      let added = 0;
      for (const r of roster) {
        if (known.has(r.id)) continue;
        next.push({ ...r, born: first.current ? now - 10_000 : now + added * 90, leaving: null });
        added++;
      }
      if (added && !first.current && soundRef.current) {
        for (let i = 0; i < Math.min(added, 3); i++) setTimeout(() => sfx.joinBlip(0.9 + (hash(roster[0]?.id ?? 'x') % 5) * 0.06 + i * 0.05), i * 90);
      }
      first.current = false;
      return next;
    });
    const t = setTimeout(() => setBubbles((p) => p.filter((b) => b.leaving == null || Date.now() - b.leaving < LEAVE_MS)), LEAVE_MS + 50);
    return () => clearTimeout(t);
  }, [roster]);

  const n = bubbles.length;
  const cols = n <= 16 ? 4 : n <= 25 ? 5 : 6;
  const rows = Math.max(3, Math.ceil(n / cols));
  const dense = n > 16;

  return (
    <div className={`lobby-bubbles ${dense ? 'dense' : ''}`}>
      {n === 0 && <div className="lb-empty">Noch niemand da … <b>Scannen Sie den Code!</b></div>}
      {total > roster.length && <div className="lb-more">+{total - roster.length} weitere</div>}
      {bubbles.map((b, i) => {
        const slots = cols * rows;
        const slot = n <= 16 ? SCATTER.filter((x) => x < slots)[i % slots] ?? i : i;
        const col = slot % cols, row = Math.floor(slot / cols) % rows;
        const h = hash(b.id);
        const jx = ((h % 9) - 4) * 0.4;        // ±1.6 % jitter (stays inside its slot)
        const jy = (((h >> 4) % 7) - 3) * 0.7;  // ±2.1 % jitter
        return (
          <div
            key={b.id}
            className={`lb ${Date.now() - b.born > 2000 ? 'old' : ''} ${b.leaving != null ? 'leaving' : ''}`}
            style={{
              left: `${((col + 0.5) / cols) * 100 + jx}%`,
              top: `${((row + 0.5) / rows) * 100 + jy}%`,
              ['--c' as string]: b.color,
              ['--fd' as string]: `${3.2 + (h % 17) / 10}s`,
              ['--fdel' as string]: `${-((h >> 3) % 30) / 10}s`,
              animationDelay: b.born > Date.now() ? `${b.born - Date.now()}ms` : undefined,
            }}
          >
            <span className="lb-in">{b.nickname}</span>
          </div>
        );
      })}
    </div>
  );
}
