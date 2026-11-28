// /play — the phone. Big type, one thing per screen. No audio is ever played or sent from here.
import { useEffect, useRef, useState } from 'react';
import { HEARTBEAT_MS, METRICS_HZ, type FormId, type Phase, type PlayerMetricsMsg } from '@grant/shared';
import { useSocket } from '../net/useSocket';
import {
  calibrateNeutral, loadFaceLandmarker, startMedia, useFaceSensor, useMicSensor,
  type Baseline, type MediaHandles,
} from '../sensors';
import Grant from '../avatar/Grant';
import { MiniBar, PHASE_TITLE, useAvatarState } from '../ui/components';
import { FORM_OF_PHASE } from '../ui/api';
import { Certificate, FaceStamp, NoLaughForm, SighForm, SmileForm } from '../forms/PhoneForms';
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

  const conn = useSocket({ role: 'player', enabled: joined, nickname: nickname.trim() || undefined, caps: media?.caps });
  const st = conn.state;
  const phase: Phase = st?.phase ?? 'LOBBY';
  const step = st?.step ?? null;
  const sub = st?.subStep ?? null;
  const active = step === 'ACTIVE';
  const form: FormId | null = (FORM_OF_PHASE as Record<string, FormId>)[phase] ?? null;
  const hasCam = !!media?.videoStream;
  const hasMic = !!media?.audioStream;

  const face = useFaceSensor({
    videoEl, stream: media?.videoStream ?? null, thresholds: conn.thresholds, baseline,
    enabled: hasCam, mode: phase === 'FORM2_NO_LAUGH' ? 'laugh' : 'smile',
  });
  const micScoring = active && (phase === 'FORM1_SUFFERING' || (phase === 'FORM2_NO_LAUGH' && sub === 'B'));
  const mic = useMicSensor({
    stream: media?.audioStream ?? null, audioCtx: media?.audioCtx ?? null, thresholds: conn.thresholds,
    paused: !!st?.speaking, scoring: micScoring, detectLaughs: phase === 'FORM2_NO_LAUGH' && sub === 'B',
  });

  // ---------- join tap ----------
  const onJoin = () => {
    const p = startMedia({ camera: true, mic: true }); // must be called inside the gesture
    void requestWakeLock();
    localStorage.setItem('grant.nick', nickname.trim());
    setJoined(true);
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
    setManual((m) => (phase === 'FORM3_SMILE' ? m : 0));
  }, [active, phase, sub]);
  useEffect(() => { if (phase !== 'FORM3_SMILE') setManual(0); }, [phase]);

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
      if (hasCam && fr.hasFace) { m.smile = fr.smile; m.eyes = fr.eyes; m.state = fr.state; }
      if (hasMic) { m.level = mr.above; m.sufferingPoints = mr.sufferingPoints; }
      if ((L.phase === 'FORM1_SUFFERING' && !hasMic) || (L.phase === 'FORM3_SMILE' && !hasCam)) m.manual = L.manual;
      conn.send(m);
    }, active ? 1000 / METRICS_HZ : HEARTBEAT_MS);
    return () => clearInterval(iv);
  }, [conn.connected, conn.playerId, active, hasCam, hasMic]); // eslint-disable-line react-hooks/exhaustive-deps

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
  let cam: 'hidden' | 'small' | 'big' | 'calib' = 'hidden';
  if (joined && calib === 'running') cam = 'calib';
  else if (active && phase === 'FORM2_NO_LAUGH' && sub !== 'B') cam = 'small';
  else if (active && phase === 'FORM3_SMILE') cam = 'big';
  if (!hasCam) cam = 'hidden';

  // ---------- screens ----------
  let body: React.ReactNode;
  if (!joined) {
    body = (
      <div className="ph-join">
        <div className="pj-avatar"><Grant size={250} emotion="annoyed" shutter="up" /></div>
        <div className="pj-train"><span className="pj-s">S</span><span className="pj-line">S8</span> Flughafen · <b>Verspätung</b></div>
        <p className="pj-copy">Your train is late. The Office of Good Mood is now responsible. Beat the Oberamtsrat together.</p>
        <input className="pj-nick" placeholder="Nickname (optional)" maxLength={20} value={nickname} onChange={(e) => setNickname(e.target.value)} />
        <button className="big-btn" onClick={onJoin}>Join · Nummer ziehen</button>
        <p className="pj-privacy">Camera & mic stay on your phone. Only numbers (scores) are sent — never video or audio.</p>
      </div>
    );
  } else if (calib === 'running') {
    body = (
      <div className="ph-calib">
        <div className="ph-kicker">Kalibrierung</div>
        <div className="calib-ring" style={{ ['--p' as string]: calibP }}>
          <svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="46" className="cr-bg" /><circle cx="50" cy="50" r="46" className="cr-fg" pathLength={1} /></svg>
        </div>
        <div className="ph-giant small">Look neutral</div>
        <div className="ph-sub">{face.ready ? 'Hold still for 2 seconds. Official face.' : face.error ? `Camera: ${face.error}` : 'Loading face detector…'}</div>
        {calibSlow && <button className="ghost-btn" onClick={() => setCalib('done')}>Skip calibration</button>}
      </div>
    );
  } else if (phase === 'ARRIVAL') {
    body = <Certificate nickname={nickname.trim()} st={st} />;
  } else if (active && phase === 'FORM1_SUFFERING') {
    body = <SighForm level={mic.reading.above} room={st!.room} hasMic={hasMic} manual={manual} onManual={setManual} timeLeft={st!.timeLeftMs} round={sub} speaking={!!st!.speaking} />;
  } else if (active && phase === 'FORM2_NO_LAUGH') {
    body = <NoLaughForm sub={sub} hasCamera={hasCam} faceState={face.reading.state} level={mic.reading.above} room={st!.room} timeLeft={st!.timeLeftMs} />;
  } else if (active && phase === 'FORM3_SMILE') {
    body = <SmileForm hasCamera={hasCam} faceState={face.reading.state} hasFace={face.reading.hasFace} room={st!.room} timeLeft={st!.timeLeftMs} manual={manual} onSworn={() => setManual(1)} />;
  } else {
    const t = PHASE_TITLE[phase];
    body = (
      <div className={`ph-between ph-${phase}`}>
        <div className="pb-head">
          <div className="ph-kicker">{t.kicker}</div>
          <div className="pb-t">{phase === 'LOBBY' ? 'You are in.' : t.title}</div>
        </div>
        <div className="pb-avatar"><Grant size={280} emotion={av.emotion} mouthOpen={mouth} shutter={av.shutter} slam={av.slam} selfStamp={av.selfStamp} /></div>
        <div className="pb-sub">
          {phase === 'LOBBY'
            ? <>Applicant {nickname.trim() ? <b>{nickname.trim()}</b> : null} registered. Watch the big screen.<br /><span className="dim">{st ? `${st.room.players} applicants waiting` : conn.connected ? '' : 'Connecting to the Amt…'}</span></>
            : conn.say ? <>“{conn.say.text}”</> : <span className="dim">…</span>}
        </div>
        <div className="pb-foot">
          <MiniBar value={st?.grumpiness ?? 100} />
          <div className="pb-stamps">
            {(['form1', 'form2', 'form3'] as const).map((f, i) => (
              <span key={f} className={`pbs ${st?.stamps[f] ?? ''}`}>{i + 1}{st?.stamps[f] === 'approved' ? ' ✓' : st?.stamps[f] === 'rejected' ? ' ✗' : ''}</span>
            ))}
          </div>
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
          {cam === 'big' && <FaceStamp state={face.reading.state} />}
          {cam === 'small' && face.reading.state === 'laughing' && <span className="stamp red face-stamp">!</span>}
        </div>
      )}
      {flashing && <div className="violation"><span>VIOLATION</span><small>§12 · Lachen verboten</small></div>}
      {joined && !conn.connected && <div className="ph-conn">Reconnecting…</div>}
    </div>
  );
}
