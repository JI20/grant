// N fake phones for testing only.  pnpm bots --n 30 --url ws://localhost:8080/ws [--churn] [--quiet] [--no-mesh] [--no-draw]
// v2: grumpy faces in form 1, doodled bribes (PNG) in FORM_BRIBE, synthetic face meshes for the screen's mesh wall.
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

const FIRST = ['Sepp', 'Vroni', 'Resi', 'Hias', 'Wastl', 'Burgi', 'Xaver', 'Kathi', 'Loisl', 'Zenzi', 'Maxl', 'Gretl', 'Toni', 'Fanny', 'Beni'];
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
  shy = Math.random() < 0.15;
  grumpiness = 0.45 + Math.random() * 0.5; // how grumpy this bot can look
  seed = Math.random() * 100;
  drawPlan: number[] = [];               // ms after ACTIVE start to submit bribes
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
      this.drawPlan = this.shy ? [] : Math.random() < 0.4 ? [first, first + 5000 + Math.random() * 6000] : [first];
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
    if (key !== this.roundKey) { this.roundKey = key; this.points = 0; this.activeSince = now; this.face = 'neutral'; }
    const dt = 1 / METRICS_HZ;
    const elapsed = now - this.activeSince;
    const subStep: SubStep = s.subStep;
    const m: Record<string, unknown> = { type: 'player.metrics', playerId: this.playerId, t: now, form, subStep };

    if (form === 'form1') {
      // grumpiest face: ramps up over ~2 s, wobbles; points = time spent above the grumpy threshold
      const ramp = Math.min(1, elapsed / 2000);
      const grumpy = Math.max(0, Math.min(1, this.grumpiness * ramp * (this.shy ? 0.4 : 1) + (Math.random() - 0.5) * 0.15));
      if (grumpy >= 0.35) this.points += grumpy * dt;
      this.face = grumpy >= 0.35 ? 'grumpy' : 'neutral';
      m.grumpy = Math.round(grumpy * 100) / 100;
      m.state = this.face;
      m.sufferingPoints = Math.round(this.points * 100) / 100;
    } else if (form === 'bribe') {
      this.face = 'neutral';
      this.drawTick(now, elapsed, key);
    } else if (form === 'form2') {
      const p = subStep === 'B' ? 0.05 : 0.008;
      const laugh = Math.random() < p;
      m.laugh = laugh;
      m.state = laugh ? 'laughing' : 'neutral';
      m.smile = laugh ? 0.7 + Math.random() * 0.3 : Math.random() * 0.2;
      m.level = laugh ? 0.4 : 0.05;
    } else if (form === 'form3') {
      if (now > this.faceUntil) {
        const pEcht = Math.min(0.92, 0.1 + elapsed / 25000);
        const r = Math.random();
        this.face = r < pEcht ? 'ECHT' : r < pEcht + 0.15 ? 'FAKE' : 'neutral';
        if (this.shy && Math.random() < 0.5) this.face = 'neutral';
        this.faceUntil = now + 800 + Math.random() * 1500;
      }
      m.state = this.face;
      m.smile = this.face === 'neutral' ? 0.1 : 0.7;
      m.eyes = this.face === 'ECHT' ? 0.2 : 0.02;
    }
    ws.send(JSON.stringify(m));
  }
}

const bots = Array.from({ length: N }, (_, i) => new Bot(i));
bots.forEach((b, i) => setTimeout(() => b.connect(), i * 40));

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
  const line = `[bots] ${N} bots · ${s.phase} ${s.step ?? '-'} ${s.subStep ?? '-'} · G=${s.grumpiness.toFixed(1)} · prog=${s.progress.toFixed(2)} · active=${s.room.active} suffering=${s.room.suffering.toFixed(2)} grumpy=${s.room.grumpy ?? 0} bribes=${s.room.bribes ?? 0}/${(s.room.bribeValue ?? 0).toFixed(2)} meshes=${s.room.meshes ?? 0} laughing=${s.room.laughing} viol=${s.room.violations} echt=${s.room.echt} fake=${s.room.fake}${CHURN ? ` · reconnects=${reconnects} idMismatch=${idMismatch}` : ''}`;
  if (line !== lastLine) console.log(line);
  lastLine = line;
}, 1000);

process.on('SIGINT', () => {
  console.log(`\n[bots] bye · reconnects=${reconnects} idMismatch=${idMismatch} · drawings sent=${drawStats.sent} results=${drawStats.results} accepted=${drawStats.accepted} labels=${JSON.stringify(Object.fromEntries(drawStats.labels))}`);
  bots.forEach((b) => { b.stopLoops(); b.ws?.close(); });
  process.exit(0);
});
