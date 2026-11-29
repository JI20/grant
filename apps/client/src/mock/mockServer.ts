// In-browser fake game server (`?mock=1`), v4 lineup:
// LOBBY → INTRO → FORM2 (Formular 1: no laughing, face mesh) → FORM1 (Formular 2: complain out loud, mic levels)
// → FORM_BRIBE (3: draw a bribe) → FORM3 (4: laugh together; only here grumpiness drops, one hit per laugh)
// → FINALE → ARRIVAL. Offers + offer.declined after every result.
// Uses the real (German) script lines from apps/server/script/script.json, streams synthetic face meshes
// and fake bribe drawings to screens, and answers phone drawings with fake CLIP verdicts.
// Each tab runs its own instance. `?speed=4` = faster timers, `?autostart=0` = stay in the lobby,
// `?phase=FORM_BRIBE&step=ACTIVE` = jump straight to a phase/step (design + testing).
import {
  BRIBE_LABELS, DEFAULT_THRESHOLDS, MESH_HZ, SLICES, SMILE_HITS_PER_PLAYER, SMILE_HIT_DEBOUNCE_MS,
  type Action, type ClientMsg, type Emotion, type FaceState, type FormId, type MeshFace, type Phase,
  type RoomStats, type SayMsg, type ServerMsg, type StampResult, type StateMsg, type Step, type SubStep,
  type Thresholds,
} from '@grant/shared';
import type { SocketLike } from '../net/useSocket';
import scriptJson from '../../../server/script/script.json';
import { synthFace } from './synthFace';
import { FAKE_LABELS, fakeDrawing } from './fakeDrawings';

type Line = { text: string; en?: string; emotion: Emotion; actions?: Action[] };
type RawLine = { beat: string; id: string; text: string; en?: string; emotion: Emotion; actions?: Action[] };

// German fallbacks for beats the script might not have (yet).
const FALLBACK: Record<string, Line> = {
  'intro.announce': { text: 'Sehr geehrte Fahrgäste. Wegen einer Störung im Betriebsablauf verspätet sich die S8 zum Flughafen um sieben Minuten.', en: 'Dear passengers. Due to an operational disruption, the S8 to the airport is delayed by seven minutes.', emotion: 'neutral', actions: ['gong'] },
  'intro.hello': { text: 'Amt für Gute Laune, Abteilung Ersatzzüge. Oberamtsrat G.R.A.N.T. am Apparat.', en: 'Office of Good Mood, replacement trains. Senior Official G.R.A.N.T. speaking.', emotion: 'neutral' },
  'intro.authority': { text: 'Ich könnte Ihnen einen Ersatzzug schicken. Ich habe nicht vor, das zu tun.', en: 'I could send you a replacement train. I have no intention of doing so.', emotion: 'smug' },
  'intro.obliged': { text: 'Leider verpflichtet mich Paragraf eins, Anträge anzunehmen. Vier Formulare. Bringen wir es hinter uns.', en: 'Sadly, paragraph one obliges me to accept applications. Four forms. Let’s get it over with.', emotion: 'annoyed', actions: ['fax'] },
  'form1.instruct': { text: 'Formular zwei: Leidensnachweis. Ersatzzüge gibt es nur für Leidende. Beschweren Sie sich. Laut. Über alles.', en: 'Form two: proof of suffering. Replacement trains are for the suffering only. Complain. Loudly. About everything.', emotion: 'annoyed' },
  'form1.go': { text: 'Beschweren Sie sich. Jetzt.', en: 'Complain. Now.', emotion: 'neutral' },
  'form1.success': { text: 'Na gut. Leid dokumentiert. Formular zwei: genehmigt.', en: 'Fine. Suffering documented. Form two: approved.', emotion: 'annoyed', actions: ['stamp_approved'] },
  'form1.offer': { text: 'Gegenangebot: ein E-Scooter. Für alle. Abwechselnd.', en: 'Counter-offer: one e-scooter. For all of you. Take turns.', emotion: 'smug' },
  'bribe.instruct': { text: 'Formular drei: Bestechung. Selbstverständlich verboten. Zeichnen Sie trotzdem, was mich umstimmen könnte.', en: 'Form three: bribery. Strictly forbidden, of course. Draw what might change my mind anyway.', emotion: 'suspicious' },
  'bribe.go': { text: 'Zeichnen. Ich schaue weg.', en: 'Draw. I am looking away.', emotion: 'neutral' },
  'bribe.react.beer': { text: 'Eine Maß. Das ist… Beweismittel. Ich beschlagnahme das.', en: 'A litre of beer. That is… evidence. Confiscated.', emotion: 'cracking' },
  'bribe.react.pretzel': { text: 'Eine Brezn. Ich nehme sie. Nur zur Prüfung.', en: 'A pretzel. I’ll take it. For inspection only.', emotion: 'cracking' },
  'bribe.react.heart': { text: 'Ein Herz. Unangemessen. Abgeheftet.', en: 'A heart. Inappropriate. Filed.', emotion: 'suspicious' },
  'bribe.success': { text: 'Ich habe nichts gesehen. Formular drei: genehmigt.', en: 'I saw nothing. Form three: approved.', emotion: 'smug', actions: ['stamp_approved'] },
  'bribe.offer': { text: 'Neues Angebot: Schienenersatzverkehr. Kommt in vierzig Minuten. Vielleicht.', en: 'New offer: a rail replacement bus. Arrives in forty minutes. Maybe.', emotion: 'smug' },
  'form2.instruct': { text: 'Formular eins. Paragraf zwölf: Wer lacht, leidet nicht. Lachen im Amt ist verboten. Schauen Sie aufs Handy.', en: 'Form one. Paragraph twelve: laughing is prohibited. Look at your phone. Straight face.', emotion: 'suspicious' },
  'form2.joke1': { text: 'Warum ist der Beamte nicht über die Straße gegangen? Nicht zuständig.', en: 'Why didn’t the civil servant cross the road? Not his department.', emotion: 'neutral' },
  'form2.joke2': { text: 'Klopf klopf. Wer ist da? Ziehen Sie eine Nummer.', en: 'Knock knock. Who’s there? Please take a number.', emotion: 'neutral' },
  'form2.joke3': { text: 'Ich habe einmal einen Antrag in unter einer Woche bearbeitet. Es gab ein Disziplinarverfahren.', en: 'I once processed an application in under a week. There was a disciplinary hearing.', emotion: 'neutral' },
  'form2.stepB': { text: 'Jetzt schauen Sie Ihren Nachbarn an. Augenkontakt. Nicht lachen.', en: 'Now look at your neighbour. Eye contact. Do not laugh.', emotion: 'suspicious' },
  'form2.fail': { text: 'Wie erwartet. Verstöße überall. Formular eins: abgelehnt.', en: 'As expected. Violations everywhere. Form one: rejected.', emotion: 'smug', actions: ['stamp_rejected'] },
  'form2.aside': { text: 'Mehrere von Ihnen haben gemeinsam gelacht. Irrelevant. Meine Laune ist unverändert.', en: 'Several of you laughed together. Irrelevant. My mood is unaffected.', emotion: 'cracking' },
  'form2.offer': { text: 'Letztes Angebot: eine Rikscha. Der Fahrer ist mein Cousin.', en: 'Final offer: a rickshaw. The driver is my cousin.', emotion: 'smug' },
  'form3.instruct': { text: 'Letztes Formular. Meine Grantigkeit liegt bei hundert Prozent. Jedes echte Lachen drückt sie. Gemeinsam.', en: 'Final form. My grumpiness is at one hundred percent. Every genuine laugh knocks it down. Together.', emotion: 'suspicious' },
  'form3.go': { text: 'Lachen. Das ist eine Anordnung.', en: 'Laugh. That is an order.', emotion: 'annoyed' },
  'form3.offer': { text: 'Ein Tretboot. Auf der Isar. Mein letztes Wort.', en: 'A pedal boat. On the Isar. My final word.', emotion: 'smug' },
  'offer.declined': { text: 'Nicht? Sie lehnen ab? Ärgerlich. Sehr ärgerlich.', en: 'No? You decline? Annoying. Very annoying.', emotion: 'annoyed' },
  'form3.success': { text: 'Na gut. Formular vier: genehmigt.', en: 'Fine. Form four: approved.', emotion: 'annoyed', actions: ['stamp_approved'] },
  'finale.detector': { text: 'Moment. Das System hat ein echtes Lächeln erkannt… am Schalter.', en: 'One moment. The system detected a genuine smile… at the counter.', emotion: 'cracking' },
  'finale.malfunction': { text: 'Das ist eine Fehlfunktion.', en: 'That is a malfunction.', emotion: 'annoyed', actions: ['self_stamp'] },
  'finale.confession': { text: 'Gut. Sie haben gewonnen. Es gibt keinen Ersatzzug. Es gab nie einen.', en: 'Fine. You win. There is no replacement train. There never was.', emotion: 'cracking', actions: ['fax'] },
  'finale.friends': { text: 'Aber schauen Sie sich um. Vor sieben Minuten waren Sie Fremde.', en: 'But look around. Seven minutes ago you were strangers.', emotion: 'smiling' },
  'finale.delete': { text: 'Dieses Lächeln war nicht genehmigt. Es wird gelöscht.', en: 'This smile was not authorised. It will be deleted.', emotion: 'smiling' },
  'arrival.train': { text: 'Die S8 zum Flughafen fährt ein. Wie versprochen: Ihr Zug. …Gut, es ist derselbe. Aber trotzdem.', en: 'The S8 to the airport is arriving. As promised: your train. …Okay, the same one. But still.', emotion: 'smiling' },
  'canned.player_joined': { text: 'Noch ein Antragsteller. Wunderbar.', en: 'Another applicant. Wonderful.', emotion: 'annoyed' },
  'canned.fake_smile': { text: 'Dieses Lächeln käme nicht mal durch die Kfz-Zulassungsstelle.', en: 'That smile wouldn’t pass at the vehicle registration office.', emotion: 'suspicious', actions: ['shutter_slam'] },
};

// Real script lines win over fallbacks once they are German (have `en`); first variant per beat.
const L: Record<string, Line> = { ...FALLBACK };
const fromScript = new Set<string>();
for (const l of scriptJson as unknown as RawLine[]) {
  if (!l || typeof l.beat !== 'string' || typeof l.text !== 'string' || fromScript.has(l.beat)) continue;
  const german = typeof l.en === 'string' && l.en.length > 0;
  if (!german && l.beat in FALLBACK) continue; // old English script: keep German fallback
  fromScript.add(l.beat);
  L[l.beat] = { text: l.text, en: l.en ?? FALLBACK[l.beat]?.en, emotion: l.emotion, actions: l.actions ?? [] };
}
export const MOCK_BEATS = Object.keys(L);

interface Seg {
  phase: Phase; step: Step; subStep: SubStep;
  beats?: string[];
  activeMs?: number;
  jokes?: string[];          // spread over ACTIVE
  stamp?: [FormId, StampResult];
  prog?: [number, number];   // progress range during ACTIVE
  hold?: number;             // ms to hold after beats (no active)
}

const SEQ: Seg[] = [
  { phase: 'LOBBY', step: null, subStep: null },
  { phase: 'INTRO', step: null, subStep: null, beats: ['intro.announce', 'intro.hello', 'intro.colleagues', 'intro.authority', 'intro.obliged'] },
  { phase: 'FORM2_NO_LAUGH', step: 'INSTRUCT', subStep: 'A', beats: ['form2.instruct'] },
  { phase: 'FORM2_NO_LAUGH', step: 'ACTIVE', subStep: 'A', activeMs: 14000, prog: [0, 0.6], jokes: ['form2.joke1', 'form2.joke2', 'form2.joke3'] },
  { phase: 'FORM2_NO_LAUGH', step: 'INSTRUCT', subStep: 'B', beats: ['form2.stepB'] },
  { phase: 'FORM2_NO_LAUGH', step: 'ACTIVE', subStep: 'B', activeMs: 8000, prog: [0.6, 1] },
  { phase: 'FORM2_NO_LAUGH', step: 'RESULT', subStep: 'B', beats: ['form2.fail', 'form2.aside', 'form2.offer', 'offer.declined'], stamp: ['form2', 'rejected'] },
  { phase: 'FORM1_SUFFERING', step: 'INSTRUCT', subStep: 'A', beats: ['form1.instruct', 'form1.go'] },
  { phase: 'FORM1_SUFFERING', step: 'ACTIVE', subStep: 'A', activeMs: 10000, prog: [0, 1] },
  { phase: 'FORM1_SUFFERING', step: 'RESULT', subStep: 'A', beats: ['form1.success', 'form1.offer', 'offer.declined'], stamp: ['form1', 'approved'] },
  { phase: 'FORM_BRIBE', step: 'INSTRUCT', subStep: null, beats: ['bribe.instruct', 'bribe.go'] },
  { phase: 'FORM_BRIBE', step: 'ACTIVE', subStep: null, activeMs: 25000, prog: [0, 1] },
  { phase: 'FORM_BRIBE', step: 'RESULT', subStep: null, beats: ['bribe.success', 'bribe.offer', 'offer.declined'], stamp: ['bribe', 'approved'] },
  { phase: 'FORM3_SMILE', step: 'INSTRUCT', subStep: null, beats: ['form3.instruct', 'form3.go'] },
  { phase: 'FORM3_SMILE', step: 'ACTIVE', subStep: null, activeMs: 30000, prog: [0, 1] },
  { phase: 'FORM3_SMILE', step: 'RESULT', subStep: null, beats: ['form3.success', 'form3.offer', 'offer.declined'], stamp: ['form3', 'approved'] },
  { phase: 'FINALE', step: null, subStep: null, beats: ['finale.detector', 'finale.malfunction', 'finale.confession', 'finale.friends', 'finale.delete'] },
  { phase: 'ARRIVAL', step: null, subStep: null, beats: ['arrival.train'], hold: 25000 },
];

const sliceOf = (p: Phase): readonly [number, number] | null =>
  p === 'FORM1_SUFFERING' ? SLICES.form1 : p === 'FORM_BRIBE' ? SLICES.bribe : p === 'FORM2_NO_LAUGH' ? SLICES.form2
    : p === 'FORM3_SMILE' ? SLICES.form3 : p === 'FINALE' ? SLICES.finale : null;
const formOf = (p: Phase): FormId | null =>
  p === 'FORM1_SUFFERING' ? 'form1' : p === 'FORM_BRIBE' ? 'bribe' : p === 'FORM2_NO_LAUGH' ? 'form2' : p === 'FORM3_SMILE' ? 'form3' : null;

const words = (t: string) => t.split(/\s+/).filter(Boolean).length;
const NAMES = ['Vroni', 'Sepp', 'Resi', 'Maxi', 'Lena', 'Toni', 'Kathi', 'Ali', 'Mia', 'Basti', 'Hias', 'Zenzi', 'Ben', 'Anna', 'Luis', 'Emre', 'Lukas', 'Sophie', 'Leo', 'Nina', 'Felix', 'Marta', 'Yusuf', 'Paula'];
// v5: same palette the server uses for player colours
const PALETTE = [
  '#ff5a5f', '#ffb020', '#ffe14d', '#7ee05a', '#2fd3a0', '#35c8ff', '#5b8cff', '#a77bff',
  '#ff6fcf', '#ff8a3d', '#c4f04a', '#4ff0e0', '#8fb4ff', '#d98cff', '#ff9eb3', '#f2f2f2',
];
const mockNick = (k: number) => `${NAMES[k % NAMES.length]}${k >= NAMES.length ? Math.floor(k / NAMES.length) + 1 : ''}`;
const mockColor = (k: number) => PALETTE[(k * 7) % PALETTE.length];

interface MockFace { id: string; nickname: string; seed: number; state: FaceState; grumpy: number; noCam: boolean; level: number; pts: number; done: boolean; hits: number; lastHit: number; laughUntil: number }

export function createMockSocket(): SocketLike {
  const qs = new URLSearchParams(location.search);
  const auto = qs.get('autostart') !== '0';
  const speed = Math.max(0.25, Number(qs.get('speed') ?? 1) || 1);
  let role: string = 'player';
  let seg = 0;
  let segStart = Date.now();
  let beatIdx = 0;
  let current: SayMsg | null = null;
  let sayTimer: ReturnType<typeof setTimeout> | undefined;
  let lobbyTimer: ReturnType<typeof setTimeout> | undefined;
  let n = 0;
  let thresholds: Thresholds = { ...DEFAULT_THRESHOLDS };
  let improv = false;
  let progress = 0;
  let grumpiness = 100;
  let offer: string | null = null;
  let stamps: StateMsg['stamps'] = {};
  let delay: StateMsg['delay'] = null;
  let jokesPlayed = 0;
  let lastBribeAt = 0;
  let lastReactAt = 0;
  let pendingDone: (() => void) | null = null;
  const faces: MockFace[] = [];
  const room: RoomStats = { players: 0, active: 0, echt: 0, fake: 0, laughing: 0, violations: 0, suffering: 0, grumpy: 0, bribes: 0, bribeValue: 0, meshes: 0, hits: 0, hitsTarget: 0 };
  const VOICE_TARGET = 2;
  let lastTick = Date.now();

  const emit = (m: ServerMsg) => { if (s.readyState === 1) s.onmessage?.({ data: JSON.stringify(m) }); };

  const state = (): StateMsg => {
    const g = SEQ[seg];
    const left = g.activeMs ? Math.max(0, g.activeMs - (Date.now() - segStart) * speed) : null;
    return {
      type: 'state', serverTime: Date.now(), phase: g.phase, step: g.step, subStep: g.subStep,
      grumpiness, progress, timeLeftMs: left, speaking: !!current, room: { ...room },
      stamps: { ...stamps }, delay, improv, offer,
      roster: Array.from({ length: Math.min(room.players, 60) }, (_, k) => ({ id: `mock-${k}`, nickname: mockNick(k), color: mockColor(k) })),
    };
  };

  const say = (beat: string, onDone?: () => void) => {
    const l = L[beat];
    if (!l) { onDone?.(); return; }
    const durationMs = Math.max(1200, words(l.text) * 380);
    current = {
      type: 'say', id: `${beat}#${++n}`, kind: beat.startsWith('canned') ? 'canned' : 'scripted',
      text: l.text, textEn: l.en, emotion: l.emotion, actions: l.actions ?? [], durationMs,
    };
    if (/\.offer$/.test(beat)) offer = l.text;
    for (const a of current.actions) {
      if (a === 'stamp_approved' || a === 'stamp_rejected') {
        const g = SEQ[seg];
        if (g.stamp) stamps = { ...stamps, [g.stamp[0]]: g.stamp[1] };
      }
    }
    emit(current);
    emit(state());
    const id = current.id;
    if (sayTimer) clearTimeout(sayTimer);
    pendingDone = () => { if (current?.id === id) { current = null; if (beat === 'offer.declined') offer = null; emit(state()); onDone?.(); } };
    // screens report say.done; others just wait for the estimate
    sayTimer = setTimeout(() => pendingDone?.(), role === 'screen' ? durationMs + 6000 : (durationMs + 700) / speed);
  };

  const enter = (i: number) => {
    seg = Math.max(0, Math.min(SEQ.length - 1, i));
    segStart = Date.now();
    beatIdx = 0; jokesPlayed = 0;
    const g = SEQ[seg];
    if (g.phase === 'LOBBY') {
      stamps = {}; offer = null; delay = null; grumpiness = 100; progress = 0;
      room.violations = 0; room.bribes = 0; room.bribeValue = 0; room.hits = 0; room.hitsTarget = 0; room.suffering = 0;
      if (lobbyTimer) clearTimeout(lobbyTimer);
      if (auto && role !== 'console') lobbyTimer = setTimeout(() => startDelay(), 9000 / speed);
    }
    if (g.phase === 'INTRO' && !delay) {
      delay = { line: 'S8', destination: 'Flughafen', delayMin: 7, arrivalEta: new Date(Date.now() + 7 * 60000).toISOString() };
    }
    if (g.step === 'INSTRUCT' || g.step === 'ACTIVE' || g.phase === 'FINALE') offer = null; // offers only between challenges
    if (g.step === 'INSTRUCT' && g.subStep !== 'B') {
      progress = 0; room.violations = 0; room.hits = 0; room.suffering = 0;
      for (const f of faces) { f.pts = 0; f.done = false; f.hits = 0; f.level = 0; f.laughUntil = 0; }
    }
    if (g.step === 'ACTIVE' && g.prog) progress = g.prog[0];
    emit(state());
    runBeats();
  };

  const runBeats = () => {
    const g = SEQ[seg];
    const myseg = seg;
    if (g.beats && beatIdx < g.beats.length) {
      const b = g.beats[beatIdx++];
      say(b, () => { if (seg === myseg) runBeats(); });
      return;
    }
    if (g.activeMs) return; // ticker advances
    if (g.phase === 'LOBBY') return;
    if (g.hold) { sayTimer = setTimeout(() => { if (seg === myseg) enter(0); }, g.hold / speed); return; }
    enter(seg + 1);
  };

  const startDelay = () => { if (SEQ[seg].phase === 'LOBBY') enter(1); };

  // ---- faces: one synthetic face per (visible) player
  const syncFaces = () => {
    const want = Math.min(room.players, 24);
    while (faces.length < want) {
      const k = faces.length;
      faces.push({ id: `mock-${k}`, nickname: mockNick(k), seed: Math.random() * 1000, state: 'neutral', grumpy: 0, noCam: k % 6 === 5, level: 0, pts: 0, done: false, hits: 0, lastHit: 0, laughUntil: 0 });
    }
    faces.length = want;
  };

  const meshFrame = (): MeshFace[] => {
    const g = SEQ[seg];
    const t = Date.now() / 1000;
    return faces.map((f, i) => {
      const w = (k: number) => Math.sin(t * (0.7 + (f.seed % 7) * 0.13) + f.seed * k);
      let smile = 0.1 * w(1), open = 0.05 + 0.05 * Math.max(0, w(2)), brow = 0.1 * w(3);
      let st: FaceState = 'neutral', grumpy = 0;
      const active = g.step === 'ACTIVE';
      if (g.phase === 'FORM1_SUFFERING' && active) {
        // complaining: mouth moving with the level, a bit grumpy
        open = 0.1 + 0.5 * f.level; brow = -0.4 * f.level; smile = -0.3;
      } else if (g.phase === 'FORM2_NO_LAUGH' && active) {
        const laughing = (i + Math.floor(t * 0.7)) % (g.subStep === 'B' ? 3 : 7) === 0;
        if (laughing) { smile = 0.9; open = 0.6 + 0.3 * Math.abs(w(5)); brow = 0.4; st = 'laughing'; }
      } else if (g.phase === 'FORM3_SMILE' && (active || g.step === 'RESULT')) {
        if (Date.now() < f.laughUntil) { smile = 0.95; open = 0.45 + 0.25 * Math.abs(w(5)); brow = 0.3; st = 'ECHT'; }
        else if (i % 5 === 1) { smile = 0.55; st = 'FAKE'; }
        else { smile = 0.3; }
      } else if (g.phase === 'FINALE' || g.phase === 'ARRIVAL') {
        smile = 0.7; st = 'ECHT';
      }
      f.state = st; f.grumpy = grumpy;
      const blink = (t * 1.3 + f.seed) % 4 < 0.15 ? 1 : 0;
      const voice = g.phase === 'FORM1_SUFFERING';
      return {
        id: f.id, nickname: f.nickname, color: mockColor(i), state: st, grumpy,
        pts: f.noCam ? [] : synthFace({ tilt: 0.12 * w(6), smile, open, brow, blink, look: w(7), squash: 0.94 + (f.seed % 10) / 80 }),
        ...(voice ? { level: f.level, done: f.done } : {}),
        ...(g.phase === 'FORM3_SMILE' ? { hits: f.hits } : {}),
      };
    });
  };

  // ---- bribes
  const fakeBribe = () => {
    const label = FAKE_LABELS[Math.floor(Math.random() * FAKE_LABELS.length)];
    const def = BRIBE_LABELS.find((b) => b.id === label);
    const confidence = 0.55 + Math.random() * 0.42;
    const value = def?.value ?? 1;
    room.bribes = (room.bribes ?? 0) + 1;
    room.bribeValue = Math.min(1, (room.bribeValue ?? 0) + value / Math.max(8, room.players * 1.5));
    emit({
      type: 'bribe', id: `bribe-${++n}`, nickname: mockNick(Math.floor(Math.random() * Math.max(1, Math.min(room.players, 24)))),
      png: fakeDrawing(label), label, confidence, value,
    });
    const react = `bribe.react.${label}`;
    if (!current && L[react] && Date.now() - lastReactAt > 7000) { lastReactAt = Date.now(); say(react); }
  };

  const tick = () => {
    const g = SEQ[seg];
    const now = Date.now();
    if (room.players < 42 && Math.random() < (g.phase === 'LOBBY' ? 0.25 : 0.04)) room.players += 1;
    room.active = Math.max(0, room.players - Math.floor(Math.random() * 3));
    syncFaces();
    room.meshes = faces.length;
    const sl = sliceOf(g.phase);
    if (g.step === 'ACTIVE' && g.activeMs && g.prog) {
      const f = Math.min(1, ((now - segStart) * speed) / g.activeMs);
      const ramp = g.prog[0] + (g.prog[1] - g.prog[0]) * (f * f * 0.5 + f * 0.5);
      // voice/smile: measured progress, the time ramp only as a (squared) floor like the real engine
      progress = g.phase === 'FORM1_SUFFERING' || g.phase === 'FORM3_SMILE' ? Math.max(progress, f * f) : Math.max(progress, ramp);
      if (g.phase === 'FORM1_SUFFERING') {
        const dt = Math.min(0.5, (now - lastTick) / 1000) * speed;
        const tt = now / 1000;
        for (const [i, x] of faces.entries()) {
          // speech-like bursts; shy phones (every 7th) barely talk
          const shy = i % 7 === 3;
          const env = Math.max(0, Math.sin(tt * (1.7 + (x.seed % 5) * 0.21) + x.seed) * 0.6 + Math.sin(tt * 5.3 + x.seed * 2) * 0.35);
          x.level = x.done ? Math.max(0, x.level * 0.7) : Math.min(1, (shy ? 0.25 : 1) * env * (0.55 + 0.45 * Math.random()));
          x.pts += Math.max(0, x.level - 0.08) * dt;
          if (x.pts >= VOICE_TARGET) x.done = true;
        }
        room.suffering = faces.length ? faces.reduce((a, x) => a + Math.min(1, x.pts / VOICE_TARGET), 0) / faces.length : 0;
        progress = Math.max(progress, room.suffering);
      }
      if (g.phase === 'FORM3_SMILE') {
        room.hitsTarget = Math.max(1, room.active * SMILE_HITS_PER_PLAYER);
        const f01 = Math.min(1, ((now - segStart) * speed) / (g.activeMs ?? 30000));
        for (const x of faces) {
          // laugh pulses get more frequent as the room warms up; FAKE-ish phones laugh rarely
          const rate = (0.01 + 0.045 * f01) * speed * (faces.indexOf(x) % 5 === 1 ? 0.3 : 1);
          if (now > x.laughUntil && now - x.lastHit > SMILE_HIT_DEBOUNCE_MS / speed && Math.random() < rate) {
            x.laughUntil = now + (900 + Math.random() * 900) / speed;
            x.lastHit = now; x.hits += 1;
            room.hits = (room.hits ?? 0) + Math.max(1, Math.round(room.active / Math.max(1, faces.length)));
          }
        }
        progress = Math.max(progress, Math.min(1, (room.hits ?? 0) / room.hitsTarget));
        if ((room.hits ?? 0) >= room.hitsTarget && !current) { progress = 1; enter(seg + 1); lastTick = now; return; }
      }
      if (g.phase === 'FORM_BRIBE' && role === 'screen' && now - lastBribeAt > (1600 + Math.random() * 2200) / speed) {
        lastBribeAt = now; fakeBribe();
      }
      if (g.phase === 'FORM_BRIBE') progress = Math.max(progress, room.bribeValue ?? 0);
      if (g.phase === 'FORM2_NO_LAUGH') {
        room.laughing = faces.filter((x) => x.state === 'laughing').length;
        if (Math.random() < (g.subStep === 'B' ? 0.35 : 0.12)) room.violations += 1;
      }
      if (g.phase === 'FORM3_SMILE') {
        const laughing = faces.filter((x) => now < x.laughUntil).length;
        room.echt = Math.min(room.active, Math.round(laughing * (room.active / Math.max(1, faces.length))));
        room.fake = Math.max(0, Math.min(room.active - room.echt, Math.round(room.active * 0.12 * (1 - progress) + Math.random() * 2)));
      }
      if (g.jokes && jokesPlayed < g.jokes.length && !current && f > jokesPlayed / g.jokes.length + 0.05) say(g.jokes[jokesPlayed++]);
      if (f >= 1 && !current) enter(seg + 1);
    } else {
      if (g.phase !== 'FORM2_NO_LAUGH') room.laughing = 0;
      room.grumpy = 0;
    }
    if (sl && g.phase !== 'FINALE') grumpiness = sl[0] - (sl[0] - sl[1]) * progress;
    if (g.phase === 'FINALE') grumpiness = Math.max(0, 1 - beatIdx / (g.beats?.length ?? 1));
    if (g.phase === 'ARRIVAL') grumpiness = 0;
    lastTick = now;
    emit(state());
  };

  const jumpToResult = (result: StampResult) => {
    const g = SEQ[seg];
    const form = formOf(g.phase);
    if (!form) { enter(seg + 1); return; }
    stamps = { ...stamps, [form]: result };
    progress = 1;
    let i = seg;
    while (i < SEQ.length - 1 && !(SEQ[i].phase === g.phase && SEQ[i].step === 'RESULT' && SEQ[i].stamp)) i++;
    current = null;
    enter(i);
  };

  const onCmd = (name: string, args: Record<string, unknown> = {}) => {
    switch (name) {
      case 'start_delay': startDelay(); break;
      case 'next': current = null; if (SEQ[seg].phase === 'LOBBY') startDelay(); else enter(seg + 1 >= SEQ.length ? 0 : seg + 1); break;
      case 'force_success': jumpToResult('approved'); break;
      case 'force_fail': jumpToResult('rejected'); break;
      case 'say': if (typeof args.beatId === 'string') say(args.beatId); break;
      case 'improv_on': improv = true; break;
      case 'improv_off': improv = false; break;
      case 'set_threshold':
        if (typeof args.key === 'string' && typeof args.value === 'number' && args.key in thresholds) {
          thresholds = { ...thresholds, [args.key]: args.value };
          emit({ type: 'thresholds', thresholds });
        }
        break;
      case 'back_to_lobby': case 'reset': current = null; enter(0); break;
    }
    emit(state());
  };

  // fake CLIP verdict for a phone's drawing
  const onDrawing = (drawingId: string, final: boolean) => {
    const pool = [...BRIBE_LABELS].sort(() => Math.random() - 0.5).slice(0, 3);
    const p0 = 0.5 + Math.random() * 0.4;
    const p1 = (1 - p0) * (0.5 + Math.random() * 0.3);
    const p2 = Math.max(0, 1 - p0 - p1) * 0.6;
    const top = [{ label: pool[0].id, p: p0 }, { label: pool[1].id, p: p1 }, { label: pool[2].id, p: p2 }];
    const best = pool[0];
    const accepted = final && p0 > 0.45;
    setTimeout(() => emit({
      type: 'drawing.result', drawingId, final, label: best.id, confidence: p0,
      value: accepted ? best.value : 0, accepted: final ? accepted : undefined, top,
      comment: final ? (accepted ? `${best.de}? …Ich habe nichts gesehen.` : 'Nicht erkennbar. Formlos abgelehnt.') : undefined,
    }), 250 + Math.random() * 300);
  };

  let ticker: ReturnType<typeof setInterval> | undefined;
  let mesher: ReturnType<typeof setInterval> | undefined;

  const s: SocketLike = {
    readyState: 0,
    onopen: null, onmessage: null, onclose: null,
    send(data: string) {
      let msg: ClientMsg;
      try { msg = JSON.parse(data) as ClientMsg; } catch { return; }
      const reply = (m: ServerMsg) => setTimeout(() => emit(m), 0);
      switch (msg.type) {
        case 'join': {
          role = msg.role;
          reply({
            type: 'welcome', role: msg.role, playerId: msg.role === 'player' ? 'mock-player' : undefined, serverTime: Date.now(), thresholds,
            ...(msg.role === 'player' ? { color: PALETTE[5], nickname: (msg.nickname || 'Fahrgast 1').slice(0, 16) } : {}),
          });
          if (msg.role === 'player') room.players = Math.max(room.players, 1);
          if (!ticker) {
            ticker = setInterval(tick, 200);
            const jump = qs.get('phase');
            const jumpStep = qs.get('step');
            const idx = jump ? SEQ.findIndex((x) => x.phase === jump && (!jumpStep || x.step === jumpStep)) : -1;
            if (idx > 0) {
              room.players = 14;
              delay = { line: 'S8', destination: 'Flughafen', delayMin: 7, arrivalEta: new Date(Date.now() + 7 * 60000).toISOString() };
              for (const x of SEQ.slice(0, idx)) if (x.stamp) stamps = { ...stamps, [x.stamp[0]]: x.stamp[1] };
              enter(idx);
            } else enter(0);
          }
          if (msg.role === 'screen' && !mesher) {
            mesher = setInterval(() => { if (faces.length) emit({ type: 'mesh', faces: meshFrame() }); }, 1000 / MESH_HZ);
          }
          setTimeout(() => emit(state()), 0);
          break;
        }
        case 'ping': reply({ type: 'pong', t: msg.t, serverTime: Date.now() }); break;
        case 'say.done': if (current && msg.id === current.id) { if (sayTimer) clearTimeout(sayTimer); pendingDone?.(); } break;
        case 'cmd': onCmd(msg.name, msg.args); break;
        case 'player.drawing': onDrawing(msg.drawingId, msg.final); break;
        default: break;
      }
    },
    close() {
      if (ticker) clearInterval(ticker);
      if (mesher) clearInterval(mesher);
      if (sayTimer) clearTimeout(sayTimer);
      if (lobbyTimer) clearTimeout(lobbyTimer);
      s.readyState = 3;
      s.onclose?.();
    },
  };
  setTimeout(() => { s.readyState = 1; s.onopen?.(); }, 0);
  return s;
}
