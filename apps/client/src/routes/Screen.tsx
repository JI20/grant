// /screen — the projector view (designed at 1920×1080, scaled to fit).
// Left: G.R.A.N.T. at his counter. Right: ONE context panel that changes per phase
// (lobby QR · live face-mesh wall · bribe gallery). Bottom: German subtitles + English (toggle "E" / ?en=0).
import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  BRIBE_LABELS, FORM_ORDER, FORM_TITLES, PHASE_FORM,
  type Action, type BribeMsg, type FormId, type Phase, type SayMsg, type StateMsg,
} from '@grant/shared';
import { useSocket } from '../net/useSocket';
import Grant from '../avatar/Grant';
import { useAvatarState, PHASE_TITLE, useNow } from '../ui/components';
import { useGrantVoice, primeSpeech } from '../ui/useGrantVoice';
import { fetchInfo, mmss, parseEta, type ServerInfo } from '../ui/api';
import { MeshWall, STATE_COLOR, type MeshStats } from '../ui/MeshWall';
import * as sfx from '../ui/sfx';
import '../ui/theme.css';
import '../ui/screen.css';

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

const labelDe = (id: string) => BRIBE_LABELS.find((b) => b.id === id)?.de ?? 'Unbekannt';
const hash = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; };

export default function Screen() {
  const conn = useSocket({ role: 'screen' });
  const [unlocked, setUnlocked] = useState(false);
  const scale = useStageScale();
  const [info, setInfo] = useState<ServerInfo | null>(null);
  const [qr, setQr] = useState<string>('');
  const [showEn, setShowEn] = useState(() => new URLSearchParams(location.search).get('en') !== '0');
  const [bribes, setBribes] = useState<BribeMsg[]>([]);
  const [freshBribe, setFreshBribe] = useState<string | null>(null);
  const [meshStats, setMeshStats] = useState<MeshStats>({ faces: 0, framesPerSec: 0 });
  const st = conn.state;
  const phase: Phase = st?.phase ?? 'LOBBY';
  const unlockedRef = useRef(unlocked);
  unlockedRef.current = unlocked;

  useEffect(() => { void fetchInfo().then(setInfo); }, []);
  useEffect(() => {
    if (!info) return;
    void QRCode.toDataURL(info.joinUrl, { margin: 1, width: 640, errorCorrectionLevel: 'M', color: { dark: '#0b1d3a', light: '#ffffff' } }).then(setQr);
  }, [info]);

  // English subtitles toggle
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'e' || e.key === 'E') setShowEn((v) => !v); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // bribe gallery (kept in memory only, cleared in the lobby)
  useEffect(() => conn.subscribe((m) => {
    if (m.type !== 'bribe') return;
    setBribes((p) => [m, ...p.filter((b) => b.id !== m.id)].slice(0, 10));
    setFreshBribe(m.id);
    if (unlockedRef.current) sfx.kaching();
  }), [conn.subscribe]);
  useEffect(() => { if (phase === 'LOBBY') setBribes([]); }, [phase]);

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
    for (const f of FORM_ORDER) {
      if (st.stamps[f] && !p.stamps[f]) {
        setFreshStamp(f);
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
  const r = st?.room;

  return (
    <div className="scr-viewport">
      <div className="scr-stage" style={{ transform: `translate(-50%, -50%) scale(${scale})` }}>
        <div className="scr-bg" />
        {/* ---------- top bar: boss bar + stamp strip + departure ---------- */}
        <header className="scr-top">
          <div className={`boss ${hitting ? 'hit' : ''}`}>
            <div className="boss-head">
              <span className="boss-name">OBERAMTSRAT G.R.A.N.T.</span>
              <span className="boss-pct">GRANTIGKEIT {Math.round(g)}%</span>
            </div>
            <div className="boss-track">
              <div className="boss-ghost" style={{ width: `${g}%` }} />
              <div className="boss-fill" style={{ width: `${g}%` }} />
              <div className="boss-notches" />
            </div>
            <div className="stamps">
              {FORM_ORDER.map((f, i) => {
                const res = st?.stamps[f];
                const active = curForm === f && !res;
                return (
                  <div key={f} className={`stp ${active ? 'active' : ''} ${res ?? ''}`}>
                    <span className="stp-no">{i + 1}</span>
                    <span className="stp-t">{FORM_TITLES[f].de}</span>
                    {res === 'approved' && <span className={`stamp green ${freshStamp === f ? 'slam' : ''}`}>GENEHMIGT</span>}
                    {res === 'rejected' && <span className={`stamp red ${freshStamp === f ? 'slam' : ''}`}>ABGELEHNT</span>}
                    {!res && active && <span className="stp-run">läuft<i>.</i><i>.</i><i>.</i></span>}
                  </div>
                );
              })}
            </div>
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
              <div className="countdown"><span>{Math.ceil(st.timeLeftMs / 1000)}</span><small>Sek</small></div>
            )}
          </div>
          {st?.offer && !lobby && (
            <div className="offer" key={st.offer}>
              <div className="offer-k">Gegenangebot</div>
              <div className="offer-t">{st.offer.replace(/^(Gegenangebot|Neues Angebot|Letztes Angebot|Revidiertes Gegenangebot)\s*:\s*/i, '')}</div>
            </div>
          )}
          {showBanner && banner && (
            <div className="phase-banner" key={banner.at}>
              <div className="pb-kicker">{PHASE_TITLE[banner.phase].kicker}</div>
              <div className="pb-title">{PHASE_TITLE[banner.phase].title}</div>
            </div>
          )}
        </section>

        {/* ---------- right: one context panel ---------- */}
        <aside className="scr-right">
          {lobby ? (
            <div className="join-big">
              <div className="jb-kicker">Verspätung? Das Amt kümmert sich.</div>
              <div className="jb-title">Scannen &amp; mitmachen</div>
              <div className="jb-qr">{qr ? <img src={qr} alt="QR-Code zum Mitmachen" /> : <div className="qr-ph" />}</div>
              <div className="jb-url">{shortUrl}</div>
              <div className="jb-count"><b>{r?.players ?? 0}</b> Antragsteller im Wartebereich</div>
              <div className="jb-faces"><MeshWall subscribe={conn.subscribe} compact max={10} /></div>
            </div>
          ) : phase === 'FORM_BRIBE' ? (
            <Panel kicker="Formular 2 · Beweismittel" title="Bestechungsversuche" live>
              <Gallery items={bribes} fresh={freshBribe} />
              <Meter
                label="Bestechungsvolumen" value={r?.bribeValue ?? st?.progress ?? 0} color="#ffcf3a"
                right={<><b>{r?.bribes ?? bribes.length}</b> Geschenke erkannt</>}
              />
              <TechHud items={['KI-Gutachter: CLIP ViT-B/32 · lokal', `Zero-Shot · ${BRIBE_LABELS.length} Kategorien`, 'nichts gespeichert']} />
            </Panel>
          ) : (
            <Panel kicker={meshKicker(phase)} title={meshTitle(phase)} live>
              <div className="mesh-box">
                <MeshWall subscribe={conn.subscribe} onStats={setMeshStats} forceState={phase === 'FINALE' || phase === 'ARRIVAL' ? 'ECHT' : null} />
                {meshStats.faces === 0 && <div className="mesh-empty">Warte auf Gesichter …<small>Kamera am Handy freigeben</small></div>}
              </div>
              <PhaseMeter st={st} flashing={flashing} />
              <TechHud items={[
                `${meshStats.faces} Gesichter live`,
                'MediaPipe · 478 Punkte · 52 Blendshapes',
                `${Math.round(meshStats.faces * 478 * 12).toLocaleString('de-DE')} Landmarks/s`,
                '0 Bilder übertragen',
              ]} />
            </Panel>
          )}
        </aside>

        {/* ---------- subtitles ---------- */}
        <footer className={`scr-sub ${lobby ? '' : 'with-qr'}`}>
          {conn.say ? (
            <div className={`sub-line ${st?.speaking ? '' : 'dim'}`} key={conn.say.id}>
              <span className="sub-text">{conn.say.text}</span>
              {showEn && conn.say.textEn && <span className="sub-en">{conn.say.textEn}</span>}
            </div>
          ) : (
            <div className="sub-idle">{lobby ? 'Der Schalter öffnet bei Verspätung. Bitte Nummer ziehen.' : '…'}</div>
          )}
        </footer>
        {!lobby && (
          <div className="corner-qr">
            {qr && <img src={qr} alt="QR-Code zum Mitmachen" />}
            <div className="cq-t">Mitmachen</div>
            <div className="cq-c">{r?.players ?? 0} dabei</div>
          </div>
        )}

        {flashing && <div className="violation-flash"><span>VERSTOSS §12</span></div>}
        {!conn.connected && <div className="conn-lost">Verbindung zum Amt unterbrochen … verbinde neu</div>}
      </div>

      {!unlocked && (
        <button className="unlock" onClick={unlock}>
          <div className="unlock-inner">
            <div className="unlock-k">Amt für Gute Laune</div>
            <div className="unlock-t">Schalter öffnen</div>
            <div className="unlock-s">Klicken aktiviert Ton &amp; Vollbild · Taste E: englische Untertitel</div>
          </div>
        </button>
      )}
    </div>
  );
}

function meshKicker(p: Phase) {
  switch (p) {
    case 'FORM1_SUFFERING': return 'Formular 1 · Leidensnachweis';
    case 'FORM2_NO_LAUGH': return 'Formular 3 · §12 Lachverbot';
    case 'FORM3_SMILE': return 'Formular 4 · Lächelpflicht';
    case 'FINALE': case 'ARRIVAL': return 'Abschlussbericht';
    default: return 'Wartebereich';
  }
}
function meshTitle(p: Phase) {
  switch (p) {
    case 'FORM1_SUFFERING': return 'Grantigkeitsprüfung';
    case 'FORM2_NO_LAUGH': return 'Lachüberwachung';
    case 'FORM3_SMILE': return 'Lächelprüfung';
    case 'FINALE': case 'ARRIVAL': return 'Alle Gesichter: echt';
    default: return 'Live-Gesichtserkennung';
  }
}

function Panel({ kicker, title, live, children }: { kicker: string; title: string; live?: boolean; children: React.ReactNode }) {
  return (
    <div className="ctx">
      <div className="ctx-head">
        <div>
          <div className="ctx-k">{kicker}</div>
          <div className="ctx-t">{title}</div>
        </div>
        {live && <div className="ctx-live"><i />LIVE</div>}
      </div>
      {children}
    </div>
  );
}

function Meter({ label, value, color, right, target }: { label: string; value: number; color: string; right?: React.ReactNode; target?: number }) {
  const v = Math.max(0, Math.min(1, value));
  return (
    <div className="meter">
      <div className="meter-head"><span className="meter-k">{label}</span><span className="meter-r">{right}</span></div>
      <div className="meter-track">
        <div className="meter-fill" style={{ width: `${v * 100}%`, background: color, boxShadow: `0 0 18px ${color}` }} />
        {target != null && <span className="meter-target" style={{ left: `${target * 100}%` }} />}
      </div>
    </div>
  );
}

function PhaseMeter({ st, flashing }: { st: StateMsg | null; flashing: boolean }) {
  const r = st?.room;
  const phase = st?.phase ?? 'LOBBY';
  if (!r) return null;
  if (phase === 'FORM1_SUFFERING') {
    return <Meter label="Grant-o-Meter" value={r.suffering} color={STATE_COLOR.grumpy}
      right={<><b>{r.grumpy ?? 0}</b> von {r.active} schauen grantig</>} />;
  }
  if (phase === 'FORM2_NO_LAUGH') {
    return (
      <div className="meter violations">
        <span className="meter-k">Verstöße gegen §12</span>
        <span className={`viol-n ${flashing ? 'pop' : ''}`}>{r.violations}</span>
        <span className="meter-r"><b>{r.laughing}</b> lachen gerade · {r.active} unter Beobachtung</span>
      </div>
    );
  }
  if (phase === 'FORM3_SMILE') {
    const share = r.active ? r.echt / r.active : 0;
    return <Meter label="Echte Lächeln" value={share} color={STATE_COLOR.ECHT} target={0.8}
      right={<><b className="echt">{r.echt}</b> von {r.active} ECHT · <span className="fake">{r.fake} FAKE</span></>} />;
  }
  if (phase === 'FINALE' || phase === 'ARRIVAL') {
    return <Meter label="Laune im Wartebereich" value={1} color={STATE_COLOR.ECHT}
      right={<><b>{r.players}</b> neue Bekanntschaften</>} />;
  }
  return <Meter label="Wartebereich" value={r.players ? r.active / r.players : 0} color={STATE_COLOR.neutral}
    right={<><b>{r.players}</b> Antragsteller · {r.active} aktiv</>} />;
}

function TechHud({ items }: { items: string[] }) {
  return (
    <div className="hud">
      {items.map((t) => <span key={t} className="hud-chip">{t}</span>)}
    </div>
  );
}

function Gallery({ items, fresh }: { items: BribeMsg[]; fresh: string | null }) {
  if (!items.length) {
    return <div className="gallery empty"><div className="mesh-empty">Noch keine Bestechung eingegangen …<small>Zeichnet auf euren Handys!</small></div></div>;
  }
  return (
    <div className="gallery">
      {items.map((b) => {
        const rot = ((hash(b.id) % 9) - 4) * 1.1;
        return (
          <figure key={b.id} className={`pola ${fresh === b.id ? 'fresh' : ''}`} style={{ ['--rot' as string]: `${rot}deg` }}>
            <img src={b.png} alt={labelDe(b.label)} />
            <figcaption>
              <span className="pola-l">{labelDe(b.label)}</span>
              <span className="pola-c">{Math.round(b.confidence * 100)} %</span>
            </figcaption>
            <div className="pola-v">{'●'.repeat(Math.max(0, Math.min(5, Math.round(b.value))))}<span>{'●'.repeat(Math.max(0, 5 - Math.round(b.value)))}</span></div>
            {b.nickname && <div className="pola-n">von {b.nickname}</div>}
          </figure>
        );
      })}
    </div>
  );
}

function ScreenAvatar({ say, send, enabled, av }: {
  say: SayMsg | null; send: (m: import('@grant/shared').ClientMsg) => void; enabled: boolean;
  av: ReturnType<typeof useAvatarState>;
}) {
  const { mouth } = useGrantVoice(say, send, enabled);
  return <Grant size={600} emotion={av.emotion} mouthOpen={mouth} shutter={av.shutter} slam={av.slam} selfStamp={av.selfStamp} />;
}

