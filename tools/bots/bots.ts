// N fake phones for testing only.  pnpm bots --n 30 --url ws://localhost:8080/ws [--churn] [--quiet]
import WebSocket from 'ws';
import {
  HEARTBEAT_MS, METRICS_HZ, ROOM_ID_DEFAULT,
  type FaceState, type FormId, type Phase, type ServerMsg, type StateMsg, type SubStep,
} from '@grant/shared';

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

const FIRST = ['Sepp', 'Vroni', 'Resi', 'Hias', 'Wastl', 'Burgi', 'Xaver', 'Kathi', 'Loisl', 'Zenzi', 'Maxl', 'Gretl', 'Toni', 'Fanny', 'Beni'];
const nick = (i: number) => `${FIRST[i % FIRST.length]}${i >= FIRST.length ? Math.floor(i / FIRST.length) : ''}`;

const PHASE_FORM: Partial<Record<Phase, FormId>> = { FORM1_SUFFERING: 'form1', FORM2_NO_LAUGH: 'form2', FORM3_SMILE: 'form3' };

let idMismatch = 0;
let reconnects = 0;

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
  timer: ReturnType<typeof setInterval> | null = null;
  hb: ReturnType<typeof setInterval> | null = null;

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
      }
    });
    ws.on('close', () => this.stopLoops());
    ws.on('error', () => {});
    this.timer = setInterval(() => this.metricsTick(), 1000 / METRICS_HZ);
    this.hb = setInterval(() => {
      if (this.playerId && ws.readyState === ws.OPEN && this.state?.step !== 'ACTIVE') {
        ws.send(JSON.stringify({ type: 'heartbeat', playerId: this.playerId, t: Date.now() }));
      }
    }, HEARTBEAT_MS);
  }

  stopLoops() {
    if (this.timer) clearInterval(this.timer);
    if (this.hb) clearInterval(this.hb);
    this.timer = this.hb = null;
  }

  reconnect() {
    reconnects++;
    this.stopLoops();
    try { this.ws?.close(); } catch { /* */ }
    setTimeout(() => this.connect(), 300 + Math.random() * 1000);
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
      const level = s.speaking ? 0 : Math.max(0, this.rate * (0.6 + Math.random() * 0.8) * (this.shy ? 0.2 : 1));
      this.points += level * dt * (subStep === 'B' ? 1.3 : 1);
      m.level = Math.min(1, level * 2);
      m.sufferingPoints = Math.round(this.points * 100) / 100;
      m.state = 'neutral';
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
  const line = `[bots] ${N} bots · ${s.phase} ${s.step ?? '-'} ${s.subStep ?? '-'} · G=${s.grumpiness.toFixed(1)} · prog=${s.progress.toFixed(2)} · active=${s.room.active} suffering=${s.room.suffering.toFixed(2)} laughing=${s.room.laughing} viol=${s.room.violations} echt=${s.room.echt} fake=${s.room.fake}${CHURN ? ` · reconnects=${reconnects} idMismatch=${idMismatch}` : ''}`;
  if (line !== lastLine) console.log(line);
  lastLine = line;
}, 1000);

process.on('SIGINT', () => {
  console.log(`\n[bots] bye · reconnects=${reconnects} idMismatch=${idMismatch}`);
  bots.forEach((b) => { b.stopLoops(); b.ws?.close(); });
  process.exit(0);
});
