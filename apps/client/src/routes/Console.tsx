// /console?key=… — Leitstelle: hidden operator panel (teammate's phone).
import { useEffect, useMemo, useState } from 'react';
import { FORM_ORDER, FORM_TITLES, type CmdName, type Phase, type Thresholds } from '@grant/shared';
import { useSocket } from '../net/useSocket';
import { fetchBeats, FALLBACK_BEATS, mmss } from '../ui/api';
import '../ui/theme.css';
import '../ui/console.css';

type SliderKey = keyof Thresholds | 'sufferingTarget' | 'bribeTarget' | 'smileHitsPerPlayer';
// v4 order: 1 Lachverbot · 2 Leidensnachweis (voice) · 3 Bestechung · 4 Lächelpflicht (laugh together)
const SLIDERS: { key: SliderKey; label: string; hint: string; min: number; max: number; step: number; def: number }[] = [
  { key: 'smileLaugh', label: 'Lachen ab', hint: 'Formular 1', min: 0.2, max: 0.95, step: 0.01, def: 0.6 },
  { key: 'laughBurst', label: 'Lach-Peak (Mic)', hint: 'Formular 1 · Nachbar', min: 0.02, max: 0.5, step: 0.005, def: 0.15 },
  { key: 'sufferingTarget', label: 'Beschwerde-Ziel', hint: 'Formular 2', min: 0.3, max: 6, step: 0.1, def: 1.5 },
  { key: 'micMargin', label: 'Mic-Marge', hint: 'Formular 2', min: 0, max: 0.3, step: 0.005, def: 0.08 },
  { key: 'bribeTarget', label: 'Bestechungsziel', hint: 'Formular 3', min: 0.5, max: 10, step: 0.1, def: 3 },
  { key: 'smileOn', label: 'Lächeln ab', hint: 'Formular 4', min: 0.1, max: 0.9, step: 0.01, def: 0.45 },
  { key: 'eyesDelta', label: 'Augen (echt)', hint: 'Formular 4', min: 0, max: 0.4, step: 0.005, def: 0.06 },
  { key: 'smileHitsPerPlayer', label: 'Lacher pro Person', hint: 'Formular 4', min: 1, max: 6, step: 1, def: 3 },
];

const PHASE_DE: Record<Phase, string> = {
  LOBBY: 'Lobby', INTRO: 'Intro', FORM1_SUFFERING: '2 · Leidensnachweis', FORM_BRIBE: '3 · Bestechung',
  FORM2_NO_LAUGH: '1 · Lachverbot', FORM3_SMILE: '4 · Lächelpflicht', FINALE: 'Finale', ARRIVAL: 'Einfahrt',
};
const STEP_DE: Record<string, string> = { INSTRUCT: 'Anleitung', ACTIVE: 'LÄUFT', RESULT: 'Ergebnis' };

export default function Console() {
  const key = new URLSearchParams(location.search).get('key') ?? '';
  const conn = useSocket({ role: 'console', key });
  const st = conn.state;
  const [beats, setBeats] = useState<string[]>(FALLBACK_BEATS);
  const [filter, setFilter] = useState('');
  const [local, setLocal] = useState<Record<string, number>>({ sufferingTarget: 3, bribeTarget: 3 });
  const [delayMin, setDelayMin] = useState(7);
  const [lastCmd, setLastCmd] = useState<string>('');

  useEffect(() => { void fetchBeats().then(setBeats); }, []);

  const cmd = (name: CmdName, args?: Record<string, unknown>) => {
    conn.send({ type: 'cmd', name, args });
    setLastCmd(`${name}${args ? ' ' + JSON.stringify(args) : ''}`);
    navigator.vibrate?.(30);
  };

  const shown = useMemo(() => beats.filter((b) => b.includes(filter.trim())), [beats, filter]);

  if (!key) {
    return <div className="con"><div className="con-warn">Es fehlt <code>?key=…</code> in der URL.</div></div>;
  }

  const r = st?.room;
  const phase = st?.phase;
  return (
    <div className="con">
      <header className="con-head">
        <div className="con-title">G.R.A.N.T. · Leitstelle</div>
        <div className={`con-dot ${conn.connected && conn.welcome ? 'on' : ''}`}>{conn.connected ? (conn.welcome ? 'live' : 'Auth…') : 'offline'}</div>
      </header>

      <section className="con-status">
        <div className="cs-phase">
          <span className="cs-ph">{phase ? PHASE_DE[phase] : '—'}</span>
          <span className="cs-step">{st?.step ? STEP_DE[st.step] ?? st.step : ''}{st?.subStep ? ` · ${st.subStep}` : ''}</span>
        </div>
        <div className="cs-stamps">
          {FORM_ORDER.map((f, i) => {
            const s = st?.stamps[f];
            return <span key={f} className={`cs-stamp ${s ?? ''}`}>{i + 1} {FORM_TITLES[f].de}{s === 'approved' ? ' ✓' : s === 'rejected' ? ' ✗' : ''}</span>;
          })}
        </div>
        <div className="cs-grid">
          <Stat k="Grantigkeit" v={st ? `${st.grumpiness.toFixed(1)}%` : '—'} hot />
          <Stat k="Fortschritt" v={st ? `${Math.round(st.progress * 100)}%` : '—'} />
          <Stat k="Restzeit" v={st?.timeLeftMs != null ? mmss(st.timeLeftMs) : '—'} />
          <Stat k="Spricht" v={st?.speaking ? 'ja' : 'nein'} />
          <Stat k="Spieler" v={r ? `${r.active}/${r.players}` : '—'} />
          <Stat k="Gesichter" v={r ? String(r.meshes ?? 0) : '—'} />
          <Stat k="Leiden" v={r ? `${Math.round(r.suffering * 100)}%` : '—'} />
          <Stat k="Grantig" v={r ? String(r.grumpy ?? 0) : '—'} />
          <Stat k="Bestechungen" v={r ? `${r.bribes ?? 0} · ${Math.round((r.bribeValue ?? 0) * 100)}%` : '—'} />
          <Stat k="Lachen / Verstöße" v={r ? `${r.laughing} / ${r.violations}` : '—'} />
          <Stat k="ECHT / FAKE" v={r ? `${r.echt} / ${r.fake}` : '—'} />
          <Stat k="Improv" v={st?.improv ? 'AN' : 'aus'} />
        </div>
        {conn.say && <div className="cs-say">„{conn.say.text}“ <i>{conn.say.kind}</i></div>}
      </section>

      <section className="con-btns">
        <div className="start-row">
          <button className="cb start" onClick={() => cmd('start_delay', { delayMin })}>▶ Verspätung starten</button>
          <label className="delay-in">+<input type="number" min={1} max={30} value={delayMin} onChange={(e) => setDelayMin(Number(e.target.value) || 7)} />min</label>
        </div>
        <button className="cb next" onClick={() => cmd('next')}>⏭ Weiter</button>
        <div className="cb-row">
          <button className="cb ok" onClick={() => cmd('force_success')}>✓ Genehmigen</button>
          <button className="cb bad" onClick={() => cmd('force_fail')}>✗ Ablehnen</button>
        </div>
        <div className="cb-row">
          <button className={`cb ${st?.improv ? 'on' : ''}`} onClick={() => cmd(st?.improv ? 'improv_off' : 'improv_on')}>Improv: {st?.improv ? 'AN' : 'aus'}</button>
          <button className="cb" onClick={() => cmd('back_to_lobby')}>↺ Lobby</button>
          <button className="cb warn" onClick={() => { if (confirm('Stempel zurücksetzen (Spieler bleiben)?')) cmd('reset'); }}>Reset</button>
        </div>
        <div className="cb-row">
          <button className={`cb ${st?.demoBots ? 'on' : ''}`} onClick={() => cmd('bots_start', { n: 14 })}>🤖 14 Demo-Bots{st?.demoBots ? ' · laufen' : ''}</button>
          <button className="cb" onClick={() => cmd('bots_stop')}>Bots stoppen</button>
        </div>
        {lastCmd && <div className="con-last">gesendet: {lastCmd}</div>}
      </section>

      <section className="con-sliders">
        <h3>Schwellenwerte (live)</h3>
        {SLIDERS.map((s) => {
          const isThr = s.key in conn.thresholds;
          const raw = isThr ? conn.thresholds[s.key as keyof Thresholds] : local[s.key];
          const val = typeof raw === 'number' ? raw : s.def;
          return (
            <label key={s.key} className="sl">
              <span>{s.label}<small>{s.hint}</small></span>
              <input
                type="range" min={s.min} max={s.max} step={s.step} value={val}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (!isThr) setLocal((p) => ({ ...p, [s.key]: v }));
                  cmd('set_threshold', { key: s.key, value: v });
                }}
              />
              <b>{val.toFixed(s.step < 0.01 ? 3 : 2)}</b>
            </label>
          );
        })}
      </section>

      <section className="con-beats">
        <h3>Satz abspielen</h3>
        <input className="beat-filter" placeholder="filtern … (z. B. bribe, canned)" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <div className="beat-list">
          {shown.map((b) => <button key={b} className="beat" onClick={() => cmd('say', { beatId: b })}>{b}</button>)}
        </div>
      </section>
    </div>
  );
}

function Stat({ k, v, hot }: { k: string; v: string; hot?: boolean }) {
  return <div className={`stat ${hot ? 'hot' : ''}`}><span>{k}</span><b>{v}</b></div>;
}
