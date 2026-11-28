// In-browser fake game server (`?mock=1`). Cycles through every phase/step with real script lines,
// animates room stats, honours console commands. Each tab runs its own instance.
import {
  DEFAULT_THRESHOLDS, SLICES,
  type Action, type ClientMsg, type Emotion, type FormId, type Phase, type RoomStats,
  type SayMsg, type ServerMsg, type StampResult, type StateMsg, type Step, type SubStep, type Thresholds,
} from '@grant/shared';
import type { SocketLike } from '../net/useSocket';

type Line = { text: string; emotion: Emotion; actions?: Action[] };
const L: Record<string, Line> = {
  'intro.announce': { text: 'Sehr geehrte Fahrgäste. Due to a Föhn-related disagreement between two pigeons, the S8 to the airport is delayed by seven minutes. Responsibility has been transferred to the Amt für Gute Laune.', emotion: 'neutral', actions: ['gong'] },
  'intro.hello': { text: 'Good afternoon. Amt für Gute Laune, Department of Replacement Trains. Oberamtsrat G.R.A.N.T. speaking.', emotion: 'neutral' },
  'intro.colleagues': { text: 'Like all my colleagues, I am deeply unmotivated. Present employees of the City of Munich are, of course, exempt.', emotion: 'smug' },
  'intro.authority': { text: 'I have the authority to send you a replacement train. I have no intention of using it.', emotion: 'smug' },
  'intro.obliged': { text: "Unfortunately, paragraph one of the Replacement Train Ordinance obliges me to accept applications. Three forms. Let's get this over with.", emotion: 'annoyed', actions: ['fax'] },
  'form1.instruct': { text: "Form one: proof of suffering. Replacement trains are only granted to citizens who are suffering. Demonstrate. Collectively. On my signal: one long, heartfelt 'Ja mei'.", emotion: 'annoyed' },
  'form1.go': { text: 'Suffer. Now.', emotion: 'neutral' },
  'form1.round1_result': { text: 'Unconvincing. I have heard more suffering from a Prussian ordering Weißwurst after noon. Again. With feeling.', emotion: 'smug' },
  'form1.go2': { text: 'Again. Louder.', emotion: 'annoyed' },
  'form1.success': { text: 'Fine. Suffering: documented. Form one: approved.', emotion: 'annoyed', actions: ['stamp_approved'] },
  'form1.offer': { text: 'Counter-offer: one e-scooter. For all of you. Take turns.', emotion: 'smug' },
  'form2.instruct': { text: 'Form two. Paragraph twelve: laughing during official proceedings is prohibited. Any laugh invalidates your application. Look at your phone. Keep a straight face.', emotion: 'suspicious' },
  'form2.joke1': { text: 'Why did the civil servant not cross the road? It was not within his area of responsibility.', emotion: 'neutral' },
  'form2.joke2': { text: "Knock knock. Who's there? Please take a number.", emotion: 'neutral' },
  'form2.joke3': { text: 'I once processed an application in under a week. They had me investigated.', emotion: 'neutral' },
  'form2.stepB': { text: 'Now look at the person next to you. Eye contact. Ten seconds. Do not laugh.', emotion: 'suspicious' },
  'form2.fail': { text: 'As expected. Violations everywhere. Form two: rejected.', emotion: 'smug', actions: ['stamp_rejected'] },
  'form2.aside': { text: 'Although I note that several of you laughed together. Irrelevant. My mood is unaffected.', emotion: 'cracking' },
  'form2.offer': { text: 'Revised counter-offer: a rail replacement bus. It arrives in forty minutes. Probably.', emotion: 'smug' },
  'form3.instruct': { text: 'Final form. This is, regrettably, the Office of Good Mood. Paragraph one: every applicant must smile. Genuinely. Your phones will check. Fake smiles will be prosecuted.', emotion: 'suspicious' },
  'form3.go': { text: 'Smile. That is an order.', emotion: 'annoyed' },
  'form3.offer': { text: 'Final offer. A rickshaw. The driver is my cousin.', emotion: 'smug' },
  'form3.success': { text: 'Fine. Form three: approved.', emotion: 'annoyed', actions: ['stamp_approved'] },
  'finale.detector': { text: 'One moment. The system has detected a genuine smile… at the counter.', emotion: 'cracking' },
  'finale.malfunction': { text: 'That is a malfunction.', emotion: 'annoyed', actions: ['self_stamp'] },
  'finale.confession': { text: "Fine. You beat me. I'll be honest. There is no replacement train. There never was. Our fax machine doesn't even work.", emotion: 'cracking', actions: ['fax'] },
  'finale.friends': { text: 'But look around you. Seven minutes ago, you were strangers. That is… not entirely terrible.', emotion: 'smiling' },
  'finale.delete': { text: 'This smile was not authorised. It will be deleted.', emotion: 'smiling' },
  'arrival.train': { text: "The S8 to the airport is now arriving. As promised: your train. …Okay, it's the same train. But still.", emotion: 'smiling' },
  'canned.fake_smile': { text: "That smile wouldn't pass at the Kfz-Zulassungsstelle.", emotion: 'suspicious', actions: ['shutter_slam'] },
  'canned.big_sigh': { text: 'Now that… that is suffering. Beautiful.', emotion: 'smug' },
  'canned.room_silent': { text: 'I can hear you not suffering.', emotion: 'annoyed' },
  'canned.laugh_violation': { text: 'Someone laughed. Noted. In triplicate.', emotion: 'suspicious' },
  'canned.player_joined': { text: 'Another applicant. Wonderful. Please take a number.', emotion: 'annoyed' },
  'canned.form_progress': { text: "Don't get your hopes up.", emotion: 'annoyed' },
};

interface Seg {
  phase: Phase; step: Step; subStep: SubStep;
  beats?: string[];
  activeMs?: number;
  jokes?: string[];          // spread over ACTIVE
  mid?: { beat: string; offer: string }; // at 50 % of ACTIVE
  stamp?: [FormId, StampResult];
  offer?: string | null;
  prog?: [number, number];   // progress range during ACTIVE
  hold?: number;             // ms to hold after beats (no active)
}

const SEQ: Seg[] = [
  { phase: 'LOBBY', step: null, subStep: null },
  { phase: 'INTRO', step: null, subStep: null, beats: ['intro.announce', 'intro.hello', 'intro.colleagues', 'intro.authority', 'intro.obliged'] },
  { phase: 'FORM1_SUFFERING', step: 'INSTRUCT', subStep: 'A', beats: ['form1.instruct', 'form1.go'] },
  { phase: 'FORM1_SUFFERING', step: 'ACTIVE', subStep: 'A', activeMs: 10000, prog: [0, 0.35] },
  { phase: 'FORM1_SUFFERING', step: 'RESULT', subStep: 'A', beats: ['form1.round1_result', 'form1.go2'] },
  { phase: 'FORM1_SUFFERING', step: 'ACTIVE', subStep: 'B', activeMs: 12000, prog: [0.35, 1] },
  { phase: 'FORM1_SUFFERING', step: 'RESULT', subStep: 'B', beats: ['form1.success', 'form1.offer'], stamp: ['form1', 'approved'], offer: 'One e-scooter. For all of you. Take turns.' },
  { phase: 'FORM2_NO_LAUGH', step: 'INSTRUCT', subStep: 'A', beats: ['form2.instruct'] },
  { phase: 'FORM2_NO_LAUGH', step: 'ACTIVE', subStep: 'A', activeMs: 15000, prog: [0, 0.6], jokes: ['form2.joke1', 'form2.joke2', 'form2.joke3'] },
  { phase: 'FORM2_NO_LAUGH', step: 'INSTRUCT', subStep: 'B', beats: ['form2.stepB'] },
  { phase: 'FORM2_NO_LAUGH', step: 'ACTIVE', subStep: 'B', activeMs: 10000, prog: [0.6, 1] },
  { phase: 'FORM2_NO_LAUGH', step: 'RESULT', subStep: 'B', beats: ['form2.fail', 'form2.aside', 'form2.offer'], stamp: ['form2', 'rejected'], offer: 'A rail replacement bus. Arrives in forty minutes. Probably.' },
  { phase: 'FORM3_SMILE', step: 'INSTRUCT', subStep: null, beats: ['form3.instruct', 'form3.go'] },
  { phase: 'FORM3_SMILE', step: 'ACTIVE', subStep: null, activeMs: 22000, prog: [0, 1], mid: { beat: 'form3.offer', offer: 'A rickshaw. The driver is my cousin.' } },
  { phase: 'FORM3_SMILE', step: 'RESULT', subStep: null, beats: ['form3.success'], stamp: ['form3', 'approved'] },
  { phase: 'FINALE', step: null, subStep: null, beats: ['finale.detector', 'finale.malfunction', 'finale.confession', 'finale.friends', 'finale.delete'] },
  { phase: 'ARRIVAL', step: null, subStep: null, beats: ['arrival.train'], hold: 25000 },
];

const sliceOf = (p: Phase): readonly [number, number] | null =>
  p === 'FORM1_SUFFERING' ? SLICES.form1 : p === 'FORM2_NO_LAUGH' ? SLICES.form2 : p === 'FORM3_SMILE' ? SLICES.form3 : p === 'FINALE' ? SLICES.finale : null;

const words = (t: string) => t.split(/\s+/).filter(Boolean).length;

export function createMockSocket(): SocketLike {
  const qs = new URLSearchParams(location.search);
  const auto = qs.get('autostart') !== '0';
  const speed = Math.max(0.25, Number(qs.get('speed') ?? 1) || 1); // ?speed=4 for fast UI testing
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
  let midPlayed = false;
  const room: RoomStats = { players: 0, active: 0, echt: 0, fake: 0, laughing: 0, violations: 0, suffering: 0 };

  const emit = (m: ServerMsg) => { if (s.readyState === 1) s.onmessage?.({ data: JSON.stringify(m) }); };

  const state = (): StateMsg => {
    const g = SEQ[seg];
    const left = g.activeMs ? Math.max(0, g.activeMs - (Date.now() - segStart) * speed) : null;
    return {
      type: 'state', serverTime: Date.now(), phase: g.phase, step: g.step, subStep: g.subStep,
      grumpiness, progress, timeLeftMs: left, speaking: !!current, room: { ...room },
      stamps: { ...stamps }, delay, improv, offer,
    };
  };

  const say = (beat: string, onDone?: () => void) => {
    const l = L[beat];
    if (!l) { onDone?.(); return; }
    const durationMs = Math.max(1200, words(l.text) * 380);
    current = { type: 'say', id: `${beat}#${++n}`, kind: beat.startsWith('canned') ? 'canned' : 'scripted', text: l.text, emotion: l.emotion, actions: l.actions ?? [], durationMs };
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
    pendingDone = () => { if (current?.id === id) { current = null; emit(state()); onDone?.(); } };
    // screens report say.done; others just wait for the estimate
    sayTimer = setTimeout(() => pendingDone?.(), role === 'screen' ? durationMs + 6000 : (durationMs + 700) / speed);
  };
  let pendingDone: (() => void) | null = null;

  const enter = (i: number) => {
    seg = Math.max(0, Math.min(SEQ.length - 1, i));
    segStart = Date.now();
    beatIdx = 0; jokesPlayed = 0; midPlayed = false;
    const g = SEQ[seg];
    if (g.phase === 'LOBBY') {
      stamps = {}; offer = null; delay = null; grumpiness = 100; progress = 0;
      room.violations = 0;
      if (lobbyTimer) clearTimeout(lobbyTimer);
      if (auto && role !== 'console') lobbyTimer = setTimeout(() => startDelay(), 9000 / speed);
    }
    if (g.phase === 'INTRO' && !delay) {
      delay = { line: 'S8', destination: 'Flughafen', delayMin: 7, arrivalEta: new Date(Date.now() + 7 * 60000).toISOString() };
    }
    if (g.offer !== undefined && g.offer !== null) offer = g.offer;
    if (g.step === 'INSTRUCT' && g.subStep !== 'B') { progress = 0; room.violations = 0; }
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

  const tick = () => {
    const g = SEQ[seg];
    const now = Date.now();
    // players trickle in
    if (room.players < 42 && Math.random() < (g.phase === 'LOBBY' ? 0.35 : 0.05)) room.players += 1 + Math.floor(Math.random() * 2);
    room.active = Math.max(0, room.players - Math.floor(Math.random() * 3));
    const sl = sliceOf(g.phase);
    if (g.step === 'ACTIVE' && g.activeMs && g.prog) {
      const f = Math.min(1, ((now - segStart) * speed) / g.activeMs);
      progress = Math.max(progress, g.prog[0] + (g.prog[1] - g.prog[0]) * (f * f * 0.5 + f * 0.5));
      if (g.phase === 'FORM1_SUFFERING') room.suffering = Math.min(1, Math.max(0, progress + (Math.random() - 0.5) * 0.08));
      if (g.phase === 'FORM2_NO_LAUGH') {
        room.laughing = Math.floor(Math.random() * (g.subStep === 'B' ? 9 : 3));
        if (Math.random() < (g.subStep === 'B' ? 0.35 : 0.12)) room.violations += 1;
      }
      if (g.phase === 'FORM3_SMILE') {
        room.echt = Math.min(room.active, Math.round(room.active * Math.min(0.95, progress * 1.05)));
        room.fake = Math.max(0, Math.min(room.active - room.echt, Math.round(room.active * 0.15 * (1 - progress) + Math.random() * 2)));
      }
      if (g.jokes && jokesPlayed < g.jokes.length && !current && f > jokesPlayed / g.jokes.length + 0.05) say(g.jokes[jokesPlayed++]);
      if (g.mid && !midPlayed && f >= 0.5 && !current) { midPlayed = true; offer = g.mid.offer; say(g.mid.beat); }
      if (f >= 1 && !current) enter(seg + 1);
    } else if (g.phase !== 'FORM2_NO_LAUGH') {
      room.laughing = 0;
    }
    if (sl && g.phase !== 'FINALE') grumpiness = sl[0] - (sl[0] - sl[1]) * progress;
    if (g.phase === 'FINALE') {
      const total = (g.beats?.length ?? 1);
      grumpiness = Math.max(0, 1 - beatIdx / total);
    }
    if (g.phase === 'ARRIVAL') grumpiness = 0;
    emit(state());
  };

  const jumpToResult = (result: StampResult) => {
    const g = SEQ[seg];
    const form = g.phase === 'FORM1_SUFFERING' ? 'form1' : g.phase === 'FORM2_NO_LAUGH' ? 'form2' : g.phase === 'FORM3_SMILE' ? 'form3' : null;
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

  let ticker: ReturnType<typeof setInterval> | undefined;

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
          reply({ type: 'welcome', role: msg.role, playerId: msg.role === 'player' ? 'mock-player' : undefined, serverTime: Date.now(), thresholds });
          if (msg.role === 'player') room.players = Math.max(room.players, 1);
          if (!ticker) {
            ticker = setInterval(tick, 200);
            enter(0);
          }
          setTimeout(() => emit(state()), 0);
          break;
        }
        case 'ping': reply({ type: 'pong', t: msg.t, serverTime: Date.now() }); break;
        case 'say.done': if (current && msg.id === current.id) { if (sayTimer) clearTimeout(sayTimer); pendingDone?.(); } break;
        case 'cmd': onCmd(msg.name, msg.args); break;
        default: break;
      }
    },
    close() {
      if (ticker) clearInterval(ticker);
      if (sayTimer) clearTimeout(sayTimer);
      if (lobbyTimer) clearTimeout(lobbyTimer);
      s.readyState = 3;
      s.onclose?.();
    },
  };
  setTimeout(() => { s.readyState = 1; s.onopen?.(); }, 0);
  return s;
}
