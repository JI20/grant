// pnpm clips [--force] [--only <prefix>]
// Renders every scripted + canned line through the TTS adapter into apps/server/public/clips/<id>.<ext>
// and writes manifest.json with real durations. Unchanged lines (same text + voice) are skipped.
import { existsSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadScript } from '../../apps/server/src/brain/script';
import { CLIPS_DIR, MANIFEST_PATH, loadManifest, type Manifest } from '../../apps/server/src/voice/clips';
import { getTtsConfig, renderTts } from '../../apps/server/src/voice/tts';

try { process.loadEnvFile(resolve(import.meta.dirname, '../../.env')); } catch { /* no .env */ }

const argv = process.argv.slice(2);
const force = argv.includes('--force');
const onlyIdx = argv.indexOf('--only');
const only = onlyIdx >= 0 ? argv[onlyIdx + 1] : undefined;

const cfg = await getTtsConfig();
if (cfg.provider === 'none') {
  console.error('[clips] no TTS available (set TTS_PROVIDER or run on macOS with `say`). Nothing rendered.');
  process.exit(0);
}
const voiceKey = `${cfg.provider}:${cfg.voice}+${cfg.voiceDe ?? ""}:${cfg.rate}`;
console.log(`[clips] provider=${cfg.provider} voice="${cfg.voice}" de="${cfg.voiceDe ?? ""}" rate=${cfg.rate}`);

const lines = loadScript();
const old = loadManifest(true);
const next: Manifest = {};
let rendered = 0, skipped = 0, failed = 0;

for (const line of lines) {
  if (only && !line.id.startsWith(only)) { if (old[line.id]) next[line.id] = old[line.id]; continue; }
  const prev = old[line.id];
  if (!force && prev && prev.text === line.text && prev.voice === voiceKey && existsSync(resolve(CLIPS_DIR, prev.file))) {
    next[line.id] = prev; skipped++; continue;
  }
  const r = await renderTts(line.text, resolve(CLIPS_DIR, line.id), cfg);
  if (!r) { failed++; console.warn(`  ✗ ${line.id}`); continue; }
  const file = `${line.id}.${r.ext}`;
  next[line.id] = { file, durationMs: r.durationMs, text: line.text, voice: voiceKey };
  rendered++;
  console.log(`  ✓ ${file.padEnd(34)} ${(r.durationMs / 1000).toFixed(1)}s`);
}

// Remove stale clip files no longer referenced.
const keep = new Set(Object.values(next).map((e) => e.file));
for (const f of readdirSync(CLIPS_DIR)) {
  if ((f.endsWith('.m4a') || f.endsWith('.mp3')) && !keep.has(f)) rmSync(resolve(CLIPS_DIR, f));
}

writeFileSync(MANIFEST_PATH, JSON.stringify(next, null, 2) + '\n');
console.log(`[clips] rendered ${rendered}, unchanged ${skipped}, failed ${failed} -> ${MANIFEST_PATH}`);
