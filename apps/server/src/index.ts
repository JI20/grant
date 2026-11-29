// G.R.A.N.T. game server: Fastify (static client + clips + tts) and the /ws game socket.
import './engine/loadEnv';
import Fastify, { type FastifyRequest } from 'fastify';
import fastifyStatic from '@fastify/static';
import { WebSocketServer } from 'ws';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { ROOM_ID_DEFAULT, type ClientMsg, type Role } from '@grant/shared';
import { createBrain } from './brain';
import { registerVoiceRoutes } from './voice';
import { Room, type Client } from './room';
import { Engine } from './engine/machine';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.SERVER_PORT || process.env.PORT || 8080);
const ROOM_ID = process.env.ROOM_ID || ROOM_ID_DEFAULT;
const CONSOLE_KEY = process.env.CONSOLE_KEY || 'grant';
const RAW_PUBLIC_URL = (process.env.PUBLIC_URL ?? '').trim();
const PUBLIC_URL = /your-public-url/.test(RAW_PUBLIC_URL) ? '' : RAW_PUBLIC_URL.replace(/\/+$/, '');
const TIME_SCALE = Number(process.env.TIME_SCALE ?? 1) || 1;
const SUFFERING_TARGET = Number(process.env.SUFFERING_TARGET ?? 1.5) || 1.5; // v4: voice complaint points per phone
const CLIENT_DIST = resolve(__dirname, '../../client/dist');
const CLIPS_DIR = resolve(__dirname, '../public/clips');

mkdirSync(CLIPS_DIR, { recursive: true });

const room = new Room(ROOM_ID);
const brain = await createBrain();
const engine = new Engine({ brain, room, timeScale: TIME_SCALE, sufferingTarget: SUFFERING_TARGET });

const app = Fastify({ logger: false, trustProxy: true });

app.get('/healthz', async () => ({ ok: true, room: ROOM_ID, phase: engine.phase, players: engine.stats.players }));

function joinUrlFor(req: FastifyRequest): string {
  if (PUBLIC_URL) return `${PUBLIC_URL}/play`;
  const h = req.headers;
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.split(',')[0]?.trim();
  const host = first(h['x-forwarded-host']) || first(h.host) || `localhost:${PORT}`;
  const isLocal = /^(localhost|127\.|\[::1\]|0\.0\.0\.0)/.test(host);
  const proto = first(h['x-forwarded-proto']) || (isLocal ? 'http' : 'https');
  return `${proto}://${host}/play`;
}

app.get('/api/info', async (req) => ({
  room: ROOM_ID,
  joinUrl: joinUrlFor(req),
  publicUrl: PUBLIC_URL || null,
}));
app.get('/api/beats', async () => engine.beats());
app.get('/api/state', async () => engine.stateMsg());

await app.register(fastifyStatic, { root: CLIPS_DIR, prefix: '/clips/', decorateReply: true });
await registerVoiceRoutes(app);

if (existsSync(CLIENT_DIST)) {
  await app.register(fastifyStatic, { root: CLIENT_DIST, prefix: '/', decorateReply: false, wildcard: false });
  app.setNotFoundHandler((req, reply) => {
    const u = req.url;
    if (req.method === 'GET' && !/^\/(ws|tts|clips|api|healthz)\b/.test(u)) {
      return reply.type('text/html').sendFile('index.html', CLIENT_DIST);
    }
    return reply.code(404).send({ error: 'not found' });
  });
} else {
  app.get('/', async () => ({ ok: true, hint: 'client not built: run `pnpm build`, or use `pnpm dev` (Vite on :5173)' }));
}

// ------------------------------------------------------------------ WebSocket

// 600 KB: bribe drawings are PNG data URLs (~5–60 KB typical, hard cap 500 KB in the engine).
const wss = new WebSocketServer({ noServer: true, maxPayload: 600 * 1024 });
app.server.on('upgrade', (req, socket, head) => {
  if (!req.url?.startsWith('/ws')) { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

const ROLES: Role[] = ['player', 'screen', 'console'];
const ID_RE = /^[A-Za-z0-9_-]{4,64}$/;

function handle(c: Client, msg: ClientMsg) {
  const now = Date.now();
  c.lastMsgAt = now;
  switch (msg.type) {
    case 'ping':
      room.send(c, { type: 'pong', t: Number(msg.t) || now, serverTime: now });
      return;

    case 'join': {
      if (!ROLES.includes(msg.role)) return;
      if (msg.role === 'console' && msg.key !== CONSOLE_KEY) {
        console.warn('[ws] console join with bad key');
        c.ws.close(4001, 'bad console key');
        return;
      }
      c.role = msg.role;
      let playerId: string | undefined;
      let rec: ReturnType<typeof room.upsertPlayer> | undefined;
      if (msg.role === 'player') {
        playerId = c.playerId ?? (typeof msg.playerId === 'string' && ID_RE.test(msg.playerId) ? msg.playerId : randomUUID());
        c.playerId = playerId;
        rec = room.upsertPlayer(playerId, typeof msg.nickname === 'string' ? msg.nickname : undefined, msg.caps, now);
      }
      room.send(c, {
        type: 'welcome', role: msg.role, playerId, serverTime: now, thresholds: engine.thresholds,
        ...(rec ? { color: rec.color, nickname: rec.nickname } : {}),
      });
      room.send(c, engine.stateMsg(now));
      if (msg.role === 'screen') {
        const cur = engine.currentSay();
        if (cur) room.send(c, cur);
        for (const b of engine.galleryItems()) room.send(c, b);
      }
      if (msg.role === 'player') {
        engine.onPlayerJoined();
        engine.broadcastState(); // roster changed: lobby bubbles pop in right away
      }
      return;
    }

    case 'heartbeat': {
      if (c.role !== 'player' || !c.playerId) return;
      const p = room.players.get(c.playerId);
      if (p) { p.lastSeen = now; p.connected = true; }
      return;
    }

    case 'player.metrics':
      if (c.role !== 'player' || !c.playerId) return;
      engine.onMetrics(c.playerId, { ...msg, playerId: c.playerId });
      return;

    case 'player.mesh':
      if (c.role !== 'player' || !c.playerId) return;
      engine.onMesh(c.playerId, msg);
      return;

    case 'player.drawing':
      if (c.role !== 'player' || !c.playerId) return;
      engine.onDrawing(c.playerId, msg);
      return;

    case 'say.done':
      if (c.role !== 'screen' || typeof msg.id !== 'string') return;
      engine.onSayDone(msg.id);
      return;

    case 'cmd':
      if (c.role !== 'console') return;
      engine.command(msg.name, msg.args && typeof msg.args === 'object' ? msg.args : {});
      return;
  }
}

wss.on('connection', (ws) => {
  const c: Client = { ws, role: null, lastMsgAt: Date.now() };
  room.clients.add(c);
  ws.on('message', (raw) => {
    let msg: ClientMsg;
    try { msg = JSON.parse(String(raw)); } catch { return; }
    if (!msg || typeof msg !== 'object' || typeof (msg as { type?: unknown }).type !== 'string') return;
    try { handle(c, msg); } catch (e) { console.error('[ws] handler error', e); }
  });
  ws.on('close', () => {
    room.dropClient(c);
    engine.broadcastState();
  });
  ws.on('error', () => { /* close follows */ });
});

// Keep tunnels from dropping idle sockets; reap dead ones.
setInterval(() => {
  const now = Date.now();
  for (const c of room.clients) {
    if (now - c.lastMsgAt > 45_000) { try { c.ws.terminate(); } catch { /* */ } continue; }
    try { c.ws.ping(); } catch { /* */ }
  }
}, 15_000);

engine.start();

process.on('unhandledRejection', (e) => console.error('[grant] unhandledRejection', e));
process.on('uncaughtException', (e) => console.error('[grant] uncaughtException', e));

await app.listen({ port: PORT, host: '0.0.0.0' });
console.log(`[grant] server on http://localhost:${PORT}  room=${ROOM_ID}  console key=${CONSOLE_KEY === 'grant' ? 'grant (default)' : '***'}${TIME_SCALE !== 1 ? `  TIME_SCALE=${TIME_SCALE}` : ''}`);
console.log(`[grant] join: ${PUBLIC_URL ? PUBLIC_URL + '/play' : '(derived from request host)'}   console: /console?key=…`);
