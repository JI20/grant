// Phone UI per form (agent D). Pure presentational: data comes from /play.
import type { FaceState, RoomStats, StateMsg } from '@grant/shared';
import { mmss } from '../ui/api';

export function Timer({ ms }: { ms: number | null }) {
  if (ms == null) return null;
  return <div className="ph-timer">{Math.ceil(ms / 1000)}<small>s</small></div>;
}

/* ---------------- Form 1: Jammer-Chor ---------------- */
export function SighForm({ level, room, hasMic, manual, onManual, timeLeft, round, speaking }: {
  level: number; room: RoomStats; hasMic: boolean; manual: number; onManual: (v: number) => void;
  timeLeft: number | null; round: 'A' | 'B' | null; speaking: boolean;
}) {
  const own = Math.min(1, level * 3);
  return (
    <div className="ph-form form1">
      <div className="ph-kicker">Formular 1 · Runde {round === 'B' ? '2' : '1'}</div>
      <div className="ph-giant sigh">{hasMic ? 'SIGH NOW' : 'SUFFER'}</div>
      <div className="ph-jamei">„Ja mei…“</div>
      {hasMic ? (
        <div className="own-meter">
          <div className="om-label">{speaking ? 'G.R.A.N.T. spricht – Mikro pausiert' : 'Your suffering'}</div>
          <div className="om-track"><div className="om-fill" style={{ height: `${own * 100}%` }} /></div>
        </div>
      ) : (
        <div className="manual">
          <div className="om-label">Rate your suffering</div>
          <input type="range" min={0} max={1} step={0.01} value={manual} onChange={(e) => onManual(Number(e.target.value))} />
          <div className="manual-v">{Math.round(manual * 100)} % Leid</div>
        </div>
      )}
      <RoomBar label="Room suffering" value={room.suffering} />
      <Timer ms={timeLeft} />
    </div>
  );
}

/* ---------------- Form 2: §12 Lachverbot ---------------- */
export function NoLaughForm({ sub, hasCamera, faceState, level, room, timeLeft }: {
  sub: 'A' | 'B' | null; hasCamera: boolean; faceState: FaceState; level: number; room: RoomStats; timeLeft: number | null;
}) {
  if (sub === 'B') {
    return (
      <div className="ph-form form2b">
        <div className="ph-kicker">Formular 2 · §12 · Schritt B</div>
        <div className="ph-giant">LOOK AT THE PERSON NEXT TO YOU</div>
        <div className="ph-sub">Eye contact. Do not laugh.</div>
        <div className="mic-ring" style={{ ['--l' as string]: Math.min(1, level * 3) }}>
          <svg viewBox="0 0 24 24" width="54" height="54"><path fill="currentColor" d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V22h2v-3.08A7 7 0 0 0 19 12h-2Z" /></svg>
        </div>
        <div className="ph-violations">{room.violations} <small>Verstöße</small></div>
        <Timer ms={timeLeft} />
      </div>
    );
  }
  return (
    <div className="ph-form form2a">
      <div className="ph-kicker">Formular 2 · §12 Lachverbot</div>
      <div className="cam-spacer small" />
      <div className="ph-giant red">DON'T LAUGH</div>
      <div className="ph-sub">{hasCamera ? (faceState === 'laughing' ? 'We saw that.' : 'Straight face. Eyes on the phone.') : 'No camera – we are listening instead.'}</div>
      <div className="ph-violations">{room.violations} <small>Verstöße im Raum</small></div>
      <Timer ms={timeLeft} />
    </div>
  );
}

/* ---------------- Form 3: Lächelpflicht ---------------- */
export function SmileForm({ hasCamera, faceState, hasFace, room, timeLeft, manual, onSworn }: {
  hasCamera: boolean; faceState: FaceState; hasFace: boolean; room: RoomStats; timeLeft: number | null; manual: number; onSworn: () => void;
}) {
  const share = room.active ? room.echt / room.active : 0;
  return (
    <div className="ph-form form3">
      <div className="ph-kicker">Formular 3 · Lächelpflicht</div>
      {hasCamera ? (
        <>
          <div className="cam-spacer big" />
          <div className="ph-giant">Smile. Genuinely.</div>
          <div className="ph-sub">{!hasFace ? 'Face not found – hold the phone in front of you.' : faceState === 'FAKE' ? 'Your eyes are not smiling. Fake.' : faceState === 'ECHT' ? 'Genuine. Disgusting. Keep going.' : 'Smile with your eyes too.'}</div>
        </>
      ) : (
        <>
          <div className="ph-giant">Smile. Genuinely.</div>
          <button className={`sworn ${manual >= 1 ? 'on' : ''}`} onClick={onSworn}>
            {manual >= 1 ? 'Statement filed ✓' : 'Sworn statement: I am smiling'}
          </button>
        </>
      )}
      <div className="ph-echt"><b>{room.echt}</b> of {room.active} <span>ECHT</span></div>
      <div className="room-bar"><div style={{ width: `${share * 100}%`, background: 'linear-gradient(90deg,#1fa152,#4ee07a)' }} /></div>
      <Timer ms={timeLeft} />
    </div>
  );
}

export function FaceStamp({ state }: { state: FaceState }) {
  if (state === 'ECHT') return <span className="stamp green face-stamp slam" key="e">ECHT</span>;
  if (state === 'FAKE') return <span className="stamp red face-stamp slam" key="f">FAKE</span>;
  return null;
}

export function RoomBar({ label, value }: { label: string; value: number }) {
  return (
    <div className="room-bar-wrap">
      <div className="rb-label"><span>{label}</span><span>{Math.round(value * 100)}%</span></div>
      <div className="room-bar"><div style={{ width: `${Math.min(100, value * 100)}%` }} /></div>
    </div>
  );
}

/* ---------------- Certificate ---------------- */
export function Certificate({ nickname, st }: { nickname: string; st: StateMsg | null }) {
  const min = st?.delay?.delayMin ?? 7;
  const name = nickname || 'Anonymous applicant';
  const text = `Certificate of ${min} minutes of successfully completed waiting. Applicant: ${name}. Issued by the Amt für Gute Laune, Oberamtsrat G.R.A.N.T.`;
  const share = async () => {
    const data = { title: 'Amt für Gute Laune', text, url: location.origin + '/play' };
    try {
      if (navigator.share) { await navigator.share(data); return; }
    } catch { /* cancelled */ }
    try { await navigator.clipboard.writeText(`${text} ${data.url}`); alert('Copied to clipboard.'); } catch { /* */ }
  };
  return (
    <div className="cert-wrap">
      <div className="cert">
        <div className="cert-rauten" />
        <div className="cert-k">Amt für Gute Laune · Abt. Ersatzzüge</div>
        <div className="cert-t">Urkunde</div>
        <div className="cert-body">
          Certificate of <b>{min} minutes</b> of successfully completed waiting.
        </div>
        <div className="cert-name-l">Applicant</div>
        <div className="cert-name">{name}</div>
        <div className="cert-stamps">
          <span className={`stamp ${st?.stamps.form1 === 'rejected' ? 'red' : 'green'}`}>{st?.stamps.form1 === 'rejected' ? 'ABGELEHNT' : 'GENEHMIGT'}</span>
          <span className="stamp red">ABGELEHNT</span>
          <span className="stamp green">ECHT</span>
        </div>
        <div className="cert-sig">gez. G.R.A.N.T., Oberamtsrat <span>{new Date().toLocaleDateString('de-DE')} · {mmss(min * 60000)} min</span></div>
      </div>
      <button className="big-btn" onClick={share}>Share certificate</button>
    </div>
  );
}
