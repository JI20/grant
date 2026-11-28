// Pure scoring for the on-device bribe judge (no ML imports, shared with tools/ml/verify.ts).
// image embedding · precomputed prompt embeddings → softmax → per-label score → verdict.

export interface PromptBankJson {
  model: string;
  visionDtype: string;
  imageSize: number;
  logitScale: number;
  dim: number;
  prompts: string[];
  labels: string[];  // '' = negative prompt
  embeds: string;    // base64 float32, prompts.length × dim, L2-normalised
}

export interface PromptBank {
  model: string;
  visionDtype: string;
  imageSize: number;
  logitScale: number;
  dim: number;
  labels: string[];
  embeds: Float32Array;
}

export interface BribeVerdict {
  label: string;      // BRIBE_LABELS id or 'unknown'
  confidence: number; // 0..1
  top: { label: string; p: number }[];
  ms?: number;
}

export const UNKNOWN = 'unknown';
const MIN_CONFIDENCE = 0.3;

function b64ToFloat32(b64: string): Float32Array {
  const bin = atob(b64); // browsers + Node ≥ 16
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Float32Array(bytes.buffer);
}

export function decodePromptBank(j: PromptBankJson): PromptBank {
  return {
    model: j.model, visionDtype: j.visionDtype, imageSize: j.imageSize, logitScale: j.logitScale, dim: j.dim,
    labels: j.labels, embeds: b64ToFloat32(j.embeds),
  };
}

const round = (x: number) => Math.round(x * 1000) / 1000;

/** `img` = raw image embedding (any norm). */
export function scoreEmbedding(bank: PromptBank, img: ArrayLike<number>): BribeVerdict {
  const { dim, labels, embeds, logitScale } = bank;
  let nrm = 0;
  for (let i = 0; i < dim; i++) nrm += img[i] * img[i];
  nrm = Math.sqrt(nrm) || 1;
  const logits = new Float64Array(labels.length);
  let max = -Infinity;
  for (let k = 0; k < labels.length; k++) {
    let dot = 0;
    const off = k * dim;
    for (let i = 0; i < dim; i++) dot += embeds[off + i] * img[i];
    logits[k] = (logitScale * dot) / nrm;
    if (logits[k] > max) max = logits[k];
  }
  let sum = 0;
  for (let k = 0; k < logits.length; k++) { logits[k] = Math.exp(logits[k] - max); sum += logits[k]; }
  const per = new Map<string, number>();
  let neg = 0;
  for (let k = 0; k < labels.length; k++) {
    const p = logits[k] / sum;
    if (!labels[k]) neg += p;
    else per.set(labels[k], (per.get(labels[k]) ?? 0) + p);
  }
  const ranked = [...per.entries()].sort((a, b) => b[1] - a[1]);
  const [bestId, best] = ranked[0] ?? [UNKNOWN, 0];
  const unknown = best < MIN_CONFIDENCE || neg > best;
  return {
    label: unknown ? UNKNOWN : bestId,
    confidence: round(unknown ? Math.max(neg, 1 - best) : best),
    top: ranked.slice(0, 3).map(([label, p]) => ({ label, p: round(p) })),
  };
}
