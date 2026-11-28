// pnpm ml:embed — precomputes the CLIP text embeddings for every bribe prompt ONCE (on the laptop),
// so phones only download the small vision encoder. Output: apps/client/public/models/bribe-prompts.json
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AutoTokenizer, CLIPTextModelWithProjection, AutoProcessor, env } from '@huggingface/transformers';
import { BRIBE_LABELS, BRIBE_NEGATIVE_PROMPTS } from '@grant/shared';

const here = dirname(fileURLToPath(import.meta.url));
env.cacheDir = resolve(here, '../../apps/server/cache/models'); // gitignored model cache
const OUT = resolve(here, '../../apps/client/public/models/bribe-prompts.json');

export const BRIBE_MODEL = 'Xenova/mobileclip_s0';
const VISION_DTYPE = 'fp16'; // q8 vision is useless on line drawings; fp16 ≈ fp32 quality at 23 MB
const LOGIT_SCALE = 100;

const prompts = [
  ...BRIBE_LABELS.flatMap((l) => l.prompts.map((p) => ({ prompt: p, label: l.id }))),
  ...BRIBE_NEGATIVE_PROMPTS.map((p) => ({ prompt: p, label: '' })),
];

const t0 = Date.now();
const tokenizer = await AutoTokenizer.from_pretrained(BRIBE_MODEL);
const textModel = await CLIPTextModelWithProjection.from_pretrained(BRIBE_MODEL, { dtype: 'fp32' });
const processor = await AutoProcessor.from_pretrained(BRIBE_MODEL);
const inputs = tokenizer(prompts.map((p) => p.prompt), { padding: 'max_length', truncation: true });
const { text_embeds } = await textModel(inputs);
const norm = text_embeds.normalize(2, -1);
const [n, dim] = norm.dims as [number, number];
const data = Float32Array.from(norm.data as Float32Array);
const size = (processor as unknown as { image_processor?: { crop_size?: { height: number } } }).image_processor?.crop_size?.height ?? 256;

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify({
  model: BRIBE_MODEL,
  visionDtype: VISION_DTYPE,
  imageSize: size,
  logitScale: LOGIT_SCALE,
  dim,
  prompts: prompts.map((p) => p.prompt),
  labels: prompts.map((p) => p.label), // '' = negative prompt (junk / scribbles)
  embeds: Buffer.from(data.buffer).toString('base64'), // n × dim float32, L2-normalised, row-major
}) + '\n');
console.log(`[ml] ${n} prompt embeddings (dim ${dim}) from ${BRIBE_MODEL} -> ${OUT} in ${Date.now() - t0} ms`);
