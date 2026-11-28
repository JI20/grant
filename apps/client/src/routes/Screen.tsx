// /screen — the projector view (designed at 1920×1080, scaled to fit).
import { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import type { Action, FormId, Phase, SayMsg, StateMsg } from '@grant/shared';
import { useSocket } from '../net/useSocket';
import Grant from '../avatar/Grant';
import { useAvatarState, PHASE_TITLE, useNow } from '../ui/components';
import { useGrantVoice, primeSpeech } from '../ui/useGrantVoice';
import { fetchInfo, mmss, parseEta, type ServerInfo } from '../ui/api';
import * as sfx from '../ui/sfx';
import '../ui/theme.css';
import '../ui/screen.css';

const FORMS: { id: FormId; no: string; title: string; sub: string }[] = [
  { id: 'form1', no: '01', title: 'Leidensnachweis', sub: 'Proof of suffering · "Ja mei…"' },
  { id: 'form2', no: '02', title: '§12 Lachverbot', sub: 'Laughing is prohibited' },
  { id: 'form3', no: '03', title: 'Lächelpflicht', sub: 'Mandatory genuine smile' },
];
const PHASE_FORM: Partial<Record<Phase, FormId>> = { FORM1_SUFFERING: 'form1', FORM2_NO_LAUGH: 'form2', FORM3_SMILE: 'form3' };

function useStageScale() {
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const f = () => setScale(Math.min(window.innerWidth / 1920, window.innerHeight / 1080));
    f();
    window.addEventListener('resize', f);
    return () => window.removeEventListener('resize', f);
  }, []);
  return scale;
}

export default function Screen() {
  const conn = useSocket({ role: 'screen' });
  const [unlocked, setUnlocked] = useState(false);
  const scale = useStageScale();
  const [info, setInfo] = useState<ServerInfo | null>(null);
  const [qr, setQr] = useState<string>('');
  const st = conn.state;
  const phase: Phase = st?.phase ?? 'LOBBY';

  useEffect(() => { void fetchInfo().then(setInfo); }, []);
  useEffect(() => {
    if (!info) return;
    void QRCode.toDataURL(info.joinUrl, { margin: 1, width: 640, errorCorrectionLevel: 'M', color: { dark: '#0b1d3a', light: '#ffffff' } }).then(setQr);
  }, [info]);

  const onAction = (a: Action) => {
    if (!unlocked) return;
    if (a === 'gong') sfx.gong();
    if (a === 'fax') sfx.fax();
    if (a === 'shutter_slam') sfx.shutterRattle(true);
    if (a === 'self_stamp') setTimeout(sfx.stampThud, 150);
  };
  const av = useAvatarState(st, conn.say, onAction);

  // ---- sound/fx on state changes
  const prev = useRef<StateMsg | null>(null);
  const [hitAt, setHitAt] = useState(0);
  const [flashAt, setFlashAt] = useState(0);
  const [banner, setBanner] = useState<{ phase: Phase; at: number } | null>(null);
  const [freshStamp, setFreshStamp] = useState<FormId | null>(null);
  useEffect(() => {
    if (!st) return;
    const p = prev.current;
    prev.current = st;
    if (!p) return;
    if (p.phase !== st.phase) {
      if (st.phase !== 'LOBBY') setBanner({ phase: st.phase, at: Date.now() });
      if (unlocked) {
        if (st.phase === 'INTRO') sfx.shutterRattle(false);
        if (st.phase === 'ARRIVAL') sfx.fanfare();
      }
    }
    for (const f of FORMS) {
      if (st.stamps[f.id] && !p.stamps[f.id]) {
        setFreshStamp(f.id);
        if (unlocked) setTimeout(sfx.stampThud, 120);
      }
    }
    if (st.grumpiness < p.grumpiness - 0.6 && Date.now() - hitAt > 450) {
      setHitAt(Date.now());
      if (unlocked && st.step === 'ACTIVE') sfx.hit();
    }
    if (st.phase === 'FORM2_NO_LAUGH' && st.room.violations > p.room.violations && Date.now() - flashAt > 700) {
      setFlashAt(Date.now());
      if (unlocked) sfx.buzzer();
    }
  }, [st]); // eslint-disable-line react-hooks/exhaustive-deps

  const now = useNow(250);
  const showBanner = banner && now - banner.at < 2600;
  const hitting = now - hitAt < 350;
  const flashing = now - flashAt < 500;

  const unlock = () => {
    sfx.unlockAudio();
    primeSpeech();
    setUnlocked(true);
    document.documentElement.requestFullscreen?.().catch(() => {});
  };

  const g = st?.grumpiness ?? 100;
  const eta = parseEta(st?.delay?.arrivalEta);
  const feierabend = eta ? mmss(eta - conn.serverNow()) : '--:--';
  const lobby = phase === 'LOBBY';
  const curForm = PHASE_FORM[phase];
  const shortUrl = info ? info.joinUrl.replace(/^https?:\/\//, '').replace(/\?mock=1$/, '') : '';

  return (
    <div className="scr-viewport">
      <div className="scr-stage" style={{ transform: `translate(-50%, -50%) scale(${scale})` }}>
        <div className="scr-bg" />
        {/* ---------- top bar ---------- */}
        <header className="scr-top">
          <div className={`boss ${hitting ? 'hit' : ''}`}>
            <div className="boss-head">
              <span className="boss-name">OBERAMTSRAT G.R.A.N.T.</span>
              <span className="boss-pct">GRANT {Math.round(g)}%</span>
            </div>
            <div className="boss-track">
              <div className="boss-ghost" style={{ width: `${g}%` }} />
              <div className="boss-fill" style={{ width: `${g}%` }} />
              <div className="boss-notches" />
            </div>
            <div className="boss-sub">Grumpiness · Grantigkeit · Amt für Gute Laune</div>
          </div>
          <div className="dep">
            <div className="dep-s">S</div>
            <div className="dep-line">{st?.delay?.line ?? 'S8'}</div>
            <div className="dep-dest">
              <div className="dep-to">{st?.delay?.destination ?? 'Flughafen München'}</div>
              <div className="dep-status">
                {st?.delay ? (phase === 'ARRIVAL' ? <span className="dep-ok">fährt ein</span> : <span className="dep-late">+{st.delay.delayMin} min</span>) : <span className="dep-wait">Störung im Betriebsablauf</span>}
              </div>
            </div>
          </div>
        </header>

        {/* ---------- left: the counter ---------- */}
        <section className="scr-left">
          <div className="feierabend">
            <span className="fa-label">Feierabend in</span>
            <span className="fa-time">{feierabend}</span>
          </div>
          <div className="counter-wrap">
            <ScreenAvatar say={conn.say} send={conn.send} enabled={unlocked} av={av} />
            {st?.step === 'ACTIVE' && st.timeLeftMs != null && (
              <div className="countdown"><span>{Math.ceil(st.timeLeftMs / 1000)}</span><small>sek</small></div>
            )}
          </div>
          {showBanner && banner && (
            <div className="phase-banner" key={banner.at}>
              <div className="pb-kicker">{PHASE_TITLE[banner.phase].kicker}</div>
              <div className="pb-title">{PHASE_TITLE[banner.phase].title}</div>
            </div>
          )}
        </section>

        {/* ---------- right column ---------- */}
        <aside className="scr-right">
          {lobby ? (
            <div className="join-big">
              <div className="jb-kicker">Verspätung? Wir kümmern uns.</div>
              <div className="jb-title">Scan to join</div>
              <div className="jb-qr">{qr ? <img src={qr} alt="QR code to join" /> : <div className="qr-ph" />}</div>
              <div className="jb-url">{shortUrl}</div>
              <div className="jb-count"><b>{st?.room.players ?? 0}</b> Antragsteller im Wartebereich</div>
            </div>
          ) : (
            <>
              <div className="file">
                <div className="file-tab">AKTE Nr. {st?.delay?.line ?? 'S8'}-{new Date().getFullYear()}/0815</div>
                <div className="file-head">
                  <div className="file-title">Antrag auf Ersatzzug</div>
                  <div className="file-meta">Antragsteller: alle Wartenden · Bearbeiter: G.R.A.N.T.</div>
                </div>
                {FORMS.map((f) => {
                  const res = st?.stamps[f.id];
                  const active = curForm === f.id && !res;
                  return (
                    <div key={f.id} className={`file-row ${active ? 'active' : ''}`}>
                      <div className="fr-no">{f.no}</div>
                      <div className="fr-text">
                        <div className="fr-title">{f.title}</div>
                        <div className="fr-sub">{f.sub}</div>
                      </div>
                      <div className="fr-stamp">
                        {res === 'approved' && <span className={`stamp green ${freshStamp === f.id ? 'slam' : ''}`}>GENEHMIGT</span>}
                        {res === 'rejected' && <span className={`stamp red ${freshStamp === f.id ? 'slam' : ''}`}>ABGELEHNT</span>}
                        {!res && active && <span className="fr-progress">in Bearbeitung<i>.</i><i>.</i><i>.</i></span>}
                        {!res && !active && <span className="fr-pending">ausstehend</span>}
                      </div>
                    </div>
                  );
                })}
              </div>
              <RoomPanel st={st} flashing={flashing} />
              <div className="right-bottom">
                {st?.offer && (
                  <div className="offer" key={st.offer}>
                    <div className="offer-k">Gegenangebot</div>
                    <div className="offer-t">{st.offer}</div>
                  </div>
                )}
                <div className="join-small">
                  {qr && <img src={qr} alt="QR code to join" />}
                  <div>
                    <div className="js-t">Mitmachen</div>
                    <div className="js-u">{shortUrl}</div>
                    <div className="js-c">{st?.room.players ?? 0} dabei</div>
                  </div>
                </div>
              </div>
            </>
          )}
        </aside>

        {/* ---------- subtitles ---------- */}
        <footer className="scr-sub">
          {conn.say ? (
            <div className={`sub-line ${st?.speaking ? '' : 'dim'}`} key={conn.say.id}>
              <span className="sub-who">G.R.A.N.T.{conn.say.kind === 'improv' ? ' · live' : ''}</span>
              <span className="sub-text">{conn.say.text}</span>
            </div>
          ) : (
            <div className="sub-idle">{lobby ? 'Schalter öffnet bei Verspätung. Bitte Nummer ziehen.' : '…'}</div>
          )}
        </footer>

        {flashing && <div className="violation-flash"><span>VERSTOSS §12</span></div>}
        {!conn.connected && <div className="conn-lost">Verbindung zum Amt unterbrochen… (reconnecting)</div>}
      </div>

      {!unlocked && (
        <button className="unlock" onClick={unlock}>
          <div className="unlock-inner">
            <div className="unlock-k">Amt für Gute Laune</div>
            <div className="unlock-t">Click to open the office</div>
            <div className="unlock-s">(enables sound · fullscreen)</div>
          </div>
        </button>
      )}
    </div>
  );
}

function ScreenAvatar({ say, send, enabled, av }: {
  say: SayMsg | null; send: (m: import('@grant/shared').ClientMsg) => void; enabled: boolean;
  av: ReturnType<typeof useAvatarState>;
}) {
  const { mouth } = useGrantVoice(say, send, enabled);
  return <Grant size={570} emotion={av.emotion} mouthOpen={mouth} shutter={av.shutter} slam={av.slam} selfStamp={av.selfStamp} />;
}

function RoomPanel({ st, flashing }: { st: StateMsg | null; flashing: boolean }) {
  const r = st?.room;
  const phase = st?.phase ?? 'LOBBY';
  const content = useMemo(() => {
    if (!r) return null;
    if (phase === 'FORM1_SUFFERING') {
      const segs = 20;
      const lit = Math.round(r.suffering * segs);
      return (
        <>
          <div className="rp-k">Raum-Leidensmesser</div>
          <div className="vu">
            {Array.from({ length: segs }).map((_, i) => (
              <div key={i} className={`vu-seg ${i < lit ? 'on' : ''}`} style={{ ['--h' as string]: `${120 - i * 6}` }} />
            ))}
          </div>
          <div className="rp-big">{Math.round(r.suffering * 100)}<small>% Jammer</small></div>
        </>
      );
    }
    if (phase === 'FORM2_NO_LAUGH') {
      return (
        <>
          <div className="rp-k">Verstöße gegen §12</div>
          <div className={`rp-violations ${flashing ? 'pop' : ''}`}>{r.violations}</div>
          <div className="rp-small">{r.laughing} lachen gerade · {r.active} unter Beobachtung</div>
        </>
      );
    }
    if (phase === 'FORM3_SMILE') {
      const share = r.active ? r.echt / r.active : 0;
      return (
        <>
          <div className="rp-k">Lächelprüfung</div>
          <div className="rp-big"><b className="echt">{r.echt}</b> <small>von</small> {r.active} <small className="echt">ECHT</small></div>
          <div className="smilebar"><div style={{ width: `${share * 100}%` }} /><span style={{ left: '80%' }} /></div>
          <div className="rp-small"><span className="fake">{r.fake} FAKE</span> · Ziel: 80 % echt</div>
        </>
      );
    }
    if (phase === 'FINALE' || phase === 'ARRIVAL') {
      return (
        <>
          <div className="rp-k">Stimmung im Wartebereich</div>
          <div className="rp-big">{r.players} <small>neue Bekanntschaften</small></div>
          <div className="rp-small">Laune: wiederhergestellt ✓</div>
        </>
      );
    }
    return (
      <>
        <div className="rp-k">Wartebereich</div>
        <div className="rp-big">{r.players} <small>Antragsteller</small></div>
        <div className="rp-small">{r.active} aktiv · Nummer gezogen</div>
      </>
    );
  }, [r, phase, flashing]);
  return <div className={`room-panel ph-${phase}`}>{content}</div>;
}
