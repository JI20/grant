// On-device bribe judge (runs on the PHONE, the server has no ML).
// MobileCLIP-S0 vision encoder (fp16, ~23 MB, Hugging Face CDN, cached by the browser after the first load)
// + text embeddings precomputed on the laptop (/models/bribe-prompts.json, pnpm ml:embed).
// transformers.js is imported lazily so the main bundle stays small; onnxruntime's wasm comes from its CDN.
import { useSyncExternalStore } from 'react';
import { decodePromptBank, scoreEmbedding, type BribeVerdict, type PromptBank, type PromptBankJson } from './scoring';

export type { BribeVerdict } from './scoring';
export { UNKNOWN } from './scoring';

export interface JudgeStatus {
  state: 'idle' | 'loading' | 'ready' | 'error';
  progress: number;            // 0..1 download progress
  error: string | null;
  device: 'webgpu' | 'wasm' | null;
  model: string;               // display name
}

type Tf = typeof import('@huggingface/transformers');
type Processor = (img: unknown) => Promise<Record<string, unknown>>;
type VisionModel = (inputs: Record<string, unknown>) => Promise<{ image_embeds: { data: ArrayLike<number> } }>;

const MODEL_NAME = 'MobileCLIP-S0';
let status: JudgeStatus = { state: 'idle', progress: 0, error: null, device: null, model: MODEL_NAME };
const listeners = new Set<() => void>();
const set = (s: Partial<JudgeStatus>) => { status = { ...status, ...s }; for (const l of listeners) l(); };

let loading: Promise<boolean> | null = null;
let tf: Tf | null = null;
let bank: PromptBank | null = null;
let processor: Processor | null = null;
let vision: VisionModel | null = null;
let busy: Promise<unknown> = Promise.resolve();
let work: HTMLCanvasElement | null = null;

export function getJudgeStatus(): JudgeStatus { return status; }
export function subscribeJudge(cb: () => void): () => void { listeners.add(cb); return () => listeners.delete(cb); }
/** React hook: live loading/ready status of the on-device model. */
export function useBribeJudge(): JudgeStatus { return useSyncExternalStore(subscribeJudge, getJudgeStatus, getJudgeStatus); }

/** Starts downloading the model in the background (idempotent, never throws). */
export function preloadBribeJudge(): Promise<boolean> {
  if (!loading) loading = load().catch((e) => {
    console.warn('[bribe-ai] unavailable:', e);
    set({ state: 'error', error: (e as Error)?.message ?? String(e) });
    return false;
  });
  return loading;
}

async function hasWebGpu(): Promise<boolean> {
  try {
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
    return !!gpu && !!(await gpu.requestAdapter());
  } catch { return false; }
}

async function load(): Promise<boolean> {
  set({ state: 'loading', progress: 0, error: null });
  const [mod, bankJson] = await Promise.all([
    import('@huggingface/transformers'),
    fetch('/models/bribe-prompts.json').then((r) => { if (!r.ok) throw new Error(`prompt bank ${r.status}`); return r.json() as Promise<PromptBankJson>; }),
  ]);
  tf = mod;
  bank = decodePromptBank(bankJson);
  tf.env.allowLocalModels = false;  // always the HF CDN, never our (cheap) server
  tf.env.useBrowserCache = true;

  // overall download progress across files
  const files = new Map<string, { loaded: number; total: number }>();
  const progress_callback = (e: { status: string; file?: string; loaded?: number; total?: number }) => {
    if (e.status !== 'progress' || !e.file || !e.total) return;
    files.set(e.file, { loaded: e.loaded ?? 0, total: e.total });
    let l = 0, t = 0;
    for (const f of files.values()) { l += f.loaded; t += f.total; }
    if (t > 0) set({ progress: Math.min(0.99, l / t) });
  };

  processor = (await tf.AutoProcessor.from_pretrained(bank.model)) as unknown as Processor;
  const dtype = bank.visionDtype as 'fp16';
  const devices: ('webgpu' | 'wasm')[] = (await hasWebGpu()) ? ['webgpu', 'wasm'] : ['wasm'];
  let lastErr: unknown = null;
  for (const device of devices) {
    try {
      vision = (await tf.CLIPVisionModelWithProjection.from_pretrained(bank.model, { dtype, device, progress_callback })) as unknown as VisionModel;
      set({ device });
      await classifyCanvas(blankCanvas()); // warm-up (compiles shaders / allocates)
      set({ state: 'ready', progress: 1 });
      return true;
    } catch (e) {
      lastErr = e;
      vision = null;
      console.warn(`[bribe-ai] ${device} failed, trying next`, e);
    }
  }
  throw lastErr ?? new Error('no backend');
}

function blankCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, 64, 64);
  return c;
}

async function classifyCanvas(canvas: HTMLCanvasElement): Promise<BribeVerdict> {
  if (!tf || !processor || !vision || !bank) throw new Error('model not ready');
  const t0 = performance.now();
  const img = tf.RawImage.fromCanvas(canvas);
  const inputs = await processor(img);
  const { image_embeds } = await vision(inputs);
  const v = scoreEmbedding(bank, image_embeds.data);
  return { ...v, ms: Math.round(performance.now() - t0) };
}

/**
 * Judges a drawing. `render(ctx, size)` must paint the drawing on a white `size`² canvas.
 * Calls are serialised (one inference at a time). Returns null if the model isn't ready.
 */
export async function judgeDrawing(render: (ctx: CanvasRenderingContext2D, size: number) => void): Promise<BribeVerdict | null> {
  if (status.state !== 'ready' || !bank) return null;
  const size = bank.imageSize || 256;
  const run = busy.then(async () => {
    if (!work) work = document.createElement('canvas');
    work.width = work.height = size;
    const ctx = work.getContext('2d', { willReadFrequently: true })!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);
    render(ctx, size);
    return classifyCanvas(work);
  });
  busy = run.catch(() => undefined);
  try { return await run; } catch (e) { console.warn('[bribe-ai] judge failed', e); return null; }
}
