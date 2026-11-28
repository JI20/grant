// TTS adapters. Default is macOS `say` (free, offline) with the German voice 'Markus (Enhanced)'.
// If an English voice is configured (TTS_VOICE_ID=Daniel), German phrases inside lines are spoken by
// TTS_VOICE_DE instead. elevenlabs/openai are used only when TTS_PROVIDER + key are set.
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, statSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';

const run = promisify(execFile);

export type TtsProviderName = 'say' | 'elevenlabs' | 'openai' | 'none';

/** G.R.A.N.T.'s voice (German script). Falls back to Markus -> Anna if the Enhanced voice isn't installed. */
export const DEFAULT_SAY_VOICE = 'Markus (Enhanced)';
/** Only used when the main voice is English: German phrases inside a line get this voice. */
export const DEFAULT_SAY_VOICE_DE = 'Markus (Enhanced)'; // falls back to Markus, then Anna
export const DEFAULT_SAY_RATE = 205; // words per minute: brisk but clear for Markus (voice default ~175)

export interface TtsConfig {
  provider: TtsProviderName;
  voice: string;
  /** German voice for German phrases inside English lines ('' = English voice says them phonetically). */
  voiceDe?: string;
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
      const voice = [wanted, DEFAULT_SAY_VOICE, 'Markus', 'Anna', 'Daniel'].find((v) => voices.includes(v)) ?? '';
      const wantedDe = env.TTS_VOICE_DE?.trim() || DEFAULT_SAY_VOICE_DE;
      const pickDe = [wantedDe, DEFAULT_SAY_VOICE_DE, 'Markus', 'Anna'].find((v) => voices.includes(v)) ?? '';
      const voiceDe = isGermanVoice(voice) ? '' : pickDe;
      return { provider: 'say', voice, voiceDe, rate };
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

/** Phonetic spellings so an English voice says the German/Bavarian words understandably. */
const GERMAN_FOR_ENGLISH_VOICE: [RegExp, string][] = [
  [/Sehr geehrte Fahrgäste/g, 'Zair geh-airteh Far-gesteh'],
  [/Föhn/g, 'Fern'],
  [/Amt für Gute Laune/g, 'Amt fear Gooteh Lowneh'],
  [/Oberamtsrat/g, 'Oberamts-raht'],
  [/Weißwurst/g, 'Vice-voorst'],
  [/Ja mei/gi, 'Yah my'],
  [/\bMei\b/g, 'My'],
  [/Feierabend/g, 'Fire-ah-bent'],
  [/Kfz-Zulassungsstelle/g, 'car registration office'],
  [/Stammstrecke/g, 'Shtam-shtrecka'],
  [/Formular/g, 'Formoo-lar'],
  [/\bS8\b/g, 'S 8'],
];

/** Pronunciation help for a German voice reading the (German) script. */
const GERMAN_VOICE_TWEAKS: [RegExp, string][] = [
  [/§\s*(\d+)/g, 'Paragraf $1'],
  [/\bS8\b/g, 'S-Acht'],
  [/\bKfz\b/g, 'K-F-Z'],
  [/\bz\.\s?B\./g, 'zum Beispiel'],
  [/\bQR-Code\b/g, 'Q-R-Code'],
  // "Grant" must be the Bavarian word (short German a: grumpy), not the English name "Grent".
  [/\bGrant\b/g, 'Grannt'],
];

export function isGermanVoice(voice: string): boolean {
  return /German|^Anna\b|^Markus|^Helena|^Yannick|^Petra|^Viktor/i.test(voice);
}

/** Text tweaks so the voice pronounces a few things better. */
export function speakable(text: string, voice: string): string {
  let t = text.replace(/G\.R\.A\.N\.T\./g, 'Grant').replace(/…/g, '... ');
  const table = isGermanVoice(voice) ? GERMAN_VOICE_TWEAKS : GERMAN_FOR_ENGLISH_VOICE;
  for (const [re, sub] of table) t = t.replace(re, sub);
  return t;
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
  if (c.voiceDe && GERMAN_RE.test(text)) return renderSayMixed(text, outBase, c);
  const tmp = join(tmpdir(), `grant-${randomUUID()}`);
  const txt = `${tmp}.txt`;
  const aiff = `${tmp}.aiff`;
  const out = `${outBase}.m4a`;
  writeFileSync(txt, speakable(text, c.voice), 'utf8');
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

// ---------------------------------------------------------------- mixed English + German

/** German phrases spoken by the German voice (TTS_VOICE_DE); everything else by the English voice. */
const GERMAN_PHRASES = [
  'Sehr geehrte Fahrgäste', 'Amt für Gute Laune', 'Herr Oberamtsrat', 'Oberamtsrat', 'Kfz-Zulassungsstelle',
  'Stammstrecke', 'Weißwurst', 'Feierabend', 'Formular', 'Grüß Gott', 'Servus', 'Gute Laune', 'Ja mei', 'Mei', 'Föhn',
];
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const GERMAN_RE = new RegExp(`(?<!\\p{L})(${GERMAN_PHRASES.map(escapeRe).join('|')})(?!\\p{L})`, 'iu');
const GERMAN_RE_G = new RegExp(GERMAN_RE.source, 'giu');

interface Segment { lang: 'en' | 'de'; text: string; gapMs: number }

const SAMPLE_RATE = 22050;
const PUNCT_EDGE = /^[\s.,!?;:…'"‘’“”()\-–—]+|[\s.,!?;:…'"‘’“”()\-–—]+$/g;

/** Pause implied by punctuation around a voice switch. */
function gapFor(punct: string): number {
  if (/[.!?…:]/.test(punct)) return 320;
  if (/[,;–—]/.test(punct)) return 160;
  return 30;
}

/** Splits text into alternating English / German segments with the pause before each one. */
export function splitLanguages(text: string): Segment[] {
  const parts: { lang: 'en' | 'de'; raw: string }[] = [];
  let last = 0;
  for (const m of text.matchAll(GERMAN_RE_G)) {
    if (m.index! > last) parts.push({ lang: 'en', raw: text.slice(last, m.index) });
    parts.push({ lang: 'de', raw: m[0] });
    last = m.index! + m[0].length;
  }
  if (last < text.length) parts.push({ lang: 'en', raw: text.slice(last) });

  const segs: Segment[] = [];
  let pending = '';
  for (const p of parts) {
    const lead = p.raw.match(/^[\s.,!?;:…'"‘’“”()\-–—]+/)?.[0] ?? '';
    const trail = p.raw.match(/[\s.,!?;:…'"‘’“”()\-–—]+$/)?.[0] ?? '';
    const core = p.raw.replace(PUNCT_EDGE, '');
    if (!core) { pending += p.raw; continue; }
    segs.push({ lang: p.lang, text: p.lang === 'en' ? core + trail.replace(/\s+/g, '') : core, gapMs: segs.length ? gapFor(pending + lead) : 0 });
    pending = trail;
  }
  return segs;
}

function wavData(buf: Buffer): Buffer {
  let off = 12;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    if (id === 'data') return buf.subarray(off + 8, Math.min(buf.length, off + 8 + size));
    off += 8 + size + (size % 2);
  }
  return Buffer.alloc(0);
}

/** Trims leading/trailing near-silence (16-bit mono PCM), keeping a few ms of padding. */
function trimSilence(pcm: Buffer, keepMs = 25, thr = 350): Buffer {
  const n = pcm.length >> 1;
  let a = 0, b = n - 1;
  while (a < n && Math.abs(pcm.readInt16LE(a * 2)) < thr) a++;
  while (b > a && Math.abs(pcm.readInt16LE(b * 2)) < thr) b--;
  if (a >= b) return Buffer.alloc(0);
  const pad = Math.round((keepMs / 1000) * SAMPLE_RATE);
  return pcm.subarray(Math.max(0, a - pad) * 2, Math.min(n, b + pad) * 2);
}

const silence = (ms: number) => Buffer.alloc(Math.round((ms / 1000) * SAMPLE_RATE) * 2);

function wavFile(pcm: Buffer): Buffer {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(SAMPLE_RATE, 24); h.writeUInt32LE(SAMPLE_RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

async function renderSayMixed(text: string, outBase: string, c: TtsConfig): Promise<RenderResult> {
  const tmp = join(tmpdir(), `grant-${randomUUID()}`);
  const out = `${outBase}.m4a`;
  const files: string[] = [];
  try {
    const chunks: Buffer[] = [silence(60)];
    const segs = splitLanguages(text);
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      const txt = `${tmp}-${i}.txt`;
      const wav = `${tmp}-${i}.wav`;
      files.push(txt, wav);
      writeFileSync(txt, s.lang === 'en' ? speakable(s.text, '') : s.text, 'utf8');
      const voice = s.lang === 'en' ? c.voice : c.voiceDe;
      const args = ['-r', String(c.rate), '--file-format=WAVE', `--data-format=LEI16@${SAMPLE_RATE}`, '-o', wav, '-f', txt];
      if (voice) args.unshift('-v', voice);
      await run('say', args, { timeout: 20000 });
      const pcm = trimSilence(wavData(readFileSync(wav)));
      if (s.gapMs) chunks.push(silence(s.gapMs));
      chunks.push(pcm);
    }
    chunks.push(silence(150));
    const joined = `${tmp}.wav`;
    files.push(joined);
    writeFileSync(joined, wavFile(Buffer.concat(chunks)));
    await run('afconvert', ['-f', 'm4af', '-d', 'aac', joined, out], { timeout: 20000 });
  } finally {
    for (const f of files) rmSync(f, { force: true });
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
