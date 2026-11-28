// /sensortest — dev tool to tune face + mic thresholds on real phones. Nothing leaves the device.
import { useCallback, useState, type CSSProperties } from 'react';
import { DEFAULT_THRESHOLDS, type Thresholds } from '@grant/shared';
import {
  calibrateNeutral, startMedia, useFaceSensor, useMicSensor,
  type Baseline, type FaceMode, type MediaHandles,
} from '../sensors';

const STATE_COLORS: Record<string, string> = {
  ECHT: '#16a34a', FAKE: '#dc2626', laughing: '#f59e0b', neutral: '#64748b',
};

const SLIDERS: { key: keyof Thresholds; min: number; max: number; step: number }[] = [
  { key: 'smileOn', min: 0, max: 1, step: 0.01 },
  { key: 'smileLaugh', min: 0, max: 1, step: 0.01 },
  { key: 'eyesDelta', min: -0.1, max: 0.5, step: 0.005 },
  { key: 'micMargin', min: 0, max: 0.4, step: 0.005 },
  { key: 'laughBurst', min: 0, max: 0.5, step: 0.005 },
  { key: 'grumpyOn', min: 0, max: 1, step: 0.01 },
];

export default function SensorTest() {
  const [media, setMedia] = useState<MediaHandles | null>(null);
  const [starting, setStarting] = useState(false);
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null);
  const [th, setTh] = useState<Thresholds>(DEFAULT_THRESHOLDS);
  const [baseline, setBaseline] = useState<Baseline | null>(null);
  const [calib, setCalib] = useState<number | null>(null);
  const [scoring, setScoring] = useState(false);
  const [paused, setPaused] = useState(false);
  const [detectLaughs, setDetectLaughs] = useState(true);
  const [mode, setMode] = useState<FaceMode>('smile');

  const face = useFaceSensor({
    videoEl, stream: media?.videoStream ?? null, thresholds: th, baseline, enabled: !!media?.videoStream, mode,
  });
  const mic = useMicSensor({
    stream: media?.audioStream ?? null, audioCtx: media?.audioCtx ?? null, thresholds: th,
    paused, scoring, detectLaughs,
  });

  const onStart = () => {
    setStarting(true);
    // Called synchronously inside the tap -> AudioContext is created within the gesture.
    startMedia().then((h) => { setMedia(h); setStarting(false); });
  };

  const onCalibrate = useCallback(async () => {
    setCalib(0);
    const b = await calibrateNeutral(face, 2000, (p) => setCalib(p));
    setBaseline(b);
    setCalib(null);
  }, [face]);

  const r = face.reading;
  const m = mic.reading;
  const badge = !media?.videoStream ? null : r.hasFace ? r.state.toUpperCase() : 'NO FACE';

  return (
    <div style={S.page}>
      <h1 style={S.h1}>Sensor test</h1>
      <p style={S.small}>Only numbers are computed. No video or audio leaves this phone.</p>

      {!media && (
        <button style={S.bigBtn} onClick={onStart} disabled={starting}>
          {starting ? 'Requesting camera + mic…' : 'Start camera + mic'}
        </button>
      )}
      {media && media.errors.length > 0 && (
        <div style={S.err}>{media.errors.map((e) => <div key={e}>{e}</div>)}</div>
      )}
      {media && (
        <div style={S.small}>
          caps: camera {String(media.caps.camera)} · mic {String(media.caps.mic)} · audioCtx {media.audioCtx?.state ?? 'none'}
        </div>
      )}

      {media?.videoStream && (
        <div style={S.videoWrap}>
          <video ref={setVideoEl} style={S.video} muted playsInline autoPlay />
          {badge && (
            <div style={{ ...S.badge, background: STATE_COLORS[r.hasFace ? r.state : 'neutral'] }}>{badge}</div>
          )}
          {r.laughing && <div style={S.laughTag}>laugh condition</div>}
        </div>
      )}

      {media?.videoStream && (
        <section style={S.card}>
          <div style={S.row}>
            <b>Face</b>
            <span style={S.small}>{face.ready ? 'running' : face.error ?? 'loading model…'}</span>
          </div>
          <Num label="smile" v={r.smile} />
          <Bar v={r.smile} marks={[th.smileOn, th.smileLaugh]} color="#2563eb" />
          <Num label="eyesRaw" v={r.eyesRaw} />
          <Num label="eyes (− baseline)" v={r.eyes} />
          <Bar v={Math.max(0, r.eyes) * 2} marks={[th.eyesDelta * 2]} color="#16a34a" />
          <Num label="grumpy (v2)" v={r.grumpy ?? 0} />
          <Bar v={r.grumpy ?? 0} marks={[th.grumpyOn ?? 0.35]} color="#ff8a1f" />
          <div style={S.row}><span>fps</span><b>{r.fps.toFixed(1)}</b></div>
          <div style={S.row}><span>laugh onsets</span><b>{face.laughCount}</b></div>
          <div style={S.row}>
            <span>baseline</span>
            <b>{baseline ? `eyes ${baseline.eyesRaw.toFixed(3)} · smile ${baseline.smile.toFixed(3)}` : 'auto'}</b>
          </div>
          <div style={S.row}>
            <button style={S.btn} onClick={onCalibrate} disabled={calib != null}>
              {calib != null ? `Look neutral… ${Math.round(calib * 100)}%` : 'Calibrate (2 s neutral)'}
            </button>
            <select style={S.btn} value={mode} onChange={(e) => setMode(e.target.value as FaceMode)}>
              <option value="smile">mode: smile (ECHT/FAKE)</option>
              <option value="laugh">mode: laugh</option>
              <option value="grumpy">mode: grumpy (form 1)</option>
            </select>
          </div>
        </section>
      )}

      {media?.audioStream && (
        <section style={S.card}>
          <div style={S.row}>
            <b>Mic</b>
            <span style={S.small}>{mic.ready ? 'running' : mic.error ?? 'starting…'}</span>
          </div>
          <Num label="level" v={m.level} />
          <Bar v={m.level} marks={[m.floor, m.floor + th.micMargin, m.floor + th.laughBurst]} color="#7c3aed" />
          <Num label="floor" v={m.floor} />
          <Num label="above floor" v={m.above} />
          <Num label="sufferingPoints" v={m.sufferingPoints} digits={2} />
          <Bar v={m.sufferingPoints / 3} marks={[]} color="#ea580c" />
          <div style={S.row}><span>laugh bursts</span><b>{m.laughCount}</b></div>
          <div style={S.row}>
            <label><input type="checkbox" checked={scoring} onChange={(e) => setScoring(e.target.checked)} /> scoring</label>
            <label><input type="checkbox" checked={paused} onChange={(e) => setPaused(e.target.checked)} /> paused</label>
            <label><input type="checkbox" checked={detectLaughs} onChange={(e) => setDetectLaughs(e.target.checked)} /> laughs</label>
          </div>
          <button style={S.btn} onClick={mic.resetRound}>Reset round</button>
        </section>
      )}

      {media && (
        <section style={S.card}>
          <b>Thresholds (local only)</b>
          {SLIDERS.map((s) => (
            <div key={s.key}>
              <div style={S.row}><span>{s.key}</span><b>{th[s.key].toFixed(3)}</b></div>
              <input
                style={{ width: '100%' }} type="range" min={s.min} max={s.max} step={s.step} value={th[s.key]}
                onChange={(e) => setTh({ ...th, [s.key]: Number(e.target.value) })}
              />
            </div>
          ))}
          <button style={S.btn} onClick={() => setTh(DEFAULT_THRESHOLDS)}>Reset to defaults</button>
          <pre style={S.pre}>{JSON.stringify(th)}</pre>
        </section>
      )}
    </div>
  );
}

function Num({ label, v, digits = 3 }: { label: string; v: number; digits?: number }) {
  return <div style={S.row}><span>{label}</span><b style={{ fontVariantNumeric: 'tabular-nums' }}>{v.toFixed(digits)}</b></div>;
}

function Bar({ v, marks, color }: { v: number; marks: number[]; color: string }) {
  const pct = Math.max(0, Math.min(1, v)) * 100;
  return (
    <div style={S.bar}>
      <div style={{ ...S.barFill, width: `${pct}%`, background: color }} />
      {marks.map((mk, i) => (
        <div key={i} style={{ ...S.mark, left: `${Math.max(0, Math.min(1, mk)) * 100}%` }} />
      ))}
    </div>
  );
}

const S: Record<string, CSSProperties> = {
  page: { fontFamily: 'system-ui, -apple-system, sans-serif', padding: 16, maxWidth: 520, margin: '0 auto', color: '#0f172a', background: '#f8fafc', minHeight: '100vh', boxSizing: 'border-box' },
  h1: { fontSize: 24, margin: '4px 0' },
  small: { fontSize: 12, color: '#64748b' },
  bigBtn: { width: '100%', padding: '18px 12px', fontSize: 20, fontWeight: 700, borderRadius: 14, border: 'none', background: '#0b1d3a', color: 'white', margin: '12px 0' },
  btn: { padding: '10px 12px', fontSize: 14, borderRadius: 10, border: '1px solid #cbd5e1', background: 'white' },
  err: { background: '#fee2e2', color: '#991b1b', padding: 8, borderRadius: 8, fontSize: 12, margin: '8px 0' },
  videoWrap: { position: 'relative', borderRadius: 16, overflow: 'hidden', background: '#000', margin: '12px 0', aspectRatio: '3 / 4' },
  video: { width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)', display: 'block' },
  badge: { position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%) rotate(-12deg)', color: 'white', fontSize: 44, fontWeight: 900, padding: '6px 18px', border: '5px solid white', borderRadius: 12, letterSpacing: 2, opacity: 0.9 },
  laughTag: { position: 'absolute', bottom: 8, left: 8, background: '#f59e0b', color: 'white', fontSize: 12, padding: '2px 8px', borderRadius: 6 },
  card: { background: 'white', borderRadius: 14, padding: 12, margin: '12px 0', boxShadow: '0 1px 3px rgba(0,0,0,0.08)', display: 'flex', flexDirection: 'column', gap: 6 },
  row: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 14 },
  bar: { position: 'relative', height: 12, background: '#e2e8f0', borderRadius: 6, overflow: 'hidden' },
  barFill: { position: 'absolute', left: 0, top: 0, bottom: 0, transition: 'width 80ms linear' },
  mark: { position: 'absolute', top: 0, bottom: 0, width: 2, background: '#0f172a' },
  pre: { fontSize: 10, whiteSpace: 'pre-wrap', wordBreak: 'break-all', background: '#f1f5f9', padding: 6, borderRadius: 6 },
};
