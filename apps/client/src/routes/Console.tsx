// /console?key=… — hidden operator panel (teammate's phone).
import { useEffect, useMemo, useState } from 'react';
import type { CmdName, Thresholds } from '@grant/shared';
import { useSocket } from '../net/useSocket';
import { fetchBeats, FALLBACK_BEATS, mmss } from '../ui/api';
import '../ui/theme.css';
import '../ui/console.css';

const SLIDERS: { key: keyof Thresholds | 'sufferingTarget'; label: string; min: number; max: number; step: number }[] = [
  { key: 'smileOn', label: 'smileOn', min: 0.1, max: 0.9, step: 0.01 },
  { key: 'eyesDelta', label: 'eyesDelta', min: 0, max: 0.4, step: 0.005 },
  { key: 'micMargin', label: 'micMargin', min: 0, max: 0.3, step: 0.005 },
  { key: 'laughBurst', label: 'laughBurst', min: 0.02, max: 0.5, step: 0.005 },
  { key: 'sufferingTarget', label: 'SUFFERING_TARGET', min: 0.5, max: 10, step: 0.1 },
];

export default function Console() {
  const key = new URLSearchParams(location.search).get('key') ?? '';
  const conn = useSocket({ role: 'console', key });
  const st = conn.state;
  const [beats, setBeats] = useState<string[]>(FALLBACK_BEATS);
  const [filter, setFilter] = useState('');
  const [suffTarget, setSuffTarget] = useState(3);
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
    return <div className="con"><div className="con-warn">Missing <code>?key=…</code> in the URL.</div></div>;
  }

  const r = st?.room;
  return (
    <div className="con">
      <header className="con-head">
        <div className="con-title">G.R.A.N.T. · Leitstelle</div>
        <div className={`con-dot ${conn.connected && conn.welcome ? 'on' : ''}`}>{conn.connected ? (conn.welcome ? 'live' : 'auth…') : 'offline'}</div>
      </header>

      <section className="con-status">
        <div className="cs-phase">{st?.phase ?? '—'}<span>{st?.step ?? ''}{st?.subStep ? ` · ${st.subStep}` : ''}</span></div>
        <div className="cs-grid">
          <Stat k="Grumpiness" v={st ? `${st.grumpiness.toFixed(1)}%` : '—'} hot />
          <Stat k="Progress" v={st ? `${Math.round(st.progress * 100)}%` : '—'} />
          <Stat k="Time left" v={st?.timeLeftMs != null ? mmss(st.timeLeftMs) : '—'} />
          <Stat k="Speaking" v={st?.speaking ? 'yes' : 'no'} />
          <Stat k="Players" v={r ? `${r.active}/${r.players}` : '—'} />
          <Stat k="Suffering" v={r ? `${Math.round(r.suffering * 100)}%` : '—'} />
          <Stat k="Laughing" v={r ? String(r.laughing) : '—'} />
          <Stat k="Violations" v={r ? String(r.violations) : '—'} />
          <Stat k="ECHT" v={r ? String(r.echt) : '—'} />
          <Stat k="FAKE" v={r ? String(r.fake) : '—'} />
          <Stat k="Improv" v={st?.improv ? 'ON' : 'off'} />
          <Stat k="Stamps" v={st ? Object.entries(st.stamps).map(([f, s]) => `${f.slice(-1)}${s === 'approved' ? '✓' : '✗'}`).join(' ') || '—' : '—'} />
        </div>
        {conn.say && <div className="cs-say">“{conn.say.text}” <i>{conn.say.kind}</i></div>}
      </section>

      <section className="con-btns">
        <div className="start-row">
          <button className="cb start" onClick={() => cmd('start_delay', { delayMin })}>▶ Start delay</button>
          <label className="delay-in">+<input type="number" min={1} max={30} value={delayMin} onChange={(e) => setDelayMin(Number(e.target.value) || 7)} />min</label>
        </div>
        <button className="cb next" onClick={() => cmd('next')}>⏭ Next</button>
        <div className="cb-row">
          <button className="cb ok" onClick={() => cmd('force_success')}>✓ Force success</button>
          <button className="cb bad" onClick={() => cmd('force_fail')}>✗ Force fail</button>
        </div>
        <div className="cb-row">
          <button className={`cb ${st?.improv ? 'on' : ''}`} onClick={() => cmd(st?.improv ? 'improv_off' : 'improv_on')}>Improv: {st?.improv ? 'ON' : 'off'}</button>
          <button className="cb" onClick={() => cmd('back_to_lobby')}>↺ Lobby</button>
          <button className="cb warn" onClick={() => { if (confirm('Reset stamps (keeps players)?')) cmd('reset'); }}>Reset</button>
        </div>
        {lastCmd && <div className="con-last">sent: {lastCmd}</div>}
      </section>

      <section className="con-sliders">
        <h3>Thresholds (live)</h3>
        {SLIDERS.map((s) => {
          const val = s.key === 'sufferingTarget' ? suffTarget : conn.thresholds[s.key];
          return (
            <label key={s.key} className="sl">
              <span>{s.label}</span>
              <input
                type="range" min={s.min} max={s.max} step={s.step} value={val}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (s.key === 'sufferingTarget') setSuffTarget(v);
                  cmd('set_threshold', { key: s.key, value: v });
                }}
              />
              <b>{val.toFixed(s.step < 0.01 ? 3 : 2)}</b>
            </label>
          );
        })}
      </section>

      <section className="con-beats">
        <h3>Say a beat</h3>
        <input className="beat-filter" placeholder="filter… (e.g. canned)" value={filter} onChange={(e) => setFilter(e.target.value)} />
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
