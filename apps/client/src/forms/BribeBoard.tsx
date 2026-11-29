// FORM_BRIBE: draw a bribe for G.R.A.N.T. A small CLIP model (MobileCLIP-S0) runs ON THIS PHONE and guesses
// live what it is; only the final drawing (a small PNG for the big-screen gallery) + the verdict are sent.
import { useCallback, useEffect, useRef, useState } from 'react';
import { BRIBE_LABELS, DRAWING_SIZE, type ServerMsg } from '@grant/shared';
import { judgeDrawing, preloadBribeJudge, useBribeJudge, UNKNOWN, type BribeVerdict } from '../ml/bribeJudge';
import { Timer } from './PhoneForms';

/** What the phone sends on submit (Play.tsx adds type/playerId/t). */
export interface BribeSubmit {
  drawingId: string; png: string; final: true;
  label: string; confidence: number; top: { label: string; p: number }[]; judgedBy: 'device' | 'none';
}

interface Verdict extends BribeVerdict { value: number; accepted: boolean; comment: string }

type Pt = { x: number; y: number }; // 0..1 board coords
type Stroke = { color: string; w: number; pts: Pt[] };

const COLORS = [
  { c: '#111111', n: 'Schwarz' },
  { c: '#d62839', n: 'Rot' },
  { c: '#1f5fbf', n: 'Blau' },
  { c: '#e6a100', n: 'Bier-Gelb' },
];
const LINE_W = 0.022; // fraction of board size
const LIVE_IDLE_MS = 650;   // run a live guess this long after the last stroke
const FINAL_WAIT_MS = 2500; // max wait for the model on submit

const labelDe = (id: string) => BRIBE_LABELS.find((l) => l.id === id)?.de ?? (id === 'unknown' ? 'Unbekanntes Objekt' : id);

const valueOf = (id: string) => BRIBE_LABELS.find((l) => l.id === id)?.value ?? 1;

function localComment(label: string, accepted: boolean): string {
  const l = BRIBE_LABELS.find((b) => b.id === label);
  if (!accepted) return 'Zu spät. Der Schalter ist geschlossen.';
  if (!l) return 'Formlos, aber angenommen.';
  if (l.value >= 5) return `${l.de}! Das wird wohlwollend geprüft.`;
  if (l.value >= 3) return `${l.de}. Angenommen.`;
  return `${l.de}? Na gut.`;
}

function newId() {
  return `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

function paint(ctx: CanvasRenderingContext2D, strokes: Stroke[], size: number, minW = 0) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of strokes) {
    ctx.strokeStyle = s.color;
    ctx.lineWidth = Math.max(minW, s.w * size);
    const p = s.pts;
    if (p.length === 1) {
      ctx.beginPath();
      ctx.arc(p[0].x * size, p[0].y * size, ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.fillStyle = s.color;
      ctx.fill();
      continue;
    }
    ctx.beginPath();
    ctx.moveTo(p[0].x * size, p[0].y * size);
    for (let i = 1; i < p.length - 1; i++) {
      const mx = ((p[i].x + p[i + 1].x) / 2) * size, my = ((p[i].y + p[i + 1].y) / 2) * size;
      ctx.quadraticCurveTo(p[i].x * size, p[i].y * size, mx, my);
    }
    const last = p[p.length - 1];
    ctx.lineTo(last.x * size, last.y * size);
    ctx.stroke();
  }
}

/** Exports the strokes as a DRAWING_SIZE² PNG data URL on a white background. */
function exportPng(strokes: Stroke[]): string {
  const c = document.createElement('canvas');
  c.width = DRAWING_SIZE; c.height = DRAWING_SIZE;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, DRAWING_SIZE, DRAWING_SIZE);
  paint(ctx, strokes, DRAWING_SIZE, 3);
  return c.toDataURL('image/png');
}

/** Fast demo show: each phone hands in exactly one drawing (server enforces the same). */
const MAX_BRIBES_PER_PHONE = 1;

export function BribeBoard({ active, timeLeft, bribes, send, subscribe }: {
  active: boolean;
  timeLeft: number | null;
  bribes: number;
  send: (d: BribeSubmit) => void;
  subscribe: (l: (m: ServerMsg) => void) => () => void;
}) {
  const ai = useBribeJudge();
  useEffect(() => { void preloadBribeJudge(); }, []);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strokesRef = useRef<Stroke[]>([]);
  const drawingRef = useRef<Stroke | null>(null);
  const [nStrokes, setNStrokes] = useState(0);
  const [color, setColor] = useState(COLORS[0].c);
  const [drawingId, setDrawingId] = useState(newId);
  const idRef = useRef(drawingId);
  idRef.current = drawingId;
  const dirtyRef = useRef(false);
  const lastStrokeAt = useRef(0);
  const [guess, setGuess] = useState<BribeVerdict | null>(null);
  const [phase, setPhase] = useState<'draw' | 'sent' | 'verdict'>('draw');
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [submitted, setSubmitted] = useState(0);
  const sendRef = useRef(send);
  sendRef.current = send;

  // --- canvas sizing + redraw
  const redraw = useCallback(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const size = cv.clientWidth * dpr;
    if (cv.width !== Math.round(size)) { cv.width = Math.round(size); cv.height = Math.round(size); }
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = '#fffdf6';
    ctx.fillRect(0, 0, cv.width, cv.height);
    const all = drawingRef.current ? [...strokesRef.current, drawingRef.current] : strokesRef.current;
    paint(ctx, all, cv.width);
  }, []);

  useEffect(() => {
    redraw();
    const ro = new ResizeObserver(redraw);
    if (canvasRef.current) ro.observe(canvasRef.current);
    return () => ro.disconnect();
  }, [redraw]);

  // --- pointer drawing
  const toPt = (e: React.PointerEvent): Pt => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) };
  };
  const onDown = (e: React.PointerEvent) => {
    if (phase !== 'draw' || !active) return;
    e.preventDefault();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    drawingRef.current = { color, w: LINE_W, pts: [toPt(e)] };
    redraw();
  };
  const onMove = (e: React.PointerEvent) => {
    const s = drawingRef.current;
    if (!s) return;
    e.preventDefault();
    const p = toPt(e);
    const last = s.pts[s.pts.length - 1];
    if (Math.hypot(p.x - last.x, p.y - last.y) < 0.004) return;
    s.pts.push(p);
    redraw();
  };
  const onUp = () => {
    const s = drawingRef.current;
    if (!s) return;
    strokesRef.current = [...strokesRef.current, s];
    drawingRef.current = null;
    dirtyRef.current = true;
    lastStrokeAt.current = performance.now();
    setNStrokes(strokesRef.current.length);
    redraw();
  };

  const undo = () => {
    strokesRef.current = strokesRef.current.slice(0, -1);
    dirtyRef.current = true;
    setNStrokes(strokesRef.current.length);
    if (!strokesRef.current.length) setGuess(null);
    redraw();
  };
  const clear = () => {
    strokesRef.current = [];
    drawingRef.current = null;
    dirtyRef.current = false;
    setNStrokes(0);
    setGuess(null);
    redraw();
  };

  // --- live guesses, computed ON THE PHONE shortly after each stroke (nothing is sent)
  useEffect(() => {
    if (phase !== 'draw' || ai.state !== 'ready') return;
    let running = false;
    const iv = setInterval(() => {
      if (running || !dirtyRef.current || drawingRef.current || !strokesRef.current.length) return;
      if (performance.now() - lastStrokeAt.current < LIVE_IDLE_MS) return;
      dirtyRef.current = false;
      running = true;
      const strokes = strokesRef.current;
      void judgeDrawing((ctx, size) => paint(ctx, strokes, size, 3)).then((v) => {
        running = false;
        if (v && strokesRef.current.length) setGuess(v);
      });
    }, 200);
    return () => clearInterval(iv);
  }, [phase, ai.state]);

  // --- the server confirms value/acceptance (optional; the local verdict is shown immediately)
  useEffect(() => subscribe((m) => {
    if (m.type !== 'drawing.result' || !m.final || m.drawingId !== idRef.current) return;
    setVerdict((v) => (v ? { ...v, value: m.value, accepted: !!m.accepted, comment: m.comment ?? v.comment } : v));
  }), [subscribe]);

  const submit = async () => {
    if (!strokesRef.current.length || phase !== 'draw') return;
    const strokes = strokesRef.current;
    const id = drawingId;
    setPhase('sent');
    const judged = ai.state === 'ready' || ai.state === 'loading'
      ? await Promise.race([
          judgeDrawing((ctx, size) => paint(ctx, strokes, size, 3)),
          new Promise<null>((r) => setTimeout(() => r(null), FINAL_WAIT_MS)),
        ])
      : null;
    const v: BribeVerdict = judged ?? { label: UNKNOWN, confidence: 0, top: [] };
    sendRef.current({
      drawingId: id, png: exportPng(strokes), final: true,
      label: v.label, confidence: v.confidence, top: v.top, judgedBy: judged ? 'device' : 'none',
    });
    const accepted = active;
    setSubmitted((n) => n + 1);
    setVerdict({ ...v, value: accepted ? valueOf(v.label) : 0, accepted, comment: localComment(v.label, accepted) });
    setPhase('verdict');
    navigator.vibrate?.(80);
  };
  const another = () => {
    clear();
    setVerdict(null);
    setDrawingId(newId());
    setPhase('draw');
  };

  const top = guess?.top?.slice(0, 3) ?? [];

  return (
    <div className="ph-form bribe">
      <div className="ph-kicker">Formular 2 · Bestechung</div>
      <div className="bribe-head">
        <div className="ph-giant bribe-title">BESTECHEN SIE MICH.</div>
        <div className="bribe-ideas">Ideen: Maß Bier · Brezn · Weißwurst · Kaffee · Dackel · Faxgerät</div>
      </div>

      {phase === 'verdict' ? (
        <div className="bribe-verdict">
          {verdict ? (
            <>
              <div className="bv-k">Bescheid · Bestechung Nr. {submitted}</div>
              <div className="bv-label">{labelDe(verdict.label)}</div>
              <div className="bv-conf">{verdict.top.length ? `On-Device-KI · ${Math.round(verdict.confidence * 100)} %` : 'Ohne KI-Prüfung eingereicht'}</div>
              <div className="bv-value">
                {Array.from({ length: 5 }, (_, i) => <span key={i} className={i < Math.round(verdict.value) ? 'on' : ''}>★</span>)}
              </div>
              <div className="bv-pts">{verdict.accepted ? `${verdict.value} Beamten-Punkte` : 'Nicht verwertbar'}</div>
              {verdict.comment && <div className="bv-comment">„{verdict.comment}“</div>}
              <span className={`stamp ${verdict.accepted ? 'green' : 'red'} bv-stamp`}>{verdict.accepted ? 'ANGENOMMEN' : 'ABGELEHNT'}</span>
            </>
          ) : (
            <>
              <div className="bv-k">Bestechung Nr. {submitted}</div>
              <div className="bv-label">Eingereicht.</div>
              <div className="bv-comment">Die Bearbeitung kann dauern.</div>
            </>
          )}
          {/* fast show: one drawing per phone */}
          {active && submitted < MAX_BRIBES_PER_PHONE
            ? <button className="big-btn" onClick={another}>Noch eine Bestechung</button>
            : <div className="bv-comment">Danke. Ihre Bestechung liegt vor. Wir schauen gemeinsam auf den großen Bildschirm.</div>}
        </div>
      ) : (
        <>
          <div className="board-wrap">
            <canvas
              ref={canvasRef}
              className="board"
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={onUp}
              onPointerLeave={onUp}
            />
            {!nStrokes && <div className="board-hint">Hier zeichnen ✍️</div>}
            {phase === 'sent' && <div className="board-sending">Wird geprüft…</div>}
          </div>
          <div className="board-tools">
            {COLORS.map((c) => (
              <button key={c.c} aria-label={c.n} className={`swatch ${color === c.c ? 'on' : ''}`} style={{ background: c.c }} onClick={() => setColor(c.c)} />
            ))}
            <button className="tool-btn" onClick={undo} disabled={!nStrokes}>↶</button>
            <button className="tool-btn" onClick={clear} disabled={!nStrokes}>✕</button>
          </div>
          <div className="ai-guess">
            <div className="ag-k"><i />{ai.state === 'ready'
              ? `on-device · ${ai.model} · ${ai.device === 'webgpu' ? 'WebGPU' : 'WASM'}`
              : ai.state === 'loading' ? `KI lädt aufs Handy … ${Math.round(ai.progress * 100)} %`
              : ai.state === 'error' ? 'KI nicht verfügbar – Einreichen geht trotzdem' : 'KI startet …'}</div>
            {top.length && guess ? (
              <>
                <div className="ag-main">Ich sehe: <b>{labelDe(guess.label)}</b> · {Math.round(guess.confidence * 100)} %</div>
                <div className="ag-bars">
                  {top.map((t) => (
                    <div key={t.label} className="ag-bar"><span>{labelDe(t.label)}</span><div><i style={{ width: `${Math.round(t.p * 100)}%` }} /></div><em>{Math.round(t.p * 100)}%</em></div>
                  ))}
                </div>
              </>
            ) : (
              <div className="ag-main dim">{!nStrokes ? 'Wartet auf Ihre Zeichnung.' : ai.state === 'ready' ? 'Analysiere…' : ai.state === 'loading' ? 'Modell wird geladen…' : 'Zeichnen Sie ruhig weiter.'}</div>
            )}
          </div>
          <button className="big-btn bribe-submit" onClick={() => { void submit(); }} disabled={!nStrokes || phase !== 'draw' || !active}>Bestechung einreichen</button>
        </>
      )}
      <div className="bribe-room">{bribes} Bestechungen im Raum eingegangen</div>
      <Timer ms={timeLeft} />
    </div>
  );
}
