// Console driver without a UI.
//   tsx tools/bots/drive.ts --url ws://localhost:8080/ws --key grant next
//   tsx tools/bots/drive.ts start_delay                       (delayMin 7)
//   tsx tools/bots/drive.ts set_threshold eyesDelta=0.1
//   tsx tools/bots/drive.ts say form1.offer
//   tsx tools/bots/drive.ts watch                             (log state + lines)
//   tsx tools/bots/drive.ts auto [--force]                    (start, log until ARRIVAL; --force = force_success each form)
//   tsx tools/bots/drive.ts screen                            (act as a screen: acks say.done after durationMs,
//                                                              logs mesh-wall frames + bribe gallery)
import WebSocket from 'ws';
import { ROOM_ID_DEFAULT, type CmdName, type ServerMsg, type StateMsg } from '@grant/shared';

const argv = process.argv.slice(2);
function flag(name: string, def?: string) {
  const i = argv.indexOf(`--${name}`);
  if (i < 0) return def;
  const v = argv[i + 1];
  argv.splice(i, v && !v.startsWith('--') ? 2 : 1);
  return v && !v.startsWith('--') ? v : 'true';
}
const URL = flag('url', 'ws://localhost:8080/ws')!;
const KEY = flag('key', process.env.CONSOLE_KEY || 'grant')!;
const FORCE = flag('force') === 'true';
const [cmd = 'watch', ...rest] = argv;

const ws = new WebSocket(URL);
const send = (m: unknown) => ws.send(JSON.stringify(m));
const sendCmd = (name: CmdName, args?: Record<string, unknown>) => send({ type: 'cmd', name, args });

let last: StateMsg | null = null;
let lastKey = '';
const t0 = Date.now();
const ts = () => `${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s`;

function logState(s: StateMsg) {
  const key = `${s.phase}|${s.step}|${s.subStep}|${JSON.stringify(s.stamps)}|${s.offer}`;
  if (key !== lastKey) {
    console.log(`${ts()} ▶ ${s.phase} ${s.step ?? '-'} ${s.subStep ?? '-'}  G=${s.grumpiness.toFixed(1)} prog=${s.progress.toFixed(2)} stamps=${JSON.stringify(s.stamps)}${s.offer ? ` offer="${s.offer}"` : ''}`);
    lastKey = key;
  }
}

ws.on('open', () => {
  send({ type: 'join', role: cmd === 'screen' ? 'screen' : 'console', room: ROOM_ID_DEFAULT, key: KEY });
  // keep-alive: the server reaps sockets that stay silent for 45 s
  setInterval(() => send({ type: 'ping', t: Date.now() }), 10_000);
});
ws.on('close', (code, reason) => {
  console.log(`[drive] closed ${code} ${String(reason)}`);
  process.exit(code === 4001 ? 1 : 0);
});

let forcedPhase = '';
const meshStats = { frames: 0, faces: 0, bytes: 0 };
if (cmd === 'screen') {
  setInterval(() => {
    if (meshStats.frames) console.log(`${ts()}   [mesh] ${meshStats.frames} frames/5s · ${meshStats.faces} faces · ${Math.round(meshStats.bytes / 5 / 1024)} KB/s`);
    meshStats.frames = 0; meshStats.bytes = 0;
  }, 5000);
}
ws.on('message', (raw) => {
  const msg = JSON.parse(String(raw)) as ServerMsg;
  if (msg.type === 'mesh') { meshStats.frames++; meshStats.faces = msg.faces.length; meshStats.bytes += String(raw).length; return; }
  if (msg.type === 'bribe') {
    console.log(`${ts()}   🎁 bribe from ${msg.nickname}: ${msg.label} ${Math.round(msg.confidence * 100)} % (+${msg.value}) png=${msg.png.length}B`);
    return;
  }
  if (msg.type === 'welcome') {
    if (cmd === 'watch' || cmd === 'screen') return;
    if (cmd === 'auto') { sendCmd('start_delay', { delayMin: 7 }); return; }
    const args: Record<string, unknown> = {};
    if (cmd === 'set_threshold' && rest[0]) {
      const [k, v] = rest[0].split('=');
      args.key = k; args.value = Number(v);
    } else if (cmd === 'say') args.beatId = rest[0];
    else if (cmd === 'start_delay' && rest[0]) args.delayMin = Number(rest[0]);
    sendCmd(cmd as CmdName, args);
    console.log(`[drive] sent ${cmd} ${JSON.stringify(args)}`);
    setTimeout(() => process.exit(0), 300);
  } else if (msg.type === 'state') {
    last = msg;
    if (cmd === 'watch' || cmd === 'auto') logState(msg);
    if (cmd === 'auto' && FORCE && msg.step === 'ACTIVE' && forcedPhase !== msg.phase) {
      forcedPhase = msg.phase;
      console.log(`${ts()}   (force_success)`);
      sendCmd('force_success');
    }
  } else if (msg.type === 'say') {
    if (cmd === 'watch' || cmd === 'auto') console.log(`${ts()}   💬 [${msg.kind}/${msg.emotion}${msg.actions.length ? ' ' + msg.actions.join(',') : ''}] ${msg.text}${msg.audio ? `  (${msg.audio})` : ''}`);
    if (cmd === 'screen') setTimeout(() => send({ type: 'say.done', id: msg.id }), msg.durationMs);
    if (cmd === 'auto' && last?.phase === 'ARRIVAL') {
      setTimeout(() => {
        console.log(`${ts()} ✔ reached ARRIVAL  G=${last?.grumpiness}`);
        process.exit(0);
      }, msg.durationMs + 500);
    }
  } else if (msg.type === 'thresholds') {
    console.log(`${ts()}   thresholds ${JSON.stringify(msg.thresholds)}`);
  }
});
