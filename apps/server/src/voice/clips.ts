// Clip resolver: pre-rendered clips (public/clips + manifest.json) and live lines (cache/tts, served at /tts/:id).
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { estimateDurationMs, getTtsConfig, renderTts } from './tts';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const CLIPS_DIR = resolve(__dirname, '../../public/clips');
export const MANIFEST_PATH = resolve(CLIPS_DIR, 'manifest.json');
export const TTS_CACHE_DIR = resolve(__dirname, '../../cache/tts');

export interface ManifestEntry { file: string; durationMs: number; text: string; voice: string }
export type Manifest = Record<string, ManifestEntry>;

let manifest: Manifest | null = null;

export function loadManifest(force = false): Manifest {
  if (manifest && !force) return manifest;
  try {
    manifest = existsSync(MANIFEST_PATH) ? (JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')) as Manifest) : {};
  } catch {
    manifest = {};
  }
  return manifest;
}

export interface ResolvedAudio { audio?: string; durationMs: number }

/** Pre-rendered clip for a script line id, if present and the text still matches. */
export function clipFor(id: string, text: string): ResolvedAudio | null {
  const e = loadManifest()[id];
  if (!e || e.text !== text) return null;
  if (!existsSync(resolve(CLIPS_DIR, e.file))) return null;
  return { audio: `/clips/${e.file}`, durationMs: e.durationMs };
}

// ---------- live lines ----------
interface LiveEntry { text: string; file?: string; ext?: string; durationMs?: number; pending?: Promise<boolean> }
const live = new Map<string, LiveEntry>();

export function liveId(text: string, voice: string): string {
  return 'live-' + createHash('sha1').update(voice + '\n' + text).digest('hex').slice(0, 16);
}

/** Renders (or reuses) a live line. Returns URL + real duration, or no audio + estimate. Never throws. */
export async function renderLive(text: string): Promise<ResolvedAudio> {
  const cfg = await getTtsConfig();
  if (cfg.provider === 'none') return { durationMs: estimateDurationMs(text) };
  const id = liveId(text, cfg.provider + ':' + cfg.voice + '+' + (cfg.voiceDe ?? ''));
  let entry = live.get(id);
  if (!entry) {
    entry = { text };
    live.set(id, entry);
  }
  if (!entry.file) {
    if (!entry.pending) {
      const e = entry;
      e.pending = (async () => {
        const r = await renderTts(text, resolve(TTS_CACHE_DIR, id), cfg);
        if (r) { e.file = r.file; e.ext = r.ext; e.durationMs = r.durationMs; }
        e.pending = undefined;
        return !!r;
      })();
    }
    await entry.pending;
  }
  if (entry.file) return { audio: `/tts/${id}`, durationMs: entry.durationMs ?? estimateDurationMs(text) };
  live.delete(id);
  return { durationMs: estimateDurationMs(text) };
}

export function liveFile(id: string): { file: string; ext: string } | null {
  const e = live.get(id);
  if (e?.file && existsSync(e.file)) return { file: e.file, ext: e.ext ?? 'm4a' };
  // Survives server restarts: look in the cache dir directly.
  for (const ext of ['m4a', 'mp3']) {
    const f = resolve(TTS_CACHE_DIR, `${id}.${ext}`);
    if (/^live-[0-9a-f]{16}$/.test(id) && existsSync(f)) return { file: f, ext };
  }
  return null;
}
