// Phone UI per form. Pure presentational: data comes from /play. All text German (Amtsdeutsch).
import { FORM_ORDER, FORM_TITLES, type FaceState, type FormId, type Phase, type RoomStats, type StateMsg } from '@grant/shared';
import { mmss } from '../ui/api';

export const formNo = (f: FormId) => FORM_ORDER.indexOf(f) + 1;
export const formKicker = (f: FormId) => `Formular ${formNo(f)} · ${FORM_TITLES[f].de}`;

/** Phone titles for the between-screens (own copy so the phone does not depend on the screen's map). */
export const PHONE_TITLE: Record<Phase, { kicker: string; title: string }> = {
  LOBBY: { kicker: 'Schalter geschlossen', title: 'Sie sind dabei.' },
  INTRO: { kicker: 'Durchsage', title: 'Verspätung' },
  FORM1_SUFFERING: { kicker: `Formular ${formNo('form1')}`, title: FORM_TITLES.form1.de },
  FORM_BRIBE: { kicker: `Formular ${formNo('bribe')}`, title: FORM_TITLES.bribe.de },
  FORM2_NO_LAUGH: { kicker: `Formular ${formNo('form2')}`, title: FORM_TITLES.form2.de },
  FORM3_SMILE: { kicker: `Formular ${formNo('form3')}`, title: FORM_TITLES.form3.de },
  FINALE: { kicker: 'Systemmeldung', title: 'Fehlfunktion' },
  ARRIVAL: { kicker: 'Einfahrt', title: 'Ihr Zug' },
};

export function Timer({ ms }: { ms: number | null }) {
  if (ms == null) return null;
  return <div className="ph-timer">{Math.ceil(ms / 1000)}<small>s</small></div>;
}

export function RoomBar({ label, value, color }: { label: string; value: number; color?: string }) {
  return (
    <div className="room-bar-wrap">
      <div className="rb-label"><span>{label}</span><span>{Math.round(value * 100)} %</span></div>
      <div className="room-bar"><div style={{ width: `${Math.min(100, value * 100)}%`, ...(color ? { background: color } : {}) }} /></div>
    </div>
  );
}

/* ---------------- Form 1: Leidensnachweis = grantigstes Gesicht ---------------- */
export const GRUMPY_TARGET = 3.0; // own suffering points needed (server SUFFERING_TARGET default)

export function GrumpyForm({ hasCamera, hasFace, grumpy, grumpyOn, state, points, room, timeLeft, manual, onManual }: {
  hasCamera: boolean; hasFace: boolean; grumpy: number; grumpyOn: number; state: FaceState; points: number;
  room: RoomStats; timeLeft: number | null; manual: number; onManual: (v: number) => void;
}) {
  const done = points >= GRUMPY_TARGET;
  const own = Math.min(1, points / GRUMPY_TARGET);
  return (
    <div className={`ph-form form1 ${hasCamera ? 'camform' : ''}`}>
      <div className="ph-kicker">{formKicker('form1')}</div>
      {hasCamera ? (
        <>
          <div className="cam-spacer big" />
          <div className={`ph-giant cam-giant ${done ? 'ok' : 'grumpy'}`}>{done ? 'LEIDEN DOKUMENTIERT ✓' : 'GRANTIG SCHAUEN!'}</div>
          <div className="ph-sub tight">
            {done ? 'Ihr Leid ist aktenkundig. Weiter so grantig.'
              : !hasFace ? 'Kein Gesicht erkannt – Handy vors Gesicht halten.'
                : state === 'grumpy' ? 'Sehr gut. Mehr Grant!' : 'Augenbrauen runter. Mundwinkel runter.'}
          </div>
          <div className="gom">
            <div className="gom-l"><span>Grant-o-Meter</span><b>{Math.round(grumpy * 100)}</b></div>
            <div className="gom-track">
              <div className="gom-fill" style={{ width: `${Math.min(100, grumpy * 100)}%` }} />
              <div className="gom-mark" style={{ left: `${grumpyOn * 100}%` }} />
            </div>
          </div>
          <RoomBar label={done ? 'Ihr Leidensnachweis ✓' : 'Ihr Leidensnachweis'} value={own} color="linear-gradient(90deg,#ff8a1f,#ff2e4d)" />
        </>
      ) : (
        <>
          <div className="ph-giant">LEIDEN SIE.</div>
          <div className="manual">
            <div className="om-label">Wie sehr leiden Sie?</div>
            <input type="range" min={0} max={1} step={0.01} value={manual} onChange={(e) => onManual(Number(e.target.value))} />
            <div className="manual-v">{Math.round(manual * 100)} % Leid</div>
          </div>
        </>
      )}
      <RoomBar label="Leiden im Raum" value={room.suffering} />
      <Timer ms={timeLeft} />
    </div>
  );
}

/* ---------------- Form 3 (display): §12 Lachverbot ---------------- */
export function NoLaughForm({ sub, hasCamera, hasFace, faceState, level, room, timeLeft }: {
  sub: 'A' | 'B' | null; hasCamera: boolean; hasFace: boolean; faceState: FaceState; level: number; room: RoomStats; timeLeft: number | null;
}) {
  if (sub === 'B') {
    return (
      <div className="ph-form form2b">
        <div className="ph-kicker">{formKicker('form2')} · Teil B</div>
        <div className="ph-giant">SCHAUEN SIE IHREM NACHBARN IN DIE AUGEN.</div>
        <div className="ph-sub">Blickkontakt. Nicht lachen. Das Mikrofon hört mit.</div>
        <div className="mic-ring" style={{ ['--l' as string]: Math.min(1, level * 3) }}>
          <svg viewBox="0 0 24 24" width="54" height="54"><path fill="currentColor" d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V22h2v-3.08A7 7 0 0 0 19 12h-2Z" /></svg>
        </div>
        <div className="ph-violations">{room.violations} <small>Verstöße</small></div>
        <Timer ms={timeLeft} />
      </div>
    );
  }
  return (
    <div className={`ph-form form2a ${hasCamera ? 'camform' : ''}`}>
      <div className="ph-kicker">{formKicker('form2')}</div>
      {hasCamera && <div className="cam-spacer big" />}
      <div className="ph-giant cam-giant red">NICHT LACHEN.</div>
      <div className="ph-sub tight">
        {!hasCamera ? 'Keine Kamera – wir hören stattdessen zu.'
          : !hasFace ? 'Kein Gesicht erkannt – Handy vors Gesicht halten.'
            : faceState === 'laughing' ? 'Das haben wir gesehen.' : 'Ernste Miene. Blick aufs Handy.'}
      </div>
      <div className="ph-violations sm">{room.violations} <small>Verstöße im Raum</small></div>
      <Timer ms={timeLeft} />
    </div>
  );
}

/* ---------------- Form 4 (display): Lächelpflicht ---------------- */
export function SmileForm({ hasCamera, faceState, hasFace, room, timeLeft, manual, onSworn }: {
  hasCamera: boolean; faceState: FaceState; hasFace: boolean; room: RoomStats; timeLeft: number | null; manual: number; onSworn: () => void;
}) {
  const share = room.active ? room.echt / room.active : 0;
  return (
    <div className={`ph-form form3 ${hasCamera ? 'camform' : ''}`}>
      <div className="ph-kicker">{formKicker('form3')}</div>
      {hasCamera ? (
        <>
          <div className="cam-spacer big" />
          <div className="ph-giant cam-giant">LÄCHELN. ECHT.</div>
          <div className="ph-sub tight">
            {!hasFace ? 'Kein Gesicht erkannt – Handy vors Gesicht halten.'
              : faceState === 'FAKE' ? 'Ihre Augen lächeln nicht. Fälschung.'
                : faceState === 'ECHT' ? 'Echt. Widerlich. Weitermachen.' : 'Auch mit den Augen lächeln.'}
          </div>
        </>
      ) : (
        <>
          <div className="ph-giant">LÄCHELN. ECHT.</div>
          <button className={`sworn ${manual >= 1 ? 'on' : ''}`} onClick={onSworn}>
            {manual >= 1 ? 'Erklärung eingereicht ✓' : 'Eidesstattliche Erklärung: Ich lächle.'}
          </button>
        </>
      )}
      <div className="ph-echt"><b>{room.echt}</b> von {room.active} <span>ECHT</span></div>
      <div className="room-bar"><div style={{ width: `${share * 100}%`, background: 'linear-gradient(90deg,#1fa152,#4ee07a)' }} /></div>
      <Timer ms={timeLeft} />
    </div>
  );
}

export function FaceStamp({ state }: { state: FaceState }) {
  if (state === 'ECHT') return <span className="stamp green face-stamp slam" key="e">ECHT</span>;
  if (state === 'FAKE') return <span className="stamp red face-stamp slam" key="f">FAKE</span>;
  if (state === 'grumpy') return <span className="stamp orange face-stamp slam" key="g">GRANTIG</span>;
  if (state === 'laughing') return <span className="stamp red face-stamp slam" key="l">LACHEN!</span>;
  return null;
}

/** 4 stamp chips for the between-screens. */
export function FormStamps({ st }: { st: StateMsg | null }) {
  return (
    <div className="pb-stamps">
      {FORM_ORDER.map((f) => {
        const s = st?.stamps[f];
        return <span key={f} className={`pbs ${s ?? ''}`}>{formNo(f)}{s === 'approved' ? ' ✓' : s === 'rejected' ? ' ✗' : ''}</span>;
      })}
    </div>
  );
}

/* ---------------- Certificate ---------------- */
export function Certificate({ nickname, st }: { nickname: string; st: StateMsg | null }) {
  const min = st?.delay?.delayMin ?? 7;
  const name = nickname || 'Unbekannte Antragsteller:in';
  const text = `Urkunde über ${min} Minuten erfolgreich absolvierte Wartezeit. Antragsteller:in: ${name}. Ausgestellt vom Amt für Gute Laune, Oberamtsrat G.R.A.N.T.`;
  const share = async () => {
    const data = { title: 'Amt für Gute Laune', text, url: location.origin + '/play' };
    try {
      if (navigator.share) { await navigator.share(data); return; }
    } catch { /* cancelled */ }
    try { await navigator.clipboard.writeText(`${text} ${data.url}`); alert('In die Zwischenablage kopiert.'); } catch { /* */ }
  };
  return (
    <div className="cert-wrap">
      <div className="cert">
        <div className="cert-rauten" />
        <div className="cert-k">Amt für Gute Laune · Abt. Ersatzzüge</div>
        <div className="cert-t">Urkunde</div>
        <div className="cert-body">
          über <b>{min} Minuten</b> erfolgreich absolvierte Wartezeit.
        </div>
        <div className="cert-name-l">Antragsteller:in</div>
        <div className="cert-name">{name}</div>
        <div className="cert-stamps">
          {FORM_ORDER.map((f) => {
            const s = st?.stamps[f];
            if (!s) return null;
            return <span key={f} className={`stamp ${s === 'rejected' ? 'red' : 'green'}`}>{s === 'rejected' ? 'ABGELEHNT' : 'GENEHMIGT'}</span>;
          })}
          <span className="stamp green">ECHT</span>
        </div>
        <div className="cert-sig">gez. G.R.A.N.T., Oberamtsrat <span>{new Date().toLocaleDateString('de-DE')} · {mmss(min * 60000)} min</span></div>
      </div>
      <button className="big-btn" onClick={share}>Urkunde teilen</button>
    </div>
  );
}
