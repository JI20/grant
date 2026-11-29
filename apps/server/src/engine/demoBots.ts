// v6: demo bots launched from the console (judge demo / fallback when the room is empty).
// Spawns the regular bot script as a child process against this very server.
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(here, '../../../..');
const BOTS = resolve(ROOT, 'tools/bots/bots.ts');
const TSX = resolve(ROOT, 'node_modules/.bin/tsx');

let child: ChildProcess | null = null;
let count = 0;

export function demoBotsRunning(): number {
  return child && child.exitCode == null ? count : 0;
}

export function startDemoBots(port: number, n = 14): boolean {
  stopDemoBots();
  if (!existsSync(BOTS) || !existsSync(TSX)) {
    console.warn('[bots] tools/bots/bots.ts or tsx not found — demo bots unavailable here');
    return false;
  }
  const args = [BOTS, '--n', String(Math.max(1, Math.min(200, Math.round(n)))), '--names', 'demo',
    '--stagger', '1800-2800', '--lazy', '0.35', '--quiet', '--url', `ws://127.0.0.1:${port}/ws`];
  child = spawn(TSX, args, { cwd: ROOT, stdio: 'ignore' });
  count = n;
  child.on('exit', () => { child = null; count = 0; });
  console.log(`[bots] started ${n} demo bots`);
  return true;
}

export function stopDemoBots() {
  if (child && child.exitCode == null) {
    child.kill('SIGTERM');
    console.log('[bots] stopped demo bots');
  }
  child = null;
  count = 0;
}

for (const sig of ['SIGINT', 'SIGTERM', 'exit'] as const) process.once(sig, () => { stopDemoBots(); if (sig !== 'exit') process.exit(0); });
