// Story state machine: phases/steps, say queue, timers, 10 Hz tick, state broadcast.
import {
  BRIBE_LABELS, DEFAULT_THRESHOLDS, DEMO_BUDGETS_MS, IMPROV_TIMEOUT_MS, MESH_HZ, SMILE_HITS_PER_PLAYER, STATE_HZ,
  type BribeMsg, type CmdName, type DelayInfo, type FaceState, type FormId, type MeshFace, type Phase,
  type PlayerDrawingMsg, type PlayerMeshMsg, type PlayerMetricsMsg, type RoomStats,
  type SayMsg, type StampResult, type StateMsg, type Step, type SubStep, type Thresholds,
} from '@grant/shared';
import type { Brain, BrainEvent, BrainSnapshot } from '../contracts';
import type { Room } from '../room';
import { simulateDelay } from '../delay/simulator';
import { Aggregator, type AggCtx } from './aggregate';
import {
  BRIBE_GALLERY_MAX, BRIBE_MAX_PER_PLAYER, BRIBE_REACT_GAP_MS, BRIBE_TARGET_PER_PLAYER,
  FALLBACK_OFFERS, FINALE_BEATS, FORM2_JOKES, FORMS, INTRO_BEATS, JOIN_MILESTONES, PHASE_FORM, SMILE_CEIL_SLACK,
  type RoundDef,
} from './forms';
import { UNKNOWN, bribeComment, bribeValue, sanitizeVerdict } from './bribe';
import { boundedProgress, clamp01, grumpinessFor, type SliceKey } from './grumpiness';
import { demoBotsRunning, startDemoBots, stopDemoBots } from './demoBots';

class Aborted extends Error {}

type WaitResult = 'time' | 'skip' | 'cond' | 'abort';
interface Waiter { deadline: number; cond?: () => boolean; resolve: (r: WaitResult) => void }
interface QItem { msg: SayMsg; prio: number; resolve: () => void; onStart?: (m: SayMsg) => void }
interface Current extends QItem { endAt: number }
interface ActiveWin { form: FormId; round: RoundDef; start: number; T: number; deadline: number }

const PRIO = { scripted: 3, canned: 2, improv: 1 } as const;
const TICK_MS = 100;
const EMPTY_STATS: RoomStats = {
  players: 0, active: 0, echt: 0, fake: 0, laughing: 0, violations: 0, suffering: 0,
  grumpy: 0, bribes: 0, bribeValue: 0, meshes: 0,
};
const FACE_STATES: FaceState[] = ['neutral', 'laughing', 'ECHT', 'FAKE', 'grumpy'];
const MESH_MAX_FACES = 24;         // big audience: a random, slowly rotating subset is shown
const MESH_REPICK_MS = 10_000;
const MESH_FRESH_MS = 2000;
const PNG_MAX_CHARS = 500_000;


export interface EngineOpts {
  brain: Brain;
  room: Room;
  /** Multiplies budgets and line fallbacks (testing: TIME_SCALE=0.1). */
  timeScale?: number;
  sufferingTarget?: number;
  log?: boolean;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, () => { clearTimeout(t); resolve(null); });
  });
}

const estimateMs = (text: string) => Math.max(1200, text.split(/\s+/).filter(Boolean).length * 380);

export class Engine {
  phase: Phase = 'LOBBY';
  step: Step = null;
  subStep: SubStep = null;
  form: FormId | null = null;
  slice: SliceKey | null = null;
  progress = 0;
  stamps: Partial<Record<FormId, StampResult>> = {};
  delay: DelayInfo | null = null;
  improv = false;
  offer: string | null = null;
  thresholds: Thresholds = { ...DEFAULT_THRESHOLDS };
  sufferingTarget: number;
  bribeTarget = BRIBE_TARGET_PER_PLAYER;
  smileHitsPerPlayer = SMILE_HITS_PER_PLAYER;
  stats: RoomStats = { ...EMPTY_STATS };

  private readonly brain: Brain;
  private readonly room: Room;
  private readonly scale: number;
  private readonly log: boolean;
  private gen = 0;
  private forced: 'success' | 'fail' | null = null;
  private queue: QItem[] = [];
  private current: Current | null = null;
  private pendingScripted = 0;
  private reacting = false;
  private waiters = new Set<Waiter>();
  private win: ActiveWin | null = null;
  private agg: Aggregator;
  private tickN = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private milestonesHit = new Set<number>();
  private progressMarks = new Set<number>();
  private form3OfferPlayed = false;
  private lastPlayers = -1;
  // bribery
  private bribeCount = 0;
  private bribeValueSum = 0;
  private gallery: BribeMsg[] = [];
  private pendingBribeLabels: string[] = [];
  private reactedLabels = new Set<string>();
  private lastBribeReactAt = 0;
  // mesh relay
  private lastMeshAt = 0;
  private lastMeshCount = 0;
  private meshPick = new Set<string>();
  private meshPickAt = 0;

  constructor(opts: EngineOpts) {
    this.brain = opts.brain;
    this.room = opts.room;
    this.scale = opts.timeScale && opts.timeScale > 0 ? opts.timeScale : 1;
    this.sufferingTarget = opts.sufferingTarget && opts.sufferingTarget > 0 ? opts.sufferingTarget : 3;
    this.log = opts.log ?? true;
    this.agg = new Aggregator((e) => this.maybeReact(e));
  }

  start() {
    if (!this.timer) this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  // ------------------------------------------------------------------ public API (sockets)

  onPlayerJoined() {
    const n = this.room.connectedPlayers().length;
    const newly = JOIN_MILESTONES.filter((m) => n >= m && !this.milestonesHit.has(m));
    newly.forEach((m) => this.milestonesHit.add(m));
    if (newly.length) this.maybeReact({ type: 'player_joined', detail: { players: n, milestone: newly[newly.length - 1] } });
    this.broadcastState();
  }

  onMetrics(playerId: string, m: PlayerMetricsMsg) {
    const p = this.room.players.get(playerId);
    if (!p) return;
    this.agg.onMetrics(p, m, this.aggCtx(Date.now()));
  }

  /** Face-mesh frame from a phone: keep only the latest per player, relayed to screens in tick(). */
  onMesh(playerId: string, m: PlayerMeshMsg) {
    const p = this.room.players.get(playerId);
    if (!p || !Array.isArray(m.pts)) return;
    const pts = m.pts;
    if (pts.length < 6 || pts.length > 300 || pts.length % 2 !== 0) return;
    for (let i = 0; i < pts.length; i++) {
      const v = pts[i];
      if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 255) return;
    }
    const now = Date.now();
    p.lastSeen = now;
    p.mesh = {
      pts,
      state: FACE_STATES.includes(m.state as FaceState) ? m.state : undefined,
      grumpy: typeof m.grumpy === 'number' && Number.isFinite(m.grumpy) ? Math.round(clamp01(m.grumpy) * 100) / 100 : undefined,
      t: now,
    };
  }

  /**
   * Final bribe drawing from a phone (FORM_BRIBE). The PHONE judged it on-device (MobileCLIP-S0) and sends
   * label/confidence/top; the server validates, scores and relays (no ML here). Non-final drawings are ignored.
   */
  onDrawing(playerId: string, m: PlayerDrawingMsg) {
    const p = this.room.players.get(playerId);
    if (!p || !m.final) return;
    const drawingId = typeof m.drawingId === 'string' ? m.drawingId.slice(0, 64) : '';
    if (!drawingId) return;
    if (typeof m.png !== 'string' || !m.png.startsWith('data:image/png;base64,') || m.png.length > PNG_MAX_CHARS) {
      this.room.sendToPlayer(playerId, {
        type: 'drawing.result', drawingId, final: true, label: UNKNOWN, confidence: 0, value: 0, accepted: false, top: [],
        comment: 'Formfehler. Zeichnung unleserlich.',
      });
      return;
    }
    p.lastSeen = Date.now();
    const accept = this.phase === 'FORM_BRIBE' && this.step === 'ACTIVE' && p.bribesThisForm < BRIBE_MAX_PER_PLAYER;
    if (accept) p.bribesThisForm++;
    this.acceptDrawing(playerId, { ...m, drawingId, final: true }, accept);
  }

  /** Accepted bribes, for a screen that joins late. */
  galleryItems(): BribeMsg[] { return [...this.gallery]; }

  onSayDone(id: string) {
    if (this.current && this.current.msg.id === id) this.finishCurrent();
  }

  command(name: CmdName, args: Record<string, unknown> = {}) {
    if (this.log) console.log(`[engine] cmd ${name}`, Object.keys(args).length ? JSON.stringify(args) : '');
    switch (name) {
      case 'start_delay':
        if (this.phase !== 'LOBBY') { console.warn('[engine] start_delay ignored: not in LOBBY'); return; }
        this.startShow(typeof args.delayMin === 'number' ? args.delayMin : Number(args.delayMin) || 7);
        return;
      case 'next':
        if (this.phase === 'LOBBY') { this.startShow(7); return; }
        this.skip();
        return;
      case 'force_success':
      case 'force_fail':
        if (this.phase === 'LOBBY') return;
        if (PHASE_FORM[this.phase]) this.forced = name === 'force_success' ? 'success' : 'fail';
        this.skip();
        return;
      case 'say': {
        const beatId = String(args.beatId ?? '');
        if (beatId) void this.sayLoose(beatId);
        return;
      }
      case 'improv_on': this.improv = true; this.broadcastState(); return;
      case 'improv_off': this.improv = false; this.broadcastState(); return;
      case 'set_threshold': {
        const key = String(args.key ?? '');
        const value = Number(args.value);
        if (!Number.isFinite(value)) return;
        if (key === 'sufferingTarget' || key === 'SUFFERING_TARGET') {
          this.sufferingTarget = Math.max(0.1, value);
        } else if (key === 'bribeTarget') {
          this.bribeTarget = Math.max(0.1, value);
        } else if (key === 'smileHitsPerPlayer') {
          this.smileHitsPerPlayer = Math.max(0.5, value);
        } else if (key in this.thresholds) {
          (this.thresholds as unknown as Record<string, number>)[key] = value;
          this.room.broadcast({ type: 'thresholds', thresholds: this.thresholds });
        }
        this.broadcastState();
        return;
      }
      case 'bots_start': {
        const n = typeof args.n === 'number' && Number.isFinite(args.n) ? args.n : 14;
        startDemoBots(Number(process.env.SERVER_PORT || process.env.PORT || 8080), n);
        this.broadcastState();
        return;
      }
      case 'bots_stop':
        stopDemoBots();
        this.broadcastState();
        return;
      case 'back_to_lobby':
        this.toLobby(false);
        return;
      case 'reset':
        this.toLobby(true);
        return;
    }
  }

  stateMsg(now = Date.now()): StateMsg {
    return {
      type: 'state', serverTime: now,
      phase: this.phase, step: this.step, subStep: this.subStep,
      grumpiness: Math.round(this.grumpiness() * 10) / 10,
      progress: Math.round(this.progress * 1000) / 1000,
      timeLeftMs: this.win ? Math.max(0, this.win.deadline - now) : null,
      speaking: this.current != null,
      room: this.stats,
      stamps: { ...this.stamps },
      delay: this.delay,
      improv: this.improv,
      offer: this.offer,
      roster: this.room.roster(),
      demoBots: demoBotsRunning(),
    };
  }

  /** The line currently being spoken (for a screen that reconnects mid-line). */
  currentSay(): SayMsg | null { return this.current?.msg ?? null; }

  beats(): string[] {
    try { return this.brain.listBeats(); } catch { return []; }
  }

  // ------------------------------------------------------------------ state helpers

  grumpiness(): number {
    if (this.phase === 'LOBBY' || this.phase === 'INTRO') return 100;
    if (this.phase === 'ARRIVAL') return 0;
    if (!this.slice) return 100;
    return grumpinessFor(this.slice, this.progress);
  }

  private aggCtx(now: number): AggCtx {
    return {
      now, form: this.form, step: this.step, subStep: this.subStep,
      sufferingTarget: this.sufferingTarget, grumpyOn: this.thresholds.grumpyOn ?? DEFAULT_THRESHOLDS.grumpyOn,
    };
  }

  private snapshot(): BrainSnapshot {
    const now = Date.now();
    let due: number | null = 0;
    if (this.win) due = Math.max(0, this.win.deadline - now);
    else if (this.phase === 'LOBBY' || this.phase === 'ARRIVAL') due = null;
    return {
      phase: this.phase, step: this.step, subStep: this.subStep,
      grumpiness: this.grumpiness(), room: this.stats,
      speaking: this.current != null, improv: this.improv, scriptedDueInMs: due,
    };
  }

  broadcastState() {
    // phones don't need the roster (that's up to 60 names, 5x/s, x every phone): send them a lean state
    const full = this.stateMsg();
    this.room.broadcast(full, ['screen', 'console']);
    const { roster: _roster, ...lean } = full;
    this.room.broadcast(lean, ['player']);
  }

  private setStep(step: Step, subStep: SubStep) {
    this.step = step;
    this.subStep = subStep;
    if (this.log) console.log(`[engine] ${this.phase} ${step ?? '-'} ${subStep ?? '-'}  G=${this.grumpiness().toFixed(1)}`);
    this.broadcastState();
  }

  private setPhase(phase: Phase) {
    this.phase = phase;
    this.step = null;
    this.subStep = null;
    if (this.log) console.log(`[engine] phase ${phase}`);
    this.broadcastState();
  }

  private setProgress(p: number) {
    const next = Math.max(this.progress, clamp01(p));
    if (next === this.progress) return;
    this.progress = next;
    if (this.form && this.win) {
      for (const mark of [0.25, 0.5, 0.75]) {
        if (next >= mark && !this.progressMarks.has(mark)) {
          this.progressMarks.add(mark);
          this.maybeReact({ type: 'form_progress', detail: { percent: Math.round(mark * 100), form: this.form } });
        }
      }
    }
  }

  // ------------------------------------------------------------------ tick

  private tick() {
    const now = Date.now();
    this.tickN++;

    // say timeout fallback
    if (this.current && now >= this.current.endAt) this.finishCurrent();

    // stats + events
    const players = [...this.room.players.values()];
    const ctx = this.aggCtx(now);
    const computed = this.agg.compute(players, ctx);
    const denom = Math.max(1, computed.active || computed.players) * this.bribeTarget;
    const smile = this.form === 'form3';
    this.stats = {
      ...computed,
      bribes: this.bribeCount,
      bribeValue: this.form === 'bribe' || this.bribeCount > 0 ? Math.round(clamp01(this.bribeValueSum / denom) * 1000) / 1000 : 0,
      meshes: this.lastMeshCount,
      hits: smile ? computed.hits ?? 0 : 0,
      hitsTarget: smile ? this.hitsTarget(computed) : 0,
    };
    this.agg.detect(this.stats, players, ctx);
    this.relayMeshes(now, players);
    this.pumpBribeReaction(now);

    // progress within the active window
    const w = this.win;
    if (w) {
      const t = now - w.start;
      let rp: number;
      if (w.round.kind === 'linear') rp = clamp01(t / w.T);
      else {
        if (w.form === 'form3') {
          // laugh together: every genuine laugh is a hit; the bar drops with the hits (floor/ceil keep it on time)
          const perf = (this.stats.hits ?? 0) / Math.max(1, this.stats.hitsTarget ?? 1);
          rp = boundedProgress(perf, t, w.T, SMILE_CEIL_SLACK);
        } else {
          const perf = w.form === 'form1' ? this.stats.suffering : this.stats.bribeValue ?? 0;
          rp = boundedProgress(perf, t, w.T);
        }
      }
      this.setProgress(w.round.base + w.round.span * rp);
    }

    // waiters
    for (const wt of [...this.waiters]) {
      if (wt.cond?.()) { this.waiters.delete(wt); wt.resolve('cond'); }
      else if (now >= wt.deadline) { this.waiters.delete(wt); wt.resolve('time'); }
    }

    // broadcast: 5 Hz during forms, 1 Hz otherwise, immediately when the player count changes
    const inForm = PHASE_FORM[this.phase] != null || this.phase === 'FINALE';
    const every = inForm ? Math.round(1000 / STATE_HZ / TICK_MS) : 10;
    if (this.stats.players !== this.lastPlayers || this.tickN % every === 0) {
      this.lastPlayers = this.stats.players;
      this.broadcastState();
    }
  }

  /** form3: hits needed = max(3, active phones x smileHitsPerPlayer). */
  private hitsTarget(s: RoomStats): number {
    return Math.max(3, Math.round(Math.max(1, s.active) * this.smileHitsPerPlayer));
  }

  // ------------------------------------------------------------------ mesh relay

  private relayMeshes(now: number, players: import('../room').PlayerRec[]) {
    // fixed-rate schedule (the 100 ms tick would otherwise round 250 ms up to 300 ms)
    if (now < this.lastMeshAt) return;
    this.lastMeshAt = Math.max(this.lastMeshAt + 1000 / MESH_HZ, now - 1000 / MESH_HZ);
    const faces: MeshFace[] = [];
    const voice = this.phase === 'FORM1_SUFFERING';
    const smile = this.phase === 'FORM3_SMILE';
    for (const p of players) {
      if (!p.connected) continue;
      const hasMesh = !!p.mesh && now - p.mesh.t <= MESH_FRESH_MS;
      // voice form: a tile for every active phone, even without camera/mesh (pts = [])
      if (!hasMesh && !(voice && now - p.lastSeen <= MESH_FRESH_MS + 1500)) continue;
      const face: MeshFace = {
        id: p.playerId.slice(0, 8), nickname: p.nickname, color: p.color,
        pts: hasMesh ? p.mesh!.pts : [], state: hasMesh ? p.mesh!.state : undefined, grumpy: hasMesh ? p.mesh!.grumpy : undefined,
      };
      if (voice) {
        const m = p.metrics;
        const lvl = m && now - p.metricsAt <= MESH_FRESH_MS && typeof m.level === 'number' && Number.isFinite(m.level) ? m.level : 0;
        face.level = Math.round(clamp01(lvl) * 100) / 100;
        face.done = p.sufferDone;
      }
      if (smile) face.hits = p.hits;
      faces.push(face);
    }
    // big audience: show a random subset that rotates every MESH_REPICK_MS (keeps the wall calm and light)
    let shown = faces;
    if (faces.length > MESH_MAX_FACES) {
      const ids = new Set(faces.map((f) => f.id));
      if (now - this.meshPickAt > MESH_REPICK_MS) { this.meshPick.clear(); this.meshPickAt = now; }
      for (const id of [...this.meshPick]) if (!ids.has(id)) this.meshPick.delete(id);
      const pool = faces.filter((f) => !this.meshPick.has(f.id));
      while (this.meshPick.size < MESH_MAX_FACES && pool.length) {
        const [f] = pool.splice(Math.floor(Math.random() * pool.length), 1);
        this.meshPick.add(f.id);
      }
      shown = faces.filter((f) => this.meshPick.has(f.id));
    }
    shown.sort((a, b) => a.id.localeCompare(b.id)); // stable tile order on the wall
    faces.length = 0; faces.push(...shown);
    const had = this.lastMeshCount;
    this.lastMeshCount = faces.length;
    if ((faces.length || had) && this.room.hasRole('screen')) this.room.broadcast({ type: 'mesh', faces }, ['screen']);
  }

  // ------------------------------------------------------------------ bribery

  private acceptDrawing(playerId: string, msg: PlayerDrawingMsg, accept: boolean) {
    const g = this.gen;
    const r = sanitizeVerdict(msg);
    const known = r.label !== UNKNOWN ? BRIBE_LABELS.find((b) => b.id === r.label) : undefined;
    const value = accept ? bribeValue(r.label) : 0;
    this.room.sendToPlayer(playerId, {
      type: 'drawing.result', drawingId: msg.drawingId, final: true,
      label: r.label, confidence: r.confidence, value, accepted: accept, top: r.top,
      comment: bribeComment(r.label, accept),
    });
    if (!accept || g !== this.gen) return;

    const p = this.room.players.get(playerId);
    this.bribeCount++;
    this.bribeValueSum += value;
    if (this.log) console.log(`[bribe] ${p?.nickname ?? playerId}: ${r.label} (${Math.round(r.confidence * 100)} %, ${r.device ? 'on-device' : 'no model'}) +${value}`);
    if (known) {
      // Only recognised bribes go on the big screen (keeps random scribbles off the projector).
      const item: BribeMsg = {
        type: 'bribe', id: msg.drawingId, nickname: p?.nickname, png: msg.png,
        label: r.label, confidence: r.confidence, value,
      };
      this.gallery.push(item);
      if (this.gallery.length > BRIBE_GALLERY_MAX) this.gallery.shift();
      this.room.broadcast(item, ['screen']);
    }
    const reactKey = known ? r.label : UNKNOWN;
    if (!this.reactedLabels.has(reactKey) && !this.pendingBribeLabels.includes(reactKey)) {
      this.pendingBribeLabels.push(reactKey);
    } else {
      this.maybeReact({ type: 'bribe_received', detail: { label: r.label, value, nickname: p?.nickname, bribes: this.bribeCount } });
    }
    this.broadcastState();
  }

  /** During FORM_BRIBE ACTIVE: G.R.A.N.T. comments on newly seen bribe types (max one per BRIBE_REACT_GAP_MS). */
  private pumpBribeReaction(now: number) {
    if (this.phase !== 'FORM_BRIBE' || this.step !== 'ACTIVE' || !this.pendingBribeLabels.length) return;
    if (this.reacting || this.current || this.queue.length || this.pendingScripted > 0) return;
    if (now - this.lastBribeReactAt < BRIBE_REACT_GAP_MS * this.scale) return;
    const label = this.pendingBribeLabels.pop()!; // most recent first
    this.reactedLabels.add(label);
    this.lastBribeReactAt = now;
    this.reacting = true;
    const g = this.gen;
    withTimeout(this.brain.scripted(`bribe.react.${label}`), 4000)
      .then((msg) => {
        if (!msg || g !== this.gen || this.phase !== 'FORM_BRIBE') return;
        void this.play(msg, PRIO.canned);
      })
      .catch(() => {})
      .finally(() => { this.reacting = false; });
  }

  private resetBribes() {
    this.bribeCount = 0;
    this.bribeValueSum = 0;
    this.pendingBribeLabels = [];
    this.reactedLabels.clear();
    this.lastBribeReactAt = 0;
  }

  // ------------------------------------------------------------------ say queue

  private fallbackMs(msg: SayMsg): number {
    const est = msg.durationMs > 0 ? msg.durationMs : estimateMs(msg.text);
    const screen = this.room.hasRole('screen');
    // With a screen we rely on say.done; the timeout is only a safety net.
    return Math.round((screen ? est * 1.5 + 2000 : est + 1000) * this.scale);
  }

  private play(msg: SayMsg, prio: number, onStart?: (m: SayMsg) => void): Promise<void> {
    return new Promise((resolve) => {
      this.queue.push({ msg, prio, resolve, onStart });
      this.pump();
    });
  }

  private pump() {
    if (this.current || this.queue.length === 0) return;
    let best = 0;
    for (let i = 1; i < this.queue.length; i++) if (this.queue[i].prio > this.queue[best].prio) best = i;
    const item = this.queue.splice(best, 1)[0];
    this.current = { ...item, endAt: Date.now() + this.fallbackMs(item.msg) };
    try { item.onStart?.(item.msg); } catch (e) { console.error(e); }
    if (this.log) console.log(`[say] (${item.msg.kind}) ${item.msg.text}`);
    this.room.broadcast(item.msg);
    this.broadcastState();
  }

  private finishCurrent() {
    const c = this.current;
    if (!c) return;
    this.current = null;
    c.resolve();
    this.pump();
    if (!this.current) this.broadcastState();
  }

  /** Scripted line for the runner: resolves when spoken. Throws Aborted if the show was reset. */
  private async say(beat: string, g: number, onStart?: (m: SayMsg | null) => void): Promise<SayMsg | null> {
    this.pendingScripted++;
    let msg: SayMsg | null = null;
    try {
      msg = await withTimeout(this.brain.scripted(beat), 5000);
    } finally {
      this.pendingScripted--;
    }
    this.check(g);
    if (!msg) {
      onStart?.(null);
      return null;
    }
    await this.play(msg, PRIO.scripted, onStart);
    this.check(g);
    return msg;
  }

  /** Between challenges only: counter-offer (shown big on the screen), G.R.A.N.T. notes it was declined, cleared. */
  private async sayOffer(beat: string, g: number) {
    await this.say(beat, g, (m) => {
      this.offer = m?.text ?? FALLBACK_OFFERS[beat] ?? null;
      this.broadcastState();
    });
    await this.say('offer.declined', g);
    this.offer = null;
    this.broadcastState();
  }

  /** Console `say {beatId}`: not tied to the runner. */
  private async sayLoose(beat: string) {
    const msg = await withTimeout(this.brain.scripted(beat), 5000);
    if (msg) await this.play(msg, PRIO.scripted);
  }

  private maybeReact(event: BrainEvent) {
    if (this.reacting || this.current || this.queue.length || this.pendingScripted > 0) return;
    if (this.phase === 'FINALE' || this.phase === 'ARRIVAL') return;
    this.reacting = true;
    const g = this.gen;
    const phase = this.phase;
    withTimeout(this.brain.react(event, this.snapshot()), IMPROV_TIMEOUT_MS + 4000)
      .then((msg) => {
        if (!msg || g !== this.gen || phase !== this.phase) return;
        if (this.current || this.queue.length || this.pendingScripted > 0) return; // stale now
        void this.play(msg, msg.kind === 'improv' ? PRIO.improv : PRIO.canned);
      })
      .catch(() => {})
      .finally(() => { this.reacting = false; });
  }

  // ------------------------------------------------------------------ waits / control

  private check(g: number) {
    if (g !== this.gen) throw new Aborted();
  }

  private async wait(ms: number, g: number, cond?: () => boolean): Promise<WaitResult> {
    this.check(g);
    const r = await new Promise<WaitResult>((resolve) => {
      this.waiters.add({ deadline: Date.now() + ms, cond, resolve });
    });
    this.check(g);
    return r;
  }

  private async window(form: FormId, round: RoundDef, g: number, cond?: () => boolean): Promise<WaitResult> {
    const T = Math.round(DEMO_BUDGETS_MS[round.budget] * this.scale);
    const now = Date.now();
    this.agg.resetRound();
    this.win = { form, round, start: now, T, deadline: now + T };
    this.broadcastState();
    try {
      return await this.wait(T, g, cond);
    } finally {
      if (this.gen === g) {
        this.win = null;
        this.broadcastState();
      }
    }
  }

  /** `next`: end the current line and/or the current wait. */
  private skip() {
    if (this.current) this.finishCurrent();
    for (const w of [...this.waiters]) { this.waiters.delete(w); w.resolve('skip'); }
  }

  private abort() {
    this.gen++;
    const q = this.queue;
    this.queue = [];
    q.forEach((i) => i.resolve());
    const c = this.current;
    this.current = null;
    c?.resolve();
    for (const w of [...this.waiters]) { this.waiters.delete(w); w.resolve('abort'); }
    this.win = null;
    this.forced = null;
  }

  private toLobby(fullReset: boolean) {
    this.abort();
    this.phase = 'LOBBY'; this.step = null; this.subStep = null;
    this.form = null; this.slice = null; this.progress = 0;
    this.stamps = {}; this.offer = null; this.delay = null;
    this.progressMarks.clear(); this.form3OfferPlayed = false;
    this.agg.resetForm();
    this.room.resetPlayerMetrics();
    this.resetBribes();
    this.gallery = [];
    if (fullReset) {
      this.thresholds = { ...DEFAULT_THRESHOLDS };
      this.milestonesHit.clear();
      this.room.broadcast({ type: 'thresholds', thresholds: this.thresholds });
    }
    if (this.log) console.log(`[engine] ${fullReset ? 'reset' : 'back to lobby'}`);
    this.broadcastState();
  }

  // ------------------------------------------------------------------ the show

  private startShow(delayMin: number) {
    this.delay = simulateDelay(delayMin);
    const g = this.gen;
    void this.runShow(g);
  }

  private async runShow(g: number) {
    try {
      // v4 order: Formular 1 = §12 Lachverbot, 2 = Leidensnachweis (voice), 3 = Bestechung, 4 = Lächelpflicht
      await this.intro(g);
      // fast demo show (v7): Lachverbot → Bestechung → Lächelpflicht. (form1 = voice form, kept but not run)
      await this.form2(g);
      await this.bribe(g);
      await this.form3(g);
      await this.finale(g);
    } catch (e) {
      if (!(e instanceof Aborted)) console.error('[engine] show crashed', e);
    }
  }

  private async intro(g: number) {
    this.slice = null; this.progress = 0;
    this.setPhase('INTRO');
    for (const beat of INTRO_BEATS) await this.say(beat, g);
  }

  private enterForm(id: FormId) {
    this.form = id;
    this.slice = id;
    this.progress = 0;
    this.forced = null;
    this.progressMarks.clear();
    this.form3OfferPlayed = false;
    this.offer = null; // offers belong between challenges, never during one
    this.agg.resetForm();
    for (const p of this.room.players.values()) {
      p.sufferDone = false; p.bribesThisForm = 0; p.hits = 0; p.lastHitAt = 0; p.prevManualHigh = false;
    }
    if (id === 'bribe') { this.resetBribes(); this.gallery = []; }
    this.phase = FORMS[id].phase;
    this.setStep('INSTRUCT', FORMS[id].rounds[0].subStep);
  }

  private stampForm(id: FormId, result: StampResult) {
    this.stamps = { ...this.stamps, [id]: result };
    this.progress = 1;
    this.broadcastState();
  }

  /** Result line that carries the stamp; the stamp lands in state when the line starts. */
  private async resultLine(id: FormId, beat: string, result: StampResult, g: number) {
    let stamped = false;
    await this.say(beat, g, () => { stamped = true; this.stampForm(id, result); });
    if (!stamped) this.stampForm(id, result);
  }

  /** Formular 2 (v4): Leidensnachweis = complain out loud (mic sufferingPoints), one 10 s round, sticky per phone. */
  private async form1(g: number) {
    const [r] = FORMS.form1.rounds;
    this.enterForm('form1');
    await this.say('form1.instruct', g);
    if (!this.forced) {
      this.setStep('ACTIVE', 'A');
      await this.say('form1.go', g);
      if (!this.forced) await this.window('form1', r, g, () => this.progress >= 1);
    }
    const result: StampResult = this.forced === 'fail' ? 'rejected' : 'approved';
    this.forced = null;
    this.setStep('RESULT', 'A');
    await this.resultLine('form1', result === 'approved' ? 'form1.success' : 'form1.fail', result, g);
    await this.sayOffer('form1.offer', g);
  }

  /** Formular 3: Bestechung = draw a bribe on the phone, judged on-device by MobileCLIP (phones send the verdict). */
  private async bribe(g: number) {
    const [r] = FORMS.bribe.rounds;
    this.enterForm('bribe');
    await this.say('bribe.instruct', g);
    if (!this.forced) {
      this.setStep('ACTIVE', null);
      await this.say('bribe.go', g);
      // ends early once every active phone has handed in its one drawing (after a short minimum)
      const t0 = Date.now();
      const allBribed = () => {
        const act = this.room.connectedPlayers().filter((p) => Date.now() - p.lastSeen < 4000);
        return act.length > 0 && act.every((p) => p.bribesThisForm >= BRIBE_MAX_PER_PLAYER);
      };
      if (!this.forced) await this.window('bribe', r, g, () => this.progress >= 1 || (Date.now() - t0 > 7000 * this.scale && allBribed()));
    }
    const result: StampResult = this.forced === 'fail' ? 'rejected' : 'approved';
    this.forced = null;
    this.pendingBribeLabels = [];
    this.setStep('RESULT', null);
    await this.resultLine('bribe', result === 'approved' ? 'bribe.success' : 'bribe.fail', result, g);
    await this.sayOffer('bribe.offer', g);
  }

  /** Formular 1 (v4, the opener): §12 Lachverbot with jokes + neighbour eye contact. Designed to fail. */
  private async form2(g: number) {
    const [rA, rB] = FORMS.form2.rounds;
    this.enterForm('form2');
    await this.say('form2.instruct', g);
    if (!this.forced) {
      this.setStep('ACTIVE', 'A');
      let ended = false;
      const jokes = (async () => {
        const gap = 900 * this.scale;
        for (const j of FORM2_JOKES) {
          await this.wait(gap, g);
          if (ended || this.forced) break;
          await this.say(j, g);
          if (ended || this.forced) break;
        }
      })().catch(() => {});
      await this.window('form2', rA, g);
      ended = true;
      await jokes;
      this.check(g);
    }
    // fast show: no neighbour round (only runs if FORMS.form2 defines a round B)
    if (!this.forced && rB) {
      this.setStep('INSTRUCT', 'B');
      await this.say('form2.stepB', g);
    }
    if (!this.forced && rB) {
      this.setStep('ACTIVE', 'B');
      await this.window('form2', rB, g);
    }
    // Designed to fail. Only force_success approves it.
    const result: StampResult = this.forced === 'success' ? 'approved' : 'rejected';
    this.forced = null;
    this.setStep('RESULT', rB ? 'B' : 'A');
    await this.resultLine('form2', result === 'rejected' ? 'form2.fail' : 'form2.success', result, g);
    if (result === 'rejected') await this.say('form2.aside', g);
    await this.sayOffer('form2.offer', g);
  }

  /** Formular 4: Lächelpflicht = laugh together; the only form where G.R.A.N.T.'s grumpiness (bar) drops. */
  private async form3(g: number) {
    const [r] = FORMS.form3.rounds;
    this.enterForm('form3');
    await this.say('form3.instruct', g);
    if (!this.forced) {
      this.setStep('ACTIVE', null);
      await this.say('form3.go', g);
      if (!this.forced) {
        // ends once the room has landed enough genuine-laugh hits and the bar has caught up (or time is up)
        await this.window('form3', r, g, () => this.progress >= 1);
      }
    }
    const result: StampResult = this.forced === 'fail' ? 'rejected' : 'approved';
    this.forced = null;
    this.setStep('RESULT', null);
    await this.resultLine('form3', result === 'approved' ? 'form3.success' : 'form3.fail', result, g);
    // fast show: straight into the finale (no last counter-offer)
  }

  private async finale(g: number) {
    this.form = null;
    this.slice = 'finale';
    this.progress = 0;
    this.offer = null;
    this.setPhase('FINALE');
    let prev = 0;
    for (const [beat, p] of FINALE_BEATS) {
      const at = prev;
      await this.say(beat, g, () => { this.setProgress(at); this.broadcastState(); });
      prev = p;
    }
    this.setProgress(1);
    this.slice = null;
    this.setPhase('ARRIVAL');
    await this.say('arrival.train', g);
  }
}
