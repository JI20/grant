// Minimal Phase-0 server (agent A owns and extends this file).
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import { WebSocketServer, type WebSocket } from 'ws';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { DEFAULT_THRESHOLDS, type ClientMsg, type ServerMsg } from '@grant/shared';
import { registerVoiceRoutes } from './voice';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 8080);
const CLIENT_DIST = resolve(__dirname, '../../client/dist');
const CLIPS_DIR = resolve(__dirname, '../public/clips');

const app = Fastify({ logger: false });

app.get('/healthz', async () => ({ ok: true }));

await app.register(fastifyStatic, { root: CLIPS_DIR, prefix: '/clips/', decorateReply: true });
await registerVoiceRoutes(app);

if (existsSync(CLIENT_DIST)) {
  await app.register(fastifyStatic, { root: CLIENT_DIST, prefix: '/', decorateReply: false, wildcard: false });
  app.setNotFoundHandler((req, reply) => {
    if (req.method === 'GET' && !req.url.startsWith('/ws') && !req.url.startsWith('/tts') && !req.url.startsWith('/clips')) {
      return reply.type('text/html').sendFile('index.html', CLIENT_DIST);
    }
    return reply.code(404).send({ error: 'not found' });
  });
}

const wss = new WebSocketServer({ noServer: true });
app.server.on('upgrade', (req, socket, head) => {
  if (!req.url?.startsWith('/ws')) return socket.destroy();
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

function send(ws: WebSocket, msg: ServerMsg) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

wss.on('connection', (ws) => {
  ws.on('message', (raw) => {
    let msg: ClientMsg;
    try { msg = JSON.parse(String(raw)); } catch { return; }
    if (msg.type === 'join') {
      send(ws, {
        type: 'welcome', role: msg.role,
        playerId: msg.role === 'player' ? (msg.playerId ?? randomUUID()) : undefined,
        serverTime: Date.now(), thresholds: DEFAULT_THRESHOLDS,
      });
    } else if (msg.type === 'ping') {
      send(ws, { type: 'pong', t: msg.t, serverTime: Date.now() });
    }
  });
});

await app.listen({ port: PORT, host: '0.0.0.0' });
console.log(`[grant] server on http://localhost:${PORT}`);
