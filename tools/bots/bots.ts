// N fake phones for testing only.  pnpm bots --n 30 --url ws://localhost:8080/ws [--churn] [--quiet] [--no-mesh] [--no-draw]
//   [--names demo] [--stagger 1800-2800] [--lazy 0.35]
// Pitch audience: pnpm demo:bots  (14 bots with natural names, joining one by one over ~30 s, a bit less perfect)
// v4: laughing slips in Formular 1 (§12), complaining out loud (mic level) in Formular 2, doodled bribes (PNG) in
// FORM_BRIBE, genuine-laugh pulses (ECHT <-> neutral, some FAKE) in Formular 4, synthetic face meshes throughout.
import WebSocket from 'ws';
import {
  HEARTBEAT_MS, MESH_HZ, METRICS_HZ, PHASE_FORM, ROOM_ID_DEFAULT,
  type FaceState, type ServerMsg, type StateMsg, type SubStep,
} from '@grant/shared';
import { synthMesh } from './face';
import { DOODLES, doodle, type Doodle } from './png';

function arg(name: string, def?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  if (i >= 0) return process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : 'true';
  return def;
}

const N = Number(arg('n', '10'));
const URL = arg('url', 'ws://localhost:8080/ws')!;
const ROOM = arg('room', ROOM_ID_DEFAULT)!;
const CHURN = arg('churn') === 'true';
const QUIET = arg('quiet') === 'true';
const MESH = arg('no-mesh') !== 'true';
const DRAW = arg('no-draw') !== 'true';
const NAMES = arg('names', 'bavarian');
/** gap between bot joins: "min-max" ms (random) or a single number; default 40 ms (all at once). */
const STAGGER = (arg('stagger', '40') ?? '40').split('-').map(Number).filter((x) => Number.isFinite(x) && x >= 0);
/** 0..1: how sloppy the bots are (shyer, quieter, fewer laughs/drawings) so the real phones matter. */
const LAZY = Math.max(0, Math.min(1, Number(arg('lazy', '0')) || 0));

const BAVARIAN = ['Sepp', 'Vroni', 'Resi', 'Hias', 'Wastl', 'Burgi', 'Xaver', 'Kathi', 'Loisl', 'Zenzi', 'Maxl', 'Gretl', 'Toni', 'Fanny', 'Beni'];
// pitch audience: natural German/Bavarian first names
const DEMO = ['Sepp', 'Resi', 'Lukas', 'Anna', 'Maxi', 'Leonie', 'Hias', 'Vroni', 'Lena', 'Ben', 'Mia', 'Felix', 'Zenzi', 'Wastl', 'Paul', 'Emma', 'Toni', 'Sophie'];
const FIRST = NAMES === 'demo' ? DEMO : BAVARIAN;
const nick = (i: number) => `${FIRST[i % FIRST.length]}${i >= FIRST.length ? Math.floor(i / FIRST.length) : ''}`;

let idMismatch = 0;
let reconnects = 0;
const drawStats = { sent: 0, results: 0, accepted: 0, labels: new Map<string, number>() };
const DOODLE_WEIGHTS: Doodle[] = ['heart', 'heart', 'sun', 'beer', 'beer', 'house', 'scribble'];

class Bot {
  ws: WebSocket | null = null;
  playerId: string | undefined;
  state: StateMsg | null = null;
  points = 0;
  roundKey = '';
  activeSince = 0;
  face: FaceState = 'neutral';
  faceUntil = 0;
  laughPending = false;
  rate = 0.15 + Math.random() * 0.35; // suffering points per second
  shy = Math.random() < 0.15 + LAZY * 0.3;
  grumpiness = 0.45 + Math.random() * 0.5; // unused since v4 (kept for mesh colouring)
  loudness = (0.25 + Math.random() * 0.55) * (1 - LAZY * 0.4);  // how loud this bot complains (voice form)
  seed = Math.random() * 100;
  drawPlan: number[] = [];               // ms after ACTIVE start to submit bribes
  laughsLeft = 0;                        // v7 smile form: 1–3 genuine laughs per bot, spread over the window
  nextLaughAt = 0;
  crackAt = 0;                           // v7 Lachverbot: when this bot cracks (ms after ACTIVE), 0 = never
  drawKey = '';
  timer: ReturnType<typeof setInterval> | null = null;
  hb: ReturnType<typeof setInterval> | null = null;
  meshTimer: ReturnType<typeof setInterval> | null = null;

  constructor(readonly i: number) {}

  connect() {
    const ws = new WebSocket(URL);
    this.ws = ws;
    ws.on('open', () => {
      ws.send(JSON.stringify({
        type: 'join', role: 'player', room: ROOM, playerId: this.playerId, nickname: nick(this.i),
        caps: { camera: true, mic: true, motion: false },
      }));
    });
    ws.on('message', (raw) => {
      const msg = JSON.parse(String(raw)) as ServerMsg;
      if (msg.type === 'welcome') {
        if (this.playerId && msg.playerId !== this.playerId) idMismatch++;
        this.playerId = msg.playerId;
      } else if (msg.type === 'state') {
        this.state = msg;
      } else if (msg.type === 'drawing.result' && msg.final) {
        drawStats.results++;
        if (msg.accepted) drawStats.accepted++;
        drawStats.labels.set(msg.label, (drawStats.labels.get(msg.label) ?? 0) + 1);
      }
    });
    ws.on('close', () => this.stopLoops());
    ws.on('error', () => {});
    this.timer = setInterval(() => this.metricsTick(), 1000 / METRICS_HZ);
    if (MESH) this.meshTimer = setInterval(() => this.meshTick(), 1000 / MESH_HZ);
    this.hb = setInterval(() => {
      if (this.playerId && ws.readyState === ws.OPEN && this.state?.step !== 'ACTIVE') {
        ws.send(JSON.stringify({ type: 'heartbeat', playerId: this.playerId, t: Date.now() }));
      }
    }, HEARTBEAT_MS);
  }

  stopLoops() {
    if (this.timer) clearInterval(this.timer);
    if (this.hb) clearInterval(this.hb);
    if (this.meshTimer) clearInterval(this.meshTimer);
    this.timer = this.hb = this.meshTimer = null;
  }

  reconnect() {
    reconnects++;
    this.stopLoops();
    try { this.ws?.close(); } catch { /* */ }
    setTimeout(() => this.connect(), 300 + Math.random() * 1000);
  }

  meshTick() {
    const ws = this.ws;
    if (!ws || ws.readyState !== ws.OPEN || !this.playerId || this.shy && Math.random() < 0.5) return;
    const state: FaceState = this.state?.step === 'ACTIVE' ? this.face : 'neutral';
    const pts = synthMesh(state, Date.now(), this.seed);
    ws.send(JSON.stringify({ type: 'player.mesh', playerId: this.playerId, t: Date.now(), pts, state, grumpy: state === 'grumpy' ? this.grumpiness : 0 }));
  }

  /**
   * FORM_BRIBE: doodle 1–2 bribes at random times during ACTIVE. Real phones judge drawings on-device
   * (MobileCLIP); bots can't run the model, so they send the verdict a phone would produce for the doodle.
   */
  drawTick(now: number, elapsed: number, key: string) {
    if (!DRAW || !this.playerId || !this.ws) return;
    if (this.drawKey !== key) {
      this.drawKey = key;
      const first = 2500 + Math.random() * 9000;
      // fast show: exactly one drawing per phone; shy/lazy bots sometimes hand in nothing
      this.drawPlan = (this.shy && Math.random() < 0.5) || Math.random() < LAZY * 0.3 ? [] : [first];
    }
    while (this.drawPlan.length && elapsed >= this.drawPlan[0]) {
      this.drawPlan.shift();
      const kind = DOODLE_WEIGHTS[Math.floor(Math.random() * DOODLE_WEIGHTS.length)] ?? DOODLES[0];
      const png = doodle(kind);
      const drawingId = `${this.playerId.slice(0, 6)}-${now.toString(36)}`;
      const label = kind === 'scribble' ? 'unknown' : kind;
      const confidence = Math.round((0.72 + Math.random() * 0.27) * 1000) / 1000;
      const runnerUp = DOODLES.filter((d) => d !== kind && d !== 'scribble')[Math.floor(Math.random() * 3)] ?? 'sun';
      const top = label === 'unknown'
        ? [{ label: runnerUp, p: 0.03 }]
        : [{ label, p: confidence }, { label: runnerUp, p: Math.round((1 - confidence) * 800) / 1000 }];
      const ws = this.ws;
      setTimeout(() => {
        if (ws.readyState !== ws.OPEN) return;
        drawStats.sent++;
        ws.send(JSON.stringify({
          type: 'player.drawing', playerId: this.playerId, t: Date.now(), drawingId, png, final: true,
          label, confidence, top, judgedBy: 'device',
        }));
      }, 1200 + Math.random() * 3000); // "drawing time"
    }
  }

  metricsTick() {
    const s = this.state;
    const ws = this.ws;
    if (!s || !ws || ws.readyState !== ws.OPEN || !this.playerId || s.step !== 'ACTIVE') return;
    const form = PHASE_FORM[s.phase] ?? null;
    if (!form) return;
    const now = Date.now();
    const key = `${s.phase}/${s.subStep}`;
    if (key !== this.roundKey) {
      this.roundKey = key; this.points = 0; this.activeSince = now; this.face = 'neutral'; this.faceUntil = 0;
      this.drawKey = ''; // new round (also in a repeated show) -> plan a fresh drawing
      // Lachverbot: most hold out a while, some crack at a joke (later = more likely), a few never laugh
      this.crackAt = Math.random() < (this.shy ? 0.35 : 0.75) ? 2500 + Math.random() * 9000 : 0;
      // Lächelpflicht: warm up first, then 1–3 real laughs with pauses in between
      this.laughsLeft = this.shy ? (Math.random() < 0.6 ? 1 : 0) : 1 + Math.floor(Math.random() * (2.4 - LAZY));
      this.nextLaughAt = 1500 + Math.random() * 5500 * (1 + LAZY);
    }
    const dt = 1 / METRICS_HZ;
    const elapsed = now - this.activeSince;
    const subStep: SubStep = s.subStep;
    const m: Record<string, unknown> = { type: 'player.metrics', playerId: this.playerId, t: now, form, subStep };

    if (form === 'form1') {
      // complain out loud: bursts of loud talking with pauses; points = level above floor + margin, per second
      const talking = Math.sin(now / (380 + this.seed * 3) + this.seed) > -0.35;
      const ramp = Math.min(1, elapsed / 1500);
      const level = Math.max(0, Math.min(1, (talking ? this.loudness * ramp * (this.shy ? 0.35 : 1) : 0.03) + (Math.random() - 0.5) * 0.08));
      this.points += Math.max(0, level - 0.08) * dt;
      this.face = 'neutral';
      m.level = Math.round(level * 100) / 100;
      m.sufferingPoints = Math.round(this.points * 100) / 100;
    } else if (form === 'bribe') {
      this.face = 'neutral';
      this.drawTick(now, elapsed, key);
    } else if (form === 'form2') {
      // straight faces until the bot cracks; then a short laugh (and sometimes a second one later)
      let laugh = false;
      if (this.crackAt && elapsed >= this.crackAt && now > this.faceUntil) {
        laugh = true;
        this.face = 'laughing';
        this.faceUntil = now + 700 + Math.random() * 900;
        this.crackAt = Math.random() < 0.35 ? elapsed + 3000 + Math.random() * 4000 : 0;
      } else if (now > this.faceUntil) this.face = 'neutral';
      if (subStep === 'B' && Math.random() < 0.04) laugh = true;
      m.laugh = laugh;
      m.state = this.face === 'laughing' ? 'laughing' : 'neutral';
      m.smile = this.face === 'laughing' ? 0.7 + Math.random() * 0.3 : Math.random() * 0.2;
      m.level = this.face === 'laughing' ? 0.4 : 0.05;
    } else if (form === 'form3') {
      // laugh together: each bot laughs 1–3 times (sometimes a fake smile first), spread over the window
      if (now > this.faceUntil && this.face !== 'neutral') {
        this.face = 'neutral';
      } else if (this.face === 'neutral' && this.laughsLeft > 0 && elapsed >= this.nextLaughAt) {
        if (Math.random() < 0.12 + LAZY * 0.1) {
          this.face = 'FAKE';                       // polite mouth-only smile, not counted
          this.faceUntil = now + 1200 + Math.random() * 800;
          this.nextLaughAt = elapsed + 2200 + Math.random() * 1500;
        } else {
          this.face = 'ECHT';                       // a real laugh = one hit on the grumpiness bar
          this.faceUntil = now + 800 + Math.random() * 1000;
          this.laughsLeft--;
          this.nextLaughAt = elapsed + 2500 + Math.random() * 4000 * (1 + LAZY);
        }
      }
      m.state = this.face;
      m.smile = this.face === 'neutral' ? 0.1 : 0.7;
      m.eyes = this.face === 'ECHT' ? 0.2 : 0.02;
    }
    ws.send(JSON.stringify(m));
  }
}

const bots = Array.from({ length: N }, (_, i) => new Bot(i));
{
  const [lo, hi = lo] = STAGGER.length ? STAGGER : [40];
  let at = 0;
  bots.forEach((b, i) => {
    if (i > 0) at += lo + Math.random() * Math.max(0, hi - lo);
    setTimeout(() => {
      b.connect();
      if (!QUIET || STAGGER[0] > 500) console.log(`[bots] ${nick(i)} joined (${i + 1}/${N})`);
    }, at);
  });
}

if (CHURN) {
  setInterval(() => {
    const b = bots[Math.floor(Math.random() * bots.length)];
    if (b.playerId) b.reconnect();
  }, 3000);
}

let lastLine = '';
setInterval(() => {
  const s = bots.find((b) => b.state)?.state;
  if (!s || QUIET) return;
  const line = `[bots] ${N} bots · ${s.phase} ${s.step ?? '-'} ${s.subStep ?? '-'} · G=${s.grumpiness.toFixed(1)} · prog=${s.progress.toFixed(2)} · active=${s.room.active} suffering=${s.room.suffering.toFixed(2)} hits=${s.room.hits ?? 0}/${s.room.hitsTarget ?? 0} bribes=${s.room.bribes ?? 0}/${(s.room.bribeValue ?? 0).toFixed(2)} meshes=${s.room.meshes ?? 0} laughing=${s.room.laughing} viol=${s.room.violations} echt=${s.room.echt} fake=${s.room.fake}${CHURN ? ` · reconnects=${reconnects} idMismatch=${idMismatch}` : ''}`;
  if (line !== lastLine) console.log(line);
  lastLine = line;
}, 1000);

process.on('SIGINT', () => {
  console.log(`\n[bots] bye · reconnects=${reconnects} idMismatch=${idMismatch} · drawings sent=${drawStats.sent} results=${drawStats.results} accepted=${drawStats.accepted} labels=${JSON.stringify(Object.fromEntries(drawStats.labels))}`);
  bots.forEach((b) => { b.stopLoops(); b.ws?.close(); });
  process.exit(0);
});
