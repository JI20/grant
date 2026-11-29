// `pnpm stage` — one command for the pitch / audience demo:
//   1. builds the client (single bundle, much lighter than Vite dev for 100+ phones)
//   2. starts the production server on :8080 (serves app, /pitch deck, clips)
//   3. opens a free Cloudflare quick tunnel and prints every link you need.
// Ctrl+C stops everything (including demo bots started from the console).
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';

const PORT = Number(process.env.STAGE_PORT ?? 8080);
const KEY = process.env.CONSOLE_KEY || 'grant';
const kids: ChildProcess[] = [];

function stopAll(code = 0) {
  for (const k of kids) if (k.exitCode == null) k.kill('SIGTERM');
  setTimeout(() => process.exit(code), 300);
}
process.on('SIGINT', () => stopAll(0));
process.on('SIGTERM', () => stopAll(0));

console.log('▶ building client …');
const build = spawnSync('pnpm', ['--filter', '@grant/client', 'build'], { stdio: 'inherit' });
if (build.status !== 0) { console.error('✗ build failed'); process.exit(1); }

console.log(`▶ starting server on :${PORT} …`);
const server = spawn('pnpm', ['--filter', '@grant/server', 'start'], {
  stdio: ['ignore', 'inherit', 'inherit'],
  env: { ...process.env, SERVER_PORT: String(PORT) },
});
kids.push(server);
server.on('exit', (c) => { console.error(`✗ server exited (${c})`); stopAll(1); });

const hasCloudflared = spawnSync('cloudflared', ['--version'], { stdio: 'ignore' }).status === 0;
if (!hasCloudflared) {
  console.log(`\n⚠ cloudflared not found (brew install cloudflared). Local only: http://localhost:${PORT}/pitch/index.html\n`);
} else {
  console.log('▶ opening Cloudflare quick tunnel …');
  const tunnel = spawn('cloudflared', ['tunnel', '--no-autoupdate', '--url', `http://localhost:${PORT}`], { stdio: ['ignore', 'pipe', 'pipe'] });
  kids.push(tunnel);
  let printed = false;
  const onData = (buf: Buffer) => {
    const m = String(buf).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
    if (!m || printed) return;
    printed = true;
    const u = m[0];
    const line = '─'.repeat(64);
    console.log(`\n${line}\n  G.R.A.N.T. is live\n${line}`);
    console.log(`  Deck (projector, F = fullscreen)  ${u}/pitch/index.html`);
    console.log(`  Big screen                        ${u}/screen`);
    console.log(`  Console (teammate phone)          ${u}/console?key=${KEY}`);
    console.log(`  Phones join (QR on the screen)    ${u}/play`);
    console.log(`${line}\n  Console → "14 Demo-Bots" starts the bots. Ctrl+C stops everything.\n${line}\n`);
  };
  tunnel.stdout?.on('data', onData);
  tunnel.stderr?.on('data', onData);
  tunnel.on('exit', (c) => { if (!printed) console.error(`✗ tunnel exited (${c})`); });
}
