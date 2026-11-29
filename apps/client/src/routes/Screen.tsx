// /screen — the projector view (designed at 1920×1080, scaled to fit).
// G.R.A.N.T. is the star. Lobby: him behind the closed shutter + big QR. During the show he stands
// centre stage; only while a challenge is ACTIVE does the context panel (live face-mesh wall + meter, or the
// bribe gallery) fly in from the right and he glides left to make room. No QR after the show has started.
// Subtitles under him (German + English, toggle "E" / ?en=0).
// Counter-offers only BETWEEN challenges: a big offer card next to him (<form>.offer), stamped ABGELEHNT when
// he grumbles offer.declined, flying out when state.offer is cleared.
//
// Intro choreography (driven by phase + the say beat ids):
//   LOBBY ──start──▶ ALARM (intro.announce: amber beacon, "Störung im Betriebsablauf", soft alarm)
//         ──▶ ENTRANCE (intro.hello: the robot rises alone, LEDs boot, Tirolerhut drops on his head, he grumbles,
//              and while he says "das Amt übernimmt" his office assembles around him)
//         ──▶ MAIN (zoom out, name card + departure chip fly in).
// v4: G.R.A.N.T.'s grumpiness bar only exists in Formular 4 (laugh together): every genuine laugh (room.hits)
// knocks a chunk off it; in the finale it drains to 0 % and disappears. Lachverbot (Formular 1) opens with an
// extra punchy face-mesh panel; Formular 2 (voice) shows a live level tile per phone (VoiceWall).
// A screen that (re)loads mid-show jumps straight to MAIN.
import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  BRIBE_LABELS, FORM_ORDER, FORM_TITLES, PHASE_FORM,
  type Action, type BribeMsg, type FormId, type Phase, type SayMsg, type StampResult, type StateMsg,
} from '@grant/shared';
import { useSocket } from '../net/useSocket';
import Grant, { type HatState, type Power, type RoomState, type Shutter } from '../avatar/Grant';
import { useAvatarState, PHASE_TITLE, useNow, formNo } from '../ui/components';
import { useGrantVoice, primeSpeech } from '../ui/useGrantVoice';
import { fetchInfo, type ServerInfo } from '../ui/api';
import { MeshWall, STATE_COLOR, type MeshStats } from '../ui/MeshWall';
import { VoiceWall, type VoiceStats } from '../ui/VoiceWall';
import { LobbyBubbles } from '../ui/LobbyBubbles';
import * as sfx from '../ui/sfx';
import '../ui/theme.css';
import '../ui/screen.css';

type Stage = 'lobby' | 'alarm' | 'entrance' | 'main';
const STAGE_RANK: Record<Stage, number> = { lobby: 0, alarm: 1, entrance: 2, main: 3 };

/** Timeline (ms after intro.hello arrives). The office assembles during the end of his line. */
const ENT = { boot: 950, hatDrop: 1200, hatLand: 1200 + 750, speak: 2250, roomLead: 2500, roomMin: 1400 };
const VERDICT_MS = 4200;
const ANNOUNCE_DELAY = 1750; // let the soft alarm ring before the announcement
const HUD_FLY_MS = 3200;

const GRANT_SIZE = 780; // rig: 780 × 800 (no sign above the window on the big screen)
const OFFER_OUT_MS = 750;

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
/** "intro.hello.1~3" / mock "intro.hello#3" -> "intro.hello" */
const beatOf = (say: SayMsg | null) => (say ? say.id.replace(/[#~].*$/, '').replace(/\.\d+$/, '') : null);

type OfferCard = { text: string; at: number; declined: boolean; out: boolean };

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
  const [voiceStats, setVoiceStats] = useState<VoiceStats>({ phones: 0, done: 0 });
  const [floaters, setFloaters] = useState<{ id: number; at: number; x: number; g: number }[]>([]);
  const floatId = useRef(0);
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
    setBribes((p) => [m, ...p.filter((b) => b.id !== m.id)].slice(0, 6));
    setFreshBribe(m.id);
    if (unlockedRef.current) sfx.kaching();
  }), [conn.subscribe]);
  useEffect(() => { if (phase === 'LOBBY') setBribes([]); }, [phase]);

  // ---------------------------------------------------------------- intro stage machine
  const sawLobby = useRef(false);
  const introLive = useRef(false);
  const reached = useRef<Stage>('lobby');
  if (st) {
    if (st.phase === 'LOBBY') { sawLobby.current = true; introLive.current = false; reached.current = 'lobby'; }
    else if (st.phase === 'INTRO') { if (sawLobby.current) introLive.current = true; }
    else { sawLobby.current = false; introLive.current = false; }
  }
  // Lines that were already there when a phase began belong to the previous show (back_to_lobby/reset):
  // ignore them for the intro choreography and don't show them as lobby subtitles.
  const lastPhase = useRef<Phase | null>(null);
  const staleSay = useRef<string | null>(null);
  if (st && st.phase !== lastPhase.current) {
    if (st.phase === 'LOBBY' || (st.phase === 'INTRO' && beatOf(conn.say) !== 'intro.announce')) staleSay.current = conn.say?.id ?? null;
    lastPhase.current = st.phase;
  }
  const liveSay = conn.say && conn.say.id !== staleSay.current ? conn.say : null;
  const sayBeat = beatOf(liveSay);
  let stage: Stage;
  if (!st || st.phase === 'LOBBY') stage = 'lobby';
  else if (st.phase === 'INTRO' && introLive.current) {
    if (sayBeat === 'intro.hello') stage = 'entrance';
    else if (sayBeat && sayBeat.startsWith('intro.') && sayBeat !== 'intro.announce') stage = 'main';
    else stage = 'alarm';
    if (STAGE_RANK[reached.current] > STAGE_RANK[stage]) stage = reached.current; // never step back
  } else stage = 'main';
  if (stage !== 'lobby') reached.current = stage;

  const voiceDelay = introLive.current && stage === 'entrance' && sayBeat === 'intro.hello' ? ENT.speak
    : introLive.current && stage === 'alarm' && sayBeat === 'intro.announce' ? ANNOUNCE_DELAY : 0;

  // entrance timeline
  const [ent, setEnt] = useState<{ shutter: Shutter; power: Power; hat: HatState; room: RoomState }>({ shutter: 'down', power: 'off', hat: 'off', room: 'shown' });
  const helloMsRef = useRef(7000);
  if (sayBeat === 'intro.hello' && liveSay) helloMsRef.current = liveSay.durationMs || 7000;
  const [hudFlyAt, setHudFlyAt] = useState(0);
  const prevStage = useRef<Stage>(stage);
  useEffect(() => {
    const from = prevStage.current;
    prevStage.current = stage;
    if (from === stage) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const at = (ms: number, f: () => void) => timers.push(setTimeout(f, ms));
    const snd = (f: () => void) => { if (unlockedRef.current) f(); };
    if (stage === 'alarm') {
      // he slides off (still in his office, shutter closed), then the office is packed away for the entrance
      setEnt({ shutter: 'down', power: 'on', hat: 'on', room: 'shown' });
      snd(sfx.alarmSoft);
      at(950, () => setEnt({ shutter: 'up', power: 'off', hat: 'off', room: 'hidden' }));
    }
    if (stage === 'entrance') {
      // 1) the robot rises alone  2) LEDs boot  3) the hat drops onto his head  4) he grumbles
      // 5) "…das Amt für Gute Laune übernimmt": his office assembles around him
      setEnt({ shutter: 'up', power: 'off', hat: 'off', room: 'hidden' });
      snd(() => sfx.whoosh(0.7, 0.1, 300, 1400));
      at(ENT.boot, () => { setEnt((e) => ({ ...e, power: 'boot' })); snd(sfx.bootBlip); });
      at(ENT.hatDrop, () => { setEnt((e) => ({ ...e, hat: 'dropping' })); snd(() => sfx.whoosh(0.55, 0.12, 2400, 500)); });
      at(ENT.hatLand, () => snd(sfx.hatThud));
      const roomAt = ENT.speak + Math.max(ENT.roomMin, helloMsRef.current - ENT.roomLead);
      at(roomAt, () => { setEnt((e) => ({ ...e, room: 'assembling' })); snd(() => sfx.whoosh(0.45, 0.07, 500, 1800)); });
      [180, 420, 520, 620, 740, 950].forEach((d, i) => at(roomAt + d + 260, () => snd(() => sfx.clack(0.8 + i * 0.12))));
    }
    if (stage === 'main' && from !== 'lobby' && from !== 'main') {
      setHudFlyAt(Date.now());
      snd(() => sfx.whoosh(0.6, 0.09, 300, 2200));
      at(900, () => snd(() => sfx.whoosh(0.9, 0.06, 500, 3000)));
    }
    return () => timers.forEach(clearTimeout);
  }, [stage]);

  const onAction = (a: Action) => {
    if (!unlocked) return;
    if (a === 'gong' && stageRef.current !== 'alarm') sfx.gong(); // the soft alarm replaces the gong in the intro
    if (a === 'fax') sfx.fax();
    if (a === 'shutter_slam') sfx.shutterRattle(true);
    if (a === 'self_stamp') setTimeout(sfx.stampThud, 150);
  };
  const stageRef = useRef(stage);
  stageRef.current = stage;
  const av = useAvatarState(st, conn.say, onAction);

  // ---- sound/fx on state changes
  const prev = useRef<StateMsg | null>(null);
  const [hitAt, setHitAt] = useState(0);
  const [bangAt, setBangAt] = useState(0);
  const [flashAt, setFlashAt] = useState(0);
  const [banner, setBanner] = useState<{ phase: Phase; at: number } | null>(null);
  const [verdict, setVerdict] = useState<{ form: FormId; res: StampResult; at: number } | null>(null);
  useEffect(() => {
    if (!st) return;
    const p = prev.current;
    prev.current = st;
    if (!p) return;
    if (p.phase !== st.phase) {
      if (st.phase !== 'LOBBY' && st.phase !== 'INTRO') setBanner({ phase: st.phase, at: Date.now() });
      if (unlocked && st.phase === 'ARRIVAL') sfx.fanfare();
    }
    for (const f of FORM_ORDER) {
      const res = st.stamps[f];
      if (res && !p.stamps[f]) {
        setVerdict({ form: f, res, at: Date.now() });
        if (unlocked) setTimeout(sfx.verdictSlam, 420);
      }
    }
    const hitsNow = st.room.hits ?? 0, hitsBefore = p.room.hits ?? 0;
    if (st.phase === 'FORM3_SMILE' && hitsNow > hitsBefore) {
      const t = Date.now();
      setHitAt(t);
      const k = Math.min(4, hitsNow - hitsBefore);
      setFloaters((fl) => [
        ...fl.filter((x) => t - x.at < 1600),
        ...Array.from({ length: k }, (_, i) => ({ id: ++floatId.current, at: t + i * 90, x: (Math.random() - 0.5) * 220, g: st.grumpiness })),
      ].slice(-10));
      if (unlocked) sfx.laughHit(0.9 + Math.random() * 0.25);
    }
    // the very first challenge (Lachverbot) opens with a punchy "system online" panel
    if (st.phase === 'FORM2_NO_LAUGH' && st.step === 'ACTIVE' && st.subStep === 'A' && !(p.phase === 'FORM2_NO_LAUGH' && p.step === 'ACTIVE')) {
      setBangAt(Date.now());
      if (unlocked) setTimeout(sfx.systemOn, 350);
    }
    if (st.phase === 'FORM2_NO_LAUGH' && st.room.violations > p.room.violations && Date.now() - flashAt > 700) {
      setFlashAt(Date.now());
      if (unlocked) sfx.buzzer();
    }
  }, [st]); // eslint-disable-line react-hooks/exhaustive-deps

  const now = useNow(250);
  const showBanner = banner && now - banner.at < 2600;
  const hitting = now - hitAt < 420;
  const banging = now - bangAt < 2400;
  const flashing = now - flashAt < 500;
  const flying = now - hudFlyAt < HUD_FLY_MS;

  // ---- counter-offer card: only between challenges (never while a form is ACTIVE)
  const [offerCard, setOfferCard] = useState<OfferCard | null>(null);
  const offerRef = useRef<OfferCard | null>(null);
  offerRef.current = offerCard;
  const offerNow = stage === 'main' && st?.offer && st.step !== 'ACTIVE' && phase !== 'FINALE' && phase !== 'ARRIVAL' ? st.offer : null;
  useEffect(() => {
    if (offerNow) {
      const c = offerRef.current;
      if (c && c.text === offerNow && !c.out) return;
      if (unlockedRef.current) { sfx.whoosh(0.7, 0.09, 260, 1900); setTimeout(() => sfx.clack(1.1), 520); }
      setOfferCard({ text: offerNow, at: Date.now(), declined: false, out: false });
      return;
    }
    const c = offerRef.current;
    if (!c) return;
    if (!c.out) setOfferCard({ ...c, out: true });
    const t = setTimeout(() => setOfferCard((x) => (x?.out ? null : x)), OFFER_OUT_MS);
    return () => clearTimeout(t);
  }, [offerNow]);
  useEffect(() => {
    if (sayBeat !== 'offer.declined') return;
    const c = offerRef.current;
    if (!c || c.declined || c.out) return;
    if (unlockedRef.current) setTimeout(sfx.verdictSlam, 480);
    setOfferCard({ ...c, declined: true });
  }, [liveSay?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const offerOn = !!offerCard && !offerCard.out;

  const unlock = () => {
    sfx.unlockAudio();
    primeSpeech();
    setUnlocked(true);
    document.documentElement.requestFullscreen?.().catch(() => {});
  };

  const g = st?.grumpiness ?? 100;
  // v4: the grumpiness bar only exists for Formular 4 (laugh together) and drains away in the finale
  const bossOn = stage === 'main' && (phase === 'FORM3_SMILE' || (phase === 'FINALE' && g > 0.05));
  const hits = st?.room.hits ?? 0;
  const hitsTarget = st?.room.hitsTarget ?? 0;
  const lobby = stage === 'lobby';
  const curForm = PHASE_FORM[phase];
  // the context panel only flies in while a challenge is actually running
  const panelOn = lobby || (stage === 'main' && !!curForm && st?.step === 'ACTIVE');
  const showVerdict = verdict && stage === 'main' && !offerCard && now - verdict.at < VERDICT_MS;
  const finale = stage === 'main' && (phase === 'FINALE' || phase === 'ARRIVAL');
  const shortUrl = info ? info.joinUrl.replace(/^https?:\/\//, '').replace(/\?mock=1$/, '') : '';
  const r = st?.room;

  // avatar look per stage
  const intro = stage === 'alarm' || stage === 'entrance';
  const grantShutter: Shutter = intro ? ent.shutter : av.shutter;
  const grantPower: Power = intro ? ent.power : 'on';
  const grantHat: HatState = intro ? ent.hat : 'on';
  const grantRoom: RoomState = intro ? ent.room : 'shown';
  const subDelay = voiceDelay ? `${voiceDelay / 1000}s` : undefined;

  return (
    <div className="scr-viewport">
      <div
        className={`scr-stage stage-${stage} ${panelOn ? 'panel-on' : 'panel-off'} ${offerOn ? 'offer-on' : ''} ${flying ? 'hud-fly' : ''} ${bossOn ? 'boss-on' : ''} ${banging && panelOn ? 'panel-bang' : ''}`}
        style={{ transform: `translate(-50%, -50%) scale(${scale})` }}
      >
        <div className="scr-bg" />

        {/* ---------- alarm layer (intro.announce) ---------- */}
        <div className="alarm-layer" aria-hidden={stage !== 'alarm'}>
          <div className="beacon-sweep" />
          <div className="beacon-sweep b2" />
          <div className="beacon-lamp" />
          <div className="alarm-card">
            <div className="ac-k"><span className="ac-dot" />Durchsage · Gleis 1</div>
            <div className="ac-t">Störung im<br />Betriebsablauf</div>
            <div className="ac-row">
              <span className="dep-s">S</span>
              <span className="dep-line">{st?.delay?.line ?? 'S8'}</span>
              <span className="ac-dest">{st?.delay?.destination ?? 'Flughafen München'}</span>
              <span className="ac-late">+{st?.delay?.delayMin ?? 7} min</span>
            </div>
          </div>
        </div>
        <div className="spotlight" />

        {/* ---------- lobby header ---------- */}
        <div className="lobby-head">
          <div className="lh-k">Ihr Schalter bei Verspätungen</div>
          <div className="lh-t">Amt für Gute Laune</div>
          <div className="lh-s">Öffnungszeiten: nur bei Verspätung</div>
        </div>

        {/* ---------- v4: grumpiness bar, Formular 4 only (every genuine laugh = a hit) ---------- */}
        <header className={`scr-top ${bossOn ? 'on' : ''}`} aria-hidden={!bossOn}>
          <div className={`boss ${hitting ? 'hit' : ''}`}>
            <div className="boss-head">
              <span className="boss-name">Grantigkeit des Oberamtsrats</span>
              <span className="boss-pct">{Math.round(g)}<small>%</small></span>
            </div>
            <div className="boss-track">
              <div className="boss-ghost" style={{ width: `${g}%` }} />
              <div className="boss-fill" style={{ width: `${g}%` }} />
              <div className="boss-notches" />
              {hitting && <div className="boss-flash" key={hitAt} />}
            </div>
            {floaters.filter((fl) => now - fl.at < 1500 && now >= fl.at).map((fl) => (
              <div key={fl.id}>
                <span className="boss-chunk" style={{ left: `${fl.g}%`, ['--dx' as string]: `${fl.x * 0.35}px` }} />
                <span className="boss-float" style={{ left: `calc(${fl.g}% + ${fl.x}px)` }}>+1 echtes Lachen</span>
              </div>
            ))}
            {phase === 'FORM3_SMILE' && hitsTarget > 0 && (
              <div className="boss-sub"><b>{Math.min(hits, hitsTarget)}</b> von {hitsTarget} Lachern · jedes echte Lachen zählt</div>
            )}
          </div>
        </header>
        <div className="dep">
          <div className="dep-s">S</div>
          <div className="dep-line">{st?.delay?.line ?? 'S8'}</div>
          <div className="dep-dest">
            <div className="dep-to">{st?.delay?.destination ?? 'Flughafen München'}</div>
            <div className="dep-status">
              {st?.delay
                ? (phase === 'ARRIVAL' ? <span className="dep-ok">fährt ein</span> : <span className="dep-late">+{st.delay.delayMin} min</span>)
                : <span className="dep-ok">planmäßig</span>}
            </div>
          </div>
        </div>

        {/* boss intro card (only while the HUD flies in) */}
        {flying && stage === 'main' && (
          <div className="boss-card" key={hudFlyAt}>
            <div className="bc-k">Zuständiger Sachbearbeiter</div>
            <div className="bc-t">G.R.A.N.T.</div>
            <div className="bc-s">Oberamtsrat · Grantigkeit 100 %</div>
          </div>
        )}

        {/* ---------- G.R.A.N.T. (one element, moved between slot / fullscreen) ---------- */}
        <div className="grant-rig">
          <ScreenAvatar
            say={conn.say} send={conn.send} enabled={unlocked} av={av} delay={voiceDelay}
            shutter={grantShutter} power={grantPower} hat={grantHat} room={grantRoom}
          />
        </div>
        {st?.step === 'ACTIVE' && st.timeLeftMs != null && stage === 'main' && (
          <div className="countdown"><span>{Math.ceil(st.timeLeftMs / 1000)}</span><small>Sek</small></div>
        )}
        {showBanner && banner && stage === 'main' && !showVerdict && (
          <div className="phase-banner" key={banner.at}>
            <div className="pb-kicker">{PHASE_TITLE[banner.phase].kicker}</div>
            <div className="pb-title">{PHASE_TITLE[banner.phase].title}</div>
          </div>
        )}
        {showVerdict && verdict && (
          <div className={`verdict ${verdict.res}`} key={verdict.at}>
            <div className="vd-k">Formular {FORM_ORDER.indexOf(verdict.form) + 1}</div>
            <div className="vd-t">{FORM_TITLES[verdict.form].de}</div>
            <div className="vd-lines"><i /><i /><i /><i /></div>
            <div className="vd-sig">gez. G.R.A.N.T., Oberamtsrat</div>
            <div className="vd-stamp">{verdict.res === 'approved' ? 'GENEHMIGT' : 'ABGELEHNT'}</div>
          </div>
        )}
        {finale && (
          <div className="friends-line">
            <div className="fl-n">{r?.players ?? 0}</div>
            <div className="fl-t">neue Bekanntschaften<small>Laune im Wartebereich: wiederhergestellt</small></div>
          </div>
        )}

        {/* ---------- right: lobby join card OR one context panel ---------- */}
        <aside className="scr-right">
          {lobby ? (
            <div className="join-big">
              <div className="jb-kicker">Verspätung? Das Amt kümmert sich.</div>
              <div className="jb-title">Scannen &amp; mitmachen</div>
              <div className="jb-qr">{qr ? <img src={qr} alt="QR-Code zum Mitmachen" /> : <div className="qr-ph" />}</div>
              <div className="jb-url">{shortUrl}</div>
              <div className="jb-count"><b>{r?.players ?? 0}</b> Antragsteller im Wartebereich</div>
              <div className="jb-wait">
                <div className="jbw-k">Wartebereich</div>
                <LobbyBubbles roster={st?.roster ?? []} total={st?.room.players ?? 0} sound={unlocked} />
              </div>
            </div>
          ) : phase === 'FORM1_SUFFERING' ? (
            <Panel kicker={`Formular ${formNo('form1')} · Leidensnachweis · Live-Pegel`} title="Beschwerdestelle" live>
              <div className="mesh-box voice-box">
                <VoiceWall subscribe={conn.subscribe} onStats={setVoiceStats} max={24} />
              </div>
              <Meter
                label="Dokumentiertes Leid" value={r?.suffering ?? 0} color="#ff9a2e"
                right={<><b>{voiceStats.phones ? voiceStats.done : Math.round((r?.suffering ?? 0) * (r?.active ?? 0))}</b> von {Math.max(r?.active ?? 0, voiceStats.phones)} Beschwerden aufgenommen</>}
              />
              <TechHud items={[`${voiceStats.phones} Handys live · Web Audio`, 'On-Device-Audioanalyse', '0 Audio übertragen']} />
            </Panel>
          ) : phase === 'FORM_BRIBE' ? (
            <Panel kicker={`Formular ${formNo('bribe')} · Beweismittel`} title="Bestechungsversuche" live>
              <Gallery items={bribes} fresh={freshBribe} colorOf={(nick) => st?.roster?.find((p) => p.nickname === nick)?.color} />
              <Meter
                label="Bestechungsvolumen" value={r?.bribeValue ?? st?.progress ?? 0} color="#ffcf3a"
                right={<><b>{r?.bribes ?? bribes.length}</b> Geschenke erkannt</>}
              />
              <TechHud items={['KI-Gutachter läuft auf jedem Handy', `${BRIBE_LABELS.length} Kategorien · Zero-Shot`, 'Server rechnet nichts']} />
            </Panel>
          ) : (
            <Panel kicker={meshKicker(phase)} title={meshTitle(phase)} live>
              <div className="mesh-box">
                <MeshWall subscribe={conn.subscribe} onStats={setMeshStats} max={20} forceState={phase === 'FINALE' || phase === 'ARRIVAL' ? 'ECHT' : null} />
                {meshStats.faces === 0 && <div className="mesh-empty">Warte auf Gesichter …<small>Kamera am Handy freigeben</small></div>}
                {banging && phase === 'FORM2_NO_LAUGH' && (
                  <div className="bang-overlay" key={bangAt}>
                    <div className="bang-k">Gesichtserkennung</div>
                    <div className="bang-t">Aktiv</div>
                    <div className="bang-s">478 Punkte pro Gesicht · live · auf jedem Handy</div>
                  </div>
                )}
              </div>
              <PhaseMeter st={st} flashing={flashing} />
              <TechHud items={[
                `${meshStats.faces} Gesichter live · MediaPipe`,
                `${Math.round(meshStats.faces * 478 * 12).toLocaleString('de-DE')} Landmarks/s`,
                '0 Bilder übertragen',
              ]} />
            </Panel>
          )}
        </aside>

        {/* ---------- counter-offer: big card between challenges only ---------- */}
        {offerCard && <OfferCardView card={offerCard} />}

        {/* ---------- subtitles ---------- */}
        <footer className="scr-sub">
          {liveSay ? (
            <div className={`sub-line ${st?.speaking ? '' : 'dim'}`} key={liveSay.id} style={subDelay ? { animationDelay: subDelay } : undefined}>
              <span className="sub-text">{liveSay.text}</span>
              {showEn && liveSay.textEn && <span className="sub-en">{liveSay.textEn}</span>}
            </div>
          ) : (
            <div className="sub-idle">{lobby ? 'Der Schalter öffnet bei Verspätung. Bitte Nummer ziehen.' : '…'}</div>
          )}
        </footer>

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
    case 'FORM1_SUFFERING': return `Formular ${formNo('form1')} · Leidensnachweis`;
    case 'FORM2_NO_LAUGH': return `Formular ${formNo('form2')} · §12 Lachverbot`;
    case 'FORM3_SMILE': return `Formular ${formNo('form3')} · Lächelpflicht`;
    case 'FINALE': case 'ARRIVAL': return 'Abschlussbericht';
    default: return 'Wartebereich';
  }
}
function meshTitle(p: Phase) {
  switch (p) {
    case 'FORM1_SUFFERING': return 'Grantigkeitsprüfung';
    case 'FORM2_NO_LAUGH': return 'Lachüberwachung';
    case 'FORM3_SMILE': return 'Gemeinsam lachen';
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
    const target = r.hitsTarget ?? 0;
    const hits = Math.min(r.hits ?? 0, target || Infinity);
    return <Meter label="Echte Lacher" value={target ? hits / target : (r.active ? r.echt / r.active : 0)} color={STATE_COLOR.ECHT}
      right={<><b className="echt">{hits}</b>{target ? <> von {target} Lachern</> : ' Lacher'} · <span className="echt-now">{r.echt} {r.echt === 1 ? 'lacht' : 'lachen'} gerade</span></>} />;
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

function Gallery({ items, fresh, colorOf }: { items: BribeMsg[]; fresh: string | null; colorOf: (nickname?: string) => string | undefined }) {
  if (!items.length) {
    return <div className="gallery empty"><div className="mesh-empty">Noch keine Bestechung eingegangen …<small>Zeichnet auf euren Handys!</small></div></div>;
  }
  return (
    <div className="gallery">
      {items.map((b) => {
        const rot = ((hash(b.id) % 9) - 4) * 0.5;
        return (
          <figure key={b.id} className={`pola ${fresh === b.id ? 'fresh' : ''}`} style={{ ['--rot' as string]: `${rot}deg` }}>
            <img src={b.png} alt={labelDe(b.label)} />
            <figcaption>
              <span className="pola-l">{labelDe(b.label)}</span>
              <span className="pola-c">{Math.round(b.confidence * 100)} %</span>
            </figcaption>
            <div className="pola-v">{'●'.repeat(Math.max(0, Math.min(5, Math.round(b.value))))}<span>{'●'.repeat(Math.max(0, 5 - Math.round(b.value)))}</span></div>
            {(() => { const col = colorOf(b.nickname); return col ? <span className="pola-chip" style={{ background: col }} aria-hidden /> : null; })()}
          </figure>
        );
      })}
    </div>
  );
}

const OFFER_PREFIX = /^\s*(Gegenangebot|Neues Angebot|Letztes Angebot|Revidiertes Gegenangebot|Finales Angebot|Mein letztes Angebot)\s*:\s*/i;
function offerIcon(t: string) {
  if (/scooter|roller/i.test(t)) return '🛴';
  if (/schienenersatz|bus\b/i.test(t)) return '🚌';
  if (/tretboot|boot/i.test(t)) return '🚣';
  if (/rikscha/i.test(t)) return '🛺';
  if (/taxi/i.test(t)) return '🚕';
  if (/fahrrad|rad\b/i.test(t)) return '🚲';
  return '📄';
}
function OfferCardView({ card }: { card: OfferCard }) {
  const m = card.text.match(OFFER_PREFIX);
  const kicker = m ? m[1] : 'Gegenangebot';
  const rest = (m ? card.text.slice(m[0].length) : card.text).trim();
  const parts = rest.split(/(?<=[.!?…])\s+/);
  const head0 = (parts[0] ?? rest).replace(/[.!]$/, '');
  // non-breaking hyphens so 'E-Scooter' never splits as 'E- / Scooter'
  const head = (head0.charAt(0).toUpperCase() + head0.slice(1)).replace(/-/g, '\u2011');
  const sub = parts.slice(1).join(' ');
  const longest = Math.max(...head.split(/\s+/).map((w) => w.length), 6);
  const fontSize = Math.max(54, Math.min(104, Math.floor(860 / (longest * 0.74))));
  return (
    <div className={`offer-card ${card.declined ? 'declined' : ''} ${card.out ? 'out' : ''}`} key={card.at}>
      <div className="oc-top">
        <span className="oc-k">{kicker}</span>
        <span className="oc-az">Az. GL-{String(Math.abs(hash(card.text)) % 9000 + 1000)}/26</span>
      </div>
      <div className="oc-body">
        <div className="oc-icon" aria-hidden>{offerIcon(rest)}</div>
        <div className="oc-text">
          <div className="oc-t" style={{ fontSize }}>{head}</div>
          {sub && <div className="oc-s">{sub}</div>}
        </div>
      </div>
      <div className="oc-fine">Gültig bis auf Widerruf · nicht übertragbar · gez. G.R.A.N.T., Oberamtsrat</div>
      <div className="oc-stamp">ABGELEHNT</div>
    </div>
  );
}

function ScreenAvatar({ say, send, enabled, av, delay, shutter, power, hat, room }: {
  say: SayMsg | null; send: (m: import('@grant/shared').ClientMsg) => void; enabled: boolean;
  av: ReturnType<typeof useAvatarState>; delay: number; shutter: Shutter; power: Power; hat: HatState; room: RoomState;
}) {
  const { mouth } = useGrantVoice(say, send, enabled, delay);
  return <Grant size={GRANT_SIZE} sign={false} emotion={power === 'off' ? 'neutral' : av.emotion} mouthOpen={mouth} shutter={shutter} slam={av.slam} selfStamp={av.selfStamp} power={power} hat={hat} room={room} />;
}

