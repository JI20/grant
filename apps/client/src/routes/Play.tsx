// /play — the phone. Big type, one thing per screen. No audio is ever played or sent from here.
// Face + mic analysis runs on the phone; only numbers (scores, ~130 mesh points) and bribe drawings leave it.
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  HEARTBEAT_MS, MESH_HZ, METRICS_HZ, PHASE_FORM,
  type FormId, type Phase, type PlayerMetricsMsg,
} from '@grant/shared';
import { useSocket } from '../net/useSocket';
import { encodeMesh } from '../net/mesh';
import {
  calibrateNeutral, loadFaceLandmarker, startMedia, useFaceSensor, useMicSensor,
  type Baseline, type FaceMode, type MediaHandles,
} from '../sensors';
import Grant from '../avatar/Grant';
import { MiniBar, useAvatarState } from '../ui/components';
import {
  Certificate, FaceStamp, FormStamps, GRUMPY_TARGET, GrumpyForm, NoLaughForm, PHONE_TITLE, SmileForm,
} from '../forms/PhoneForms';
import { BribeBoard, type BribeSubmit } from '../forms/BribeBoard';
import { preloadBribeJudge } from '../ml/bribeJudge';
import { FaceMeshCam } from '../forms/FaceMeshCam';
import '../ui/theme.css';
import '../ui/play.css';

type WakeLockLike = { release(): Promise<void> };

async function requestWakeLock(): Promise<WakeLockLike | null> {
  try {
    const wl = (navigator as unknown as { wakeLock?: { request(t: 'screen'): Promise<WakeLockLike> } }).wakeLock;
    return wl ? await wl.request('screen') : null;
  } catch { return null; }
}

export default function Play() {
  const [joined, setJoined] = useState(false);
  const [media, setMedia] = useState<MediaHandles | null>(null);
  const [nickname, setNickname] = useState(() => localStorage.getItem('grant.nick') ?? '');
  const [baseline, setBaseline] = useState<Baseline | null>(null);
  const [calib, setCalib] = useState<'todo' | 'running' | 'done'>('todo');
  const [calibP, setCalibP] = useState(0);
  const [calibSlow, setCalibSlow] = useState(false);
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null);
  const [manual, setManual] = useState(0);
  const [flashAt, setFlashAt] = useState(0);
  const [grumpyPts, setGrumpyPts] = useState(0);

  const conn = useSocket({ role: 'player', enabled: joined, nickname: nickname.trim() || undefined, caps: media?.caps });
  const st = conn.state;
  const phase: Phase = st?.phase ?? 'LOBBY';
  const step = st?.step ?? null;
  const sub = st?.subStep ?? null;
  const active = step === 'ACTIVE';
  const form: FormId | null = PHASE_FORM[phase] ?? null;
  const hasCam = !!media?.videoStream;
  const hasMic = !!media?.audioStream;
  const th = conn.thresholds;

  const faceMode: FaceMode = phase === 'FORM1_SUFFERING' ? 'grumpy' : phase === 'FORM2_NO_LAUGH' ? 'laugh' : 'smile';
  const face = useFaceSensor({
    videoEl, stream: media?.videoStream ?? null, thresholds: th, baseline, enabled: hasCam, mode: faceMode,
  });
  const micScoring = active && phase === 'FORM2_NO_LAUGH' && sub === 'B';
  const mic = useMicSensor({
    stream: media?.audioStream ?? null, audioCtx: media?.audioCtx ?? null, thresholds: th,
    paused: !!st?.speaking, scoring: micScoring, detectLaughs: micScoring,
  });

  // ---------- join tap ----------
  const onJoin = () => {
    const p = startMedia({ camera: true, mic: true }); // must be called inside the gesture
    void requestWakeLock();
    localStorage.setItem('grant.nick', nickname.trim());
    setJoined(true);
    // On-device bribe AI (~23 MB from the HF CDN, cached): start after the face tracker, long before Formular 2.
    setTimeout(() => { void preloadBribeJudge(); }, 8000);
    void p.then((m) => {
      setMedia(m);
      if (m.videoStream) { void loadFaceLandmarker().catch(() => {}); setCalib('running'); } else setCalib('done');
    }).catch(() => {
      setMedia({ videoStream: null, audioStream: null, audioCtx: null, caps: { camera: false, mic: false, motion: false }, errors: ['media failed'] });
      setCalib('done');
    });
  };
  useEffect(() => {
    const onVis = () => { if (document.visibilityState === 'visible' && joined) void requestWakeLock(); };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [joined]);

  // ---------- calibration ----------
  const faceRef = useRef(face);
  faceRef.current = face;
  const calibStarted = useRef(false);
  useEffect(() => {
    if (calib !== 'running' || !face.ready || calibStarted.current) return;
    calibStarted.current = true;
    void calibrateNeutral(faceRef.current, 2000, setCalibP).then((b) => { setBaseline(b); setCalib('done'); })
      .catch(() => setCalib('done'));
  }, [calib, face.ready]);
  useEffect(() => {
    if (calib !== 'running') return;
    const t = setTimeout(() => setCalibSlow(true), 9000);
    return () => clearTimeout(t);
  }, [calib]);

  // ---------- round resets ----------
  const micRef = useRef(mic);
  micRef.current = mic;
  useEffect(() => {
    if (active) micRef.current.resetRound();
  }, [active, phase, sub]);
  useEffect(() => { setManual(0); }, [phase]);

  // ---------- form 1: grumpy points (one round, each phone counts once) ----------
  const ptsRef = useRef(0);
  const prevF1 = useRef(false);
  const inF1 = active && phase === 'FORM1_SUFFERING';
  useEffect(() => {
    if (inF1 && !prevF1.current) { ptsRef.current = 0; setGrumpyPts(0); }
    prevF1.current = inF1;
    if (!inF1) return;
    let last = performance.now();
    const iv = setInterval(() => {
      const now = performance.now();
      const dt = Math.min(0.5, (now - last) / 1000);
      last = now;
      const fr = faceRef.current.ref.current;
      const g = fr.hasFace ? fr.grumpy ?? 0 : 0;
      if (g > (th.grumpyOn ?? 0.35) && ptsRef.current < GRUMPY_TARGET * 1.5) {
        ptsRef.current += g * dt * 1.4;
        setGrumpyPts(ptsRef.current);
        if (ptsRef.current >= GRUMPY_TARGET && ptsRef.current - g * dt * 1.4 < GRUMPY_TARGET) navigator.vibrate?.([60, 40, 60]);
      }
    }, 100);
    return () => clearInterval(iv);
  }, [inF1, th.grumpyOn]);

  // ---------- metrics / heartbeat ----------
  const latest = useRef({ face, mic, manual, form, sub, phase, active });
  latest.current = { face, mic, manual, form, sub, phase, active };
  const lastLaugh = useRef({ face: 0, mic: 0 });
  useEffect(() => {
    if (!conn.connected || !conn.playerId) return;
    const pid = conn.playerId;
    const iv = setInterval(() => {
      const L = latest.current;
      if (!L.active) {
        conn.send({ type: 'heartbeat', playerId: pid, t: conn.serverNow() });
        return;
      }
      const fr = L.face.ref.current;
      const mr = L.mic.ref.current;
      const laugh = L.face.laughCount > lastLaugh.current.face || mr.laughCount > lastLaugh.current.mic;
      lastLaugh.current = { face: L.face.laughCount, mic: mr.laughCount };
      const m: PlayerMetricsMsg = {
        type: 'player.metrics', playerId: pid, t: conn.serverNow(), form: L.form, subStep: L.sub,
        laugh,
      };
      if (hasCam && fr.hasFace) { m.smile = fr.smile; m.eyes = fr.eyes; m.state = fr.state; m.grumpy = fr.grumpy ?? 0; }
      if (hasMic) m.level = mr.above;
      if (L.phase === 'FORM1_SUFFERING') {
        if (hasCam) m.sufferingPoints = ptsRef.current;
        else m.manual = L.manual;
      }
      if (L.phase === 'FORM3_SMILE' && !hasCam) m.manual = L.manual;
      conn.send(m);
    }, active ? 1000 / METRICS_HZ : HEARTBEAT_MS);
    return () => clearInterval(iv);
  }, [conn.connected, conn.playerId, active, hasCam, hasMic]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- face-mesh stream (numbers only) for the big screen's mesh wall ----------
  useEffect(() => {
    if (!conn.connected || !conn.playerId || !hasCam || calib !== 'done') return;
    const pid = conn.playerId;
    const iv = setInterval(() => {
      const f = faceRef.current;
      const lms = f.landmarksRef.current;
      const fr = f.ref.current;
      if (!lms || !fr.hasFace || Date.now() - fr.t > 1500) return;
      const pts = encodeMesh(lms);
      if (!pts.length) return;
      conn.send({ type: 'player.mesh', playerId: pid, t: conn.serverNow(), pts, state: fr.state, grumpy: fr.grumpy ?? 0 });
    }, 1000 / MESH_HZ);
    return () => clearInterval(iv);
  }, [conn.connected, conn.playerId, hasCam, calib]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- bribe drawings ----------
  const sendDrawing = useCallback((d: BribeSubmit) => {
    if (!conn.playerId) return;
    conn.send({ type: 'player.drawing', playerId: conn.playerId, t: conn.serverNow(), ...d });
  }, [conn.playerId, conn.send, conn.serverNow]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- own violation flash ----------
  const prevLaugh = useRef({ face: 0, mic: 0 });
  useEffect(() => {
    const f = face.laughCount, m = mic.reading.laughCount;
    if (phase === 'FORM2_NO_LAUGH' && active && (f > prevLaugh.current.face || m > prevLaugh.current.mic)) {
      setFlashAt(Date.now());
      navigator.vibrate?.(250);
    }
    prevLaugh.current = { face: f, mic: m };
  }, [face.laughCount, mic.reading.laughCount]); // eslint-disable-line react-hooks/exhaustive-deps
  const [, tick] = useState(0);
  useEffect(() => {
    if (!flashAt) return;
    const t = setTimeout(() => tick((x) => x + 1), 1000);
    return () => clearTimeout(t);
  }, [flashAt]);
  const flashing = Date.now() - flashAt < 950;

  // ---------- avatar ----------
  const av = useAvatarState(st, conn.say);
  const [mouth, setMouth] = useState(0);
  useEffect(() => {
    if (!st?.speaking) { setMouth(0); return; }
    let ph = 0;
    const iv = setInterval(() => { ph += 1.1; setMouth(Math.abs(Math.sin(ph)) * (0.4 + Math.random() * 0.6)); }, 110);
    return () => clearInterval(iv);
  }, [st?.speaking]);

  // ---------- camera dock mode ----------
  let cam: 'hidden' | 'big' = 'hidden';
  if (joined && calib === 'running') cam = 'big';
  else if (active && (phase === 'FORM1_SUFFERING' || phase === 'FORM3_SMILE' || (phase === 'FORM2_NO_LAUGH' && sub !== 'B'))) cam = 'big';
  if (!hasCam) cam = 'hidden';
  const meshMode: FaceMode = calib === 'running' ? 'smile' : faceMode;

  // ---------- screens ----------
  let body: React.ReactNode;
  if (!joined) {
    body = (
      <div className="ph-join">
        <div className="pj-avatar"><Grant size={250} emotion="annoyed" shutter="up" /></div>
        <div className="pj-train"><span className="pj-s">S</span><span className="pj-line">S8</span> Flughafen · <b>Verspätung</b></div>
        <p className="pj-copy">Ihre S-Bahn hat Verspätung. Ab sofort ist das <b>Amt für Gute Laune</b> zuständig. Besiegen Sie den Oberamtsrat – gemeinsam.</p>
        <input className="pj-nick" placeholder="Ihr Name (optional)" maxLength={20} value={nickname} onChange={(e) => setNickname(e.target.value)} />
        <button className="big-btn" onClick={onJoin}>Nummer ziehen</button>
        <p className="pj-privacy">Kamera & Mikrofon bleiben auf Ihrem Handy. Die Gesichtserkennung läuft direkt auf dem Gerät – gesendet werden nur Zahlen, nie Bild oder Ton.</p>
      </div>
    );
  } else if (calib === 'running') {
    body = (
      <div className="ph-calib camform">
        <div className="ph-kicker">Kalibrierung</div>
        <div className="cam-spacer big" />
        <div className="ph-giant cam-giant">NEUTRAL SCHAUEN.</div>
        <div className="ph-sub tight">
          {face.ready ? '2 Sekunden stillhalten. Amtliches Gesicht, bitte.' : face.error ? `Kamera: ${face.error}` : 'Gesichtserkennung wird geladen…'}
        </div>
        <div className="calib-bar"><div style={{ width: `${calibP * 100}%` }} /></div>
        {calibSlow && <button className="ghost-btn" onClick={() => setCalib('done')}>Kalibrierung überspringen</button>}
      </div>
    );
  } else if (phase === 'ARRIVAL') {
    body = <Certificate nickname={nickname.trim()} st={st} />;
  } else if (active && phase === 'FORM1_SUFFERING') {
    body = (
      <GrumpyForm
        hasCamera={hasCam} hasFace={face.reading.hasFace} grumpy={face.reading.grumpy ?? 0} grumpyOn={th.grumpyOn ?? 0.35}
        state={face.reading.state} points={grumpyPts} room={st!.room} timeLeft={st!.timeLeftMs}
        manual={manual} onManual={setManual}
      />
    );
  } else if (active && phase === 'FORM_BRIBE') {
    body = (
      <BribeBoard active={active} timeLeft={st!.timeLeftMs} bribes={st!.room.bribes ?? 0} send={sendDrawing} subscribe={conn.subscribe} />
    );
  } else if (active && phase === 'FORM2_NO_LAUGH') {
    body = <NoLaughForm sub={sub} hasCamera={hasCam} hasFace={face.reading.hasFace} faceState={face.reading.state} level={mic.reading.above} room={st!.room} timeLeft={st!.timeLeftMs} />;
  } else if (active && phase === 'FORM3_SMILE') {
    body = <SmileForm hasCamera={hasCam} faceState={face.reading.state} hasFace={face.reading.hasFace} room={st!.room} timeLeft={st!.timeLeftMs} manual={manual} onSworn={() => setManual(1)} />;
  } else {
    const t = PHONE_TITLE[phase];
    body = (
      <div className={`ph-between ph-${phase}`}>
        <div className="pb-head">
          <div className="ph-kicker">{t.kicker}</div>
          <div className="pb-t">{t.title}</div>
        </div>
        <div className="pb-avatar"><Grant size={280} emotion={av.emotion} mouthOpen={mouth} shutter={av.shutter} slam={av.slam} selfStamp={av.selfStamp} /></div>
        <div className="pb-sub">
          {phase === 'LOBBY'
            ? <>Antragsteller:in {nickname.trim() ? <b>{nickname.trim()}</b> : null} registriert. Bitte auf die große Anzeige schauen.<br /><span className="dim">{st ? `${st.room.players} Antragsteller:innen warten` : conn.connected ? '' : 'Verbindung zum Amt…'}</span></>
            : conn.say ? <>„{conn.say.text}“</> : <span className="dim">…</span>}
        </div>
        <div className="pb-foot">
          {hasCam && calib === 'done' && (
            <div className="pb-tech"><i />{face.reading.hasFace ? 'Gesicht erkannt · 478 Landmarks live' : 'Kamera aktiv · kein Gesicht'}</div>
          )}
          <MiniBar value={st?.grumpiness ?? 100} />
          <FormStamps st={st} />
        </div>
      </div>
    );
  }

  return (
    <div className={`phone ${flashing ? 'flash' : ''}`}>
      {body}
      {joined && (
        <div className={`cam-dock ${cam}`}>
          <video ref={setVideoEl} playsInline muted autoPlay />
          {cam === 'big' && <FaceMeshCam face={face} mode={meshMode} visible={cam === 'big'} showBars={calib !== 'running'} />}
          {cam === 'big' && calib === 'done' && phase !== 'FORM1_SUFFERING' && <FaceStamp state={face.reading.state} />}
          {cam === 'big' && phase === 'FORM1_SUFFERING' && grumpyPts >= GRUMPY_TARGET && <span className="stamp green face-stamp slam">GENEHMIGT</span>}
        </div>
      )}
      {flashing && <div className="violation"><span>VERSTOSS</span><small>§12 · Lachen verboten</small></div>}
      {joined && !conn.connected && <div className="ph-conn">Verbindung wird wiederhergestellt…</div>}
    </div>
  );
}
