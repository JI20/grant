// Bribe judge: zero-shot CLIP (Xenova/clip-vit-base-patch32, q8) running locally on the server laptop.
// Free + offline once the model is cached in apps/server/cache/models. Drawings are decoded in memory
// only and never written to disk. If the model can't load, a heuristic fallback keeps the show running.
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BRIBE_LABELS, BRIBE_NEGATIVE_PROMPTS, type BribeLabelId } from '@grant/shared';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CACHE_DIR = resolve(__dirname, '../../cache/models');
const MODEL_ID = process.env.CLIP_MODEL || 'Xenova/clip-vit-base-patch32';
export const UNKNOWN: BribeLabelId = 'unknown';
const MIN_CONFIDENCE = 0.3;

export interface JudgeResult {
  label: BribeLabelId;
  confidence: number;
  top: { label: BribeLabelId; p: number }[];
  ms: number;
  model: boolean; // false = heuristic fallback
}

type Classifier = (img: unknown, labels: string[], opts?: Record<string, unknown>) => Promise<Array<{ label: string; score: number }>>;

// prompt -> label id ('' = negative)
const PROMPTS: Array<[prompt: string, label: string]> = [
  ...BRIBE_LABELS.flatMap((l) => l.prompts.map((p) => [p, l.id] as [string, string])),
  ...BRIBE_NEGATIVE_PROMPTS.map((p) => [p, ''] as [string, string]),
];
const PROMPT_TEXTS = PROMPTS.map(([p]) => p);
const PROMPT_LABEL = new Map(PROMPTS);

export class BribeJudge {
  ready = false;
  failed = false;
  private clf: Classifier | null = null;
  private RawImage: { fromBlob(b: Blob): Promise<unknown> } | null = null;
  private loading: Promise<void> | null = null;

  /** Starts loading in the background; safe to call many times. */
  init(): Promise<void> {
    if (!this.loading) this.loading = this.load();
    return this.loading;
  }

  private async load() {
    const t0 = Date.now();
    try {
      const tf = await import('@huggingface/transformers');
      tf.env.cacheDir = CACHE_DIR;
      this.RawImage = tf.RawImage as unknown as { fromBlob(b: Blob): Promise<unknown> };
      this.clf = (await tf.pipeline('zero-shot-image-classification', MODEL_ID, { dtype: 'q8' })) as unknown as Classifier;
      // warm-up on a blank image so the first real drawing is fast
      const blank = new tf.RawImage(new Uint8ClampedArray(224 * 224 * 3).fill(255), 224, 224, 3);
      await this.clf(blank, PROMPT_TEXTS, { hypothesis_template: '{}' });
      this.ready = true;
      console.log(`[vision] CLIP ready (${MODEL_ID}, ${PROMPT_TEXTS.length} prompts) in ${Date.now() - t0} ms`);
    } catch (e) {
      this.failed = true;
      console.warn('[vision] CLIP unavailable, using heuristic fallback:', (e as Error).message);
    }
  }

  /** Classifies a PNG data URL. Never throws. */
  async judge(png: string): Promise<JudgeResult> {
    const t0 = Date.now();
    if (!this.ready && !this.failed) {
      // give a loading model a moment (first drawing right after server start)
      await Promise.race([this.init(), new Promise((r) => setTimeout(r, 4000))]);
    }
    if (!this.ready || !this.clf || !this.RawImage) return heuristic(png, t0);
    try {
      const blob = await (await fetch(png)).blob();
      const img = await this.RawImage.fromBlob(blob);
      const out = await this.clf(img, PROMPT_TEXTS, { hypothesis_template: '{}' });
      const per = new Map<string, number>();
      let neg = 0;
      for (const { label: prompt, score } of out) {
        const id = PROMPT_LABEL.get(prompt) ?? '';
        if (!id) neg += score;
        else per.set(id, (per.get(id) ?? 0) + score);
      }
      const ranked = [...per.entries()].sort((a, b) => b[1] - a[1]);
      const [bestId, best] = ranked[0] ?? [UNKNOWN, 0];
      const label = best < MIN_CONFIDENCE || neg > best ? UNKNOWN : bestId;
      const top = ranked.slice(0, 3).map(([l, p]) => ({ label: l, p: round(p) }));
      return { label, confidence: round(label === UNKNOWN ? Math.max(neg, 1 - best) : best), top, ms: Date.now() - t0, model: true };
    } catch (e) {
      console.warn('[vision] judge failed:', (e as Error).message);
      return heuristic(png, t0);
    }
  }
}

function heuristic(png: string, t0: number): JudgeResult {
  // No model: we can't see anything. Bigger PNG ≈ more ink ≈ more effort.
  const effort = Math.min(1, png.length / 40000);
  return { label: UNKNOWN, confidence: round(effort), top: [], ms: Date.now() - t0, model: false };
}

const round = (x: number) => Math.round(x * 1000) / 1000;

/** Short German comment for the phone. */
export function bribeComment(label: BribeLabelId, final: boolean, accepted: boolean, confidence: number): string {
  const l = BRIBE_LABELS.find((b) => b.id === label);
  if (!final) {
    if (!l) return 'Ich erkenne… nichts. Weiterzeichnen.';
    return confidence > 0.7 ? `Eindeutig: ${l.de}.` : `Vielleicht ${l.de}?`;
  }
  if (!accepted) return 'Zu spät. Der Schalter ist geschlossen.';
  if (!l) return 'Formlos, aber angenommen. Wert: 1.';
  if (l.value >= 5) return `${l.de}! Das… wird wohlwollend geprüft.`;
  if (l.value >= 3) return `${l.de}. Angenommen.`;
  return `${l.de}? Na gut. Wert: ${l.value}.`;
}
