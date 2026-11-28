// TTS adapters. Default is macOS `say` (free, offline): a German voice reading English text
// gives G.R.A.N.T. his accent. elevenlabs/openai are used only when TTS_PROVIDER + key are set.
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync, statSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';

const run = promisify(execFile);

export type TtsProviderName = 'say' | 'elevenlabs' | 'openai' | 'none';

/** Picked by pitch analysis + vibe: deep (~98 Hz), old, tired, German accent on English. */
export const DEFAULT_SAY_VOICE = 'Grandpa (German (Germany))';
export const DEFAULT_SAY_RATE = 190; // words per minute (this voice maps rate coarsely; 190 keeps the show tight)

export interface TtsConfig {
  provider: TtsProviderName;
  voice: string;
  rate: number;
}

export interface RenderResult {
  file: string;        // absolute path of the written audio file
  ext: 'm4a' | 'mp3';
  durationMs: number;
}

let sayVoicesCache: string[] | null = null;

async function listSayVoices(): Promise<string[]> {
  if (sayVoicesCache) return sayVoicesCache;
  try {
    const { stdout } = await run('say', ['-v', '?']);
    sayVoicesCache = stdout.split('\n').map((l) => l.replace(/\s+[a-z]{2}_[A-Z]{2}\s+#.*$/, '').trim()).filter(Boolean);
  } catch {
    sayVoicesCache = [];
  }
  return sayVoicesCache;
}

export async function sayAvailable(): Promise<boolean> {
  if (process.platform !== 'darwin') return false;
  return (await listSayVoices()).length > 0;
}

let resolvedConfig: Promise<TtsConfig> | null = null;

/** Reads env once (lazily, so .env loaded by the server entry is respected). */
export function getTtsConfig(): Promise<TtsConfig> {
  if (!resolvedConfig) resolvedConfig = resolveConfig();
  return resolvedConfig;
}

async function resolveConfig(): Promise<TtsConfig> {
  const env = process.env;
  let provider = (env.TTS_PROVIDER?.trim().toLowerCase() || '') as TtsProviderName | '';
  const rate = Number(env.TTS_RATE) || DEFAULT_SAY_RATE;
  if (provider === 'elevenlabs' && !env.ELEVENLABS_API_KEY) provider = '';
  if (provider === 'openai' && !env.OPENAI_API_KEY) provider = '';
  if (!provider || provider === 'say') {
    if (await sayAvailable()) {
      const voices = await listSayVoices();
      const wanted = env.TTS_VOICE_ID?.trim() || DEFAULT_SAY_VOICE;
      const voice = [wanted, DEFAULT_SAY_VOICE, 'Anna', 'Daniel'].find((v) => voices.includes(v)) ?? '';
      return { provider: 'say', voice, rate };
    }
    return { provider: 'none', voice: '', rate };
  }
  if (provider === 'elevenlabs') return { provider, voice: env.TTS_VOICE_ID?.trim() || 'JBFqnCBsd6RMkjVDRZzb', rate };
  if (provider === 'openai') return { provider, voice: env.TTS_VOICE_ID?.trim() || 'onyx', rate };
  return { provider: 'none', voice: '', rate };
}

export async function probeDurationMs(file: string): Promise<number | null> {
  try {
    const { stdout } = await run('afinfo', [file]);
    const m = stdout.match(/estimated duration:\s*([\d.]+)/);
    if (m) return Math.round(parseFloat(m[1]) * 1000);
  } catch { /* afinfo missing */ }
  return null;
}

export function estimateDurationMs(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1200, words * 380);
}

/** Text tweaks so the German voice pronounces a few things better. */
function speakable(text: string): string {
  return text
    .replace(/G\.R\.A\.N\.T\./g, 'Grant')
    .replace(/…/g, '... ');
}

/**
 * Renders `text` to `outBase` + ext. Returns null when no TTS is available or rendering fails.
 * Never throws.
 */
export async function renderTts(text: string, outBase: string, cfg?: TtsConfig): Promise<RenderResult | null> {
  const c = cfg ?? (await getTtsConfig());
  try {
    mkdirSync(dirname(outBase), { recursive: true });
    if (c.provider === 'say') return await renderSay(text, outBase, c);
    if (c.provider === 'elevenlabs') return await renderHttp(outBase, text, await fetchElevenLabs(text, c.voice));
    if (c.provider === 'openai') return await renderHttp(outBase, text, await fetchOpenAI(text, c.voice));
  } catch (err) {
    console.warn('[voice] tts failed:', (err as Error).message);
  }
  return null;
}

async function renderSay(text: string, outBase: string, c: TtsConfig): Promise<RenderResult> {
  const tmp = join(tmpdir(), `grant-${randomUUID()}`);
  const txt = `${tmp}.txt`;
  const aiff = `${tmp}.aiff`;
  const out = `${outBase}.m4a`;
  writeFileSync(txt, speakable(text), 'utf8');
  try {
    const args = ['-r', String(c.rate), '-o', aiff, '-f', txt];
    if (c.voice) args.unshift('-v', c.voice);
    await run('say', args, { timeout: 20000 });
    await run('afconvert', ['-f', 'm4af', '-d', 'aac', aiff, out], { timeout: 20000 });
  } finally {
    rmSync(txt, { force: true });
    rmSync(aiff, { force: true });
  }
  if (!existsSync(out) || statSync(out).size === 0) throw new Error('say produced no audio');
  const durationMs = (await probeDurationMs(out)) ?? estimateDurationMs(text);
  return { file: out, ext: 'm4a', durationMs };
}

async function renderHttp(outBase: string, text: string, body: ArrayBuffer): Promise<RenderResult> {
  const out = `${outBase}.mp3`;
  await writeFile(out, Buffer.from(body));
  const durationMs = (await probeDurationMs(out)) ?? estimateDurationMs(text);
  return { file: out, ext: 'mp3', durationMs };
}

async function fetchElevenLabs(text: string, voice: string): Promise<ArrayBuffer> {
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY ?? '', 'content-type': 'application/json', accept: 'audio/mpeg' },
    body: JSON.stringify({ text, model_id: 'eleven_turbo_v2_5', voice_settings: { stability: 0.5, similarity_boost: 0.75 } }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`elevenlabs ${res.status}`);
  return res.arrayBuffer();
}

async function fetchOpenAI(text: string, voice: string): Promise<ArrayBuffer> {
  const res = await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST',
    headers: { authorization: `Bearer ${process.env.OPENAI_API_KEY ?? ''}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model: 'gpt-4o-mini-tts', voice, input: text, response_format: 'mp3',
      instructions: 'Deep, tired, grumpy Bavarian civil servant speaking English with a German accent.',
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`openai tts ${res.status}`);
  return res.arrayBuffer();
}
