// Phone UI per form. Pure presentational: data comes from /play. All text German (Amtsdeutsch).
import { useEffect, useRef, useState } from 'react';
import {
  FORM_ORDER, FORM_TITLES, SMILE_HITS_PER_PLAYER, type FaceState, type FormId, type Phase, type RoomStats, type StateMsg,
} from '@grant/shared';
import { mmss } from '../ui/api';
import { MiniBar } from '../ui/components';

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

/* ---------------- Formular 2 (display): Leidensnachweis = laut beschweren (Mikrofon) ---------------- */
/** Own complaint points needed (Σ max(0, level − floor − micMargin)·dt). Each phone counts once. */
export const VOICE_TARGET = 2.0;

const COMPLAINTS = [
  '„Die Stammstrecke!“', '„Schon wieder Schienenersatzverkehr!“', '„Die Mieten!“', '„Es zieht!“',
  '„Ja mei …“', '„Sieben Minuten!“', '„Wo ist die Klimaanlage?“', '„Immer ich!“',
];

export function VoiceForm({ hasMic, level, points, done, speaking, room, timeLeft, manual, onManual }: {
  hasMic: boolean; level: number; points: number; done: boolean; speaking: boolean;
  room: RoomStats; timeLeft: number | null; manual: number; onManual: (v: number) => void;
}) {
  const own = done ? 1 : Math.min(1, points / VOICE_TARGET);
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((x) => x + 1), 2200);
    return () => clearInterval(t);
  }, []);
  // short level history for the live waveform
  const hist = useRef<number[]>(Array(28).fill(0));
  useEffect(() => { hist.current = [...hist.current.slice(1), done ? 0 : level]; }, [level, done]);
  const l = done ? 0 : Math.min(1, level * 2.4);
  const R = 92, C = 2 * Math.PI * R;
  return (
    <div className="ph-form voice">
      <div className="ph-kicker">{formKicker('form1')}</div>
      {hasMic ? (
        <>
          <div className={`ph-giant vc-title ${done ? 'ok' : ''}`}>{done ? 'BESCHWERDE AUFGENOMMEN ✓' : 'BESCHWEREN SIE SICH! LAUT!'}</div>
          <div className="ph-sub tight vc-sub">
            {done ? 'Ihr Leid ist aktenkundig. Sie dürfen jetzt still weiterleiden.'
              : speaking ? 'Der Oberamtsrat spricht – kurz warten …'
                : <>Über alles. Zum Beispiel: <b key={i} className="vc-prompt">{COMPLAINTS[i % COMPLAINTS.length]}</b></>}
          </div>
          <div className={`voice-orb ${done ? 'done' : ''}`} style={{ ['--l' as string]: l }}>
            <div className="vo-rings"><i /><i /><i /></div>
            <svg className="vo-progress" viewBox="0 0 200 200">
              <circle cx="100" cy="100" r={R} className="vo-track" />
              <circle cx="100" cy="100" r={R} className="vo-fill" style={{ strokeDasharray: C, strokeDashoffset: C * (1 - own) }} />
            </svg>
            <div className="vo-core">
              {done ? <span className="vo-check">✓</span> : (
                <svg viewBox="0 0 24 24" width="64" height="64"><path fill="currentColor" d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V22h2v-3.08A7 7 0 0 0 19 12h-2Z" /></svg>
              )}
              <b>{Math.round(own * 100)} %</b>
            </div>
          </div>
          <div className="wave" aria-hidden>
            {hist.current.map((v, k) => <i key={k} style={{ height: `${6 + Math.min(1, v * 2.4) * 94}%` }} />)}
          </div>
          <div className="vc-tech"><i />Mikrofon-Analyse on-device · nur Pegel, nie Ton</div>
        </>
      ) : (
        <>
          <div className="ph-giant">LEIDEN SIE.</div>
          <div className="ph-sub tight">Kein Mikrofon – Leid bitte schriftlich angeben.</div>
          <div className="manual">
            <div className="om-label">Wie sehr leiden Sie?</div>
            <input type="range" min={0} max={1} step={0.01} value={manual} onChange={(e) => onManual(Number(e.target.value))} />
            <div className="manual-v">{Math.round(manual * 100)} % Leid</div>
          </div>
        </>
      )}
      <RoomBar label="Beschwerden im Raum" value={room.suffering} color="linear-gradient(90deg,#ffb020,#ff5d2e)" />
      <Timer ms={timeLeft} />
    </div>
  );
}

/* ---------------- Formular 1 (display): §12 Lachverbot ---------------- */
export function NoLaughForm({ sub, hasCamera, hasFace, faceState, smile, smileLaugh, level, room, timeLeft }: {
  sub: 'A' | 'B' | null; hasCamera: boolean; hasFace: boolean; faceState: FaceState;
  smile: number; smileLaugh: number; level: number; room: RoomStats; timeLeft: number | null;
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
  const lr = Math.min(1, smile / Math.max(0.05, smileLaugh));
  return (
    <div className={`ph-form form2a ${hasCamera ? 'camform' : ''}`}>
      <div className="ph-kicker">{formKicker('form2')} <span className="surv"><i />Überwachung aktiv</span></div>
      {hasCamera && <div className="cam-spacer big" />}
      <div className="ph-giant cam-giant red">NICHT LACHEN.</div>
      <div className="ph-sub tight">
        {!hasCamera ? 'Keine Kamera – wir hören stattdessen zu.'
          : !hasFace ? 'Kein Gesicht erkannt – Handy vors Gesicht halten.'
            : faceState === 'laughing' ? 'Das haben wir gesehen.' : 'Ernste Miene. Blick aufs Handy.'}
      </div>
      {hasCamera && (
        <div className={`gom lach ${faceState === 'laughing' ? 'hot' : ''}`}>
          <div className="gom-l"><span>Lach-Detektor</span><b>{Math.round(lr * 100)}</b></div>
          <div className="gom-track">
            <div className="gom-fill" style={{ width: `${lr * 100}%` }} />
            <div className="gom-mark" style={{ left: 'calc(100% - 3px)' }} />
          </div>
        </div>
      )}
      <div className="ph-violations sm">{room.violations} <small>Verstöße im Raum</small></div>
      <Timer ms={timeLeft} />
    </div>
  );
}

/* ---------------- Formular 4 (display): Lächelpflicht = gemeinsam echt lachen ---------------- */
export function SmileForm({ hasCamera, faceState, hasFace, room, timeLeft, grumpiness, myHits, recentHit, manual, onSworn }: {
  hasCamera: boolean; faceState: FaceState; hasFace: boolean; room: RoomStats; timeLeft: number | null;
  grumpiness: number; myHits: number; recentHit: boolean; manual: number; onSworn: () => void;
}) {
  const hits = room.hits ?? 0;
  const target = Math.max(1, room.hitsTarget ?? Math.max(1, room.active) * SMILE_HITS_PER_PLAYER);
  return (
    <div className={`ph-form form3 ${hasCamera ? 'camform' : ''}`}>
      <div className="ph-kicker">{formKicker('form3')}</div>
      {hasCamera ? (
        <>
          <div className="cam-spacer big" />
          <div className={`ph-giant cam-giant ${recentHit ? 'ok' : ''}`}>{recentHit ? 'NOCHMAL LACHEN!' : 'LACHEN. ECHT.'}</div>
          <div className="ph-sub tight">
            {!hasFace ? 'Kein Gesicht erkannt – Handy vors Gesicht halten.'
              : recentHit ? 'Jedes echte Lachen ist ein Treffer gegen seine Grantigkeit.'
                : faceState === 'FAKE' ? 'Das ist ein Höflichkeitslächeln. Richtig lachen!'
                  : faceState === 'ECHT' ? 'Echt. Widerlich. Weiterlachen.' : 'Schauen Sie Ihren Nachbarn an. Und lachen Sie.'}
          </div>
        </>
      ) : (
        <>
          <div className="ph-giant">LACHEN. ECHT.</div>
          <button className={`sworn ${manual >= 1 ? 'on' : ''}`} onClick={onSworn}>
            {manual >= 1 ? 'Treffer eingereicht ✓' : 'Eidesstattlich: Ich lache.'}
          </button>
          <div className="ph-sub tight">Jeder Tipp = ein Lacher. Mehrfach erlaubt.</div>
        </>
      )}
      <div className="ph-hits">
        <div><b>{hits}</b> von {target} <span>Lachern</span></div>
        <div className="ph-myhits">Ihre Treffer: <b>{myHits}</b></div>
      </div>
      <MiniBar value={grumpiness} label="GRANTIGKEIT" />
      <Timer ms={timeLeft} />
    </div>
  );
}

/** Full-screen "TREFFER!" burst on each genuine laugh (Formular 4). */
export function HitBurst({ n }: { n: number }) {
  return (
    <div className="hit-burst" key={n} aria-hidden>
      <span>TREFFER!</span>
      <small>Echtes Lachen · Grantigkeit sinkt</small>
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
