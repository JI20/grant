// pnpm ml:verify — runs the phone's exact judging pipeline in Node (same vision model/dtype, same
// precomputed prompt bank, same scoring code) on synthetic doodles. Dev check only.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AutoProcessor, CLIPVisionModelWithProjection, RawImage, env } from '@huggingface/transformers';
import { decodePromptBank, scoreEmbedding, type PromptBankJson } from '../../apps/client/src/ml/scoring';
import { DOODLES, doodle } from '../bots/png';

const here = dirname(fileURLToPath(import.meta.url));
env.cacheDir = resolve(here, '../../apps/server/cache/models');
const bank = decodePromptBank(JSON.parse(readFileSync(resolve(here, '../../apps/client/public/models/bribe-prompts.json'), 'utf8')) as PromptBankJson);

const t0 = Date.now();
const processor = await AutoProcessor.from_pretrained(bank.model);
const vision = await CLIPVisionModelWithProjection.from_pretrained(bank.model, { dtype: bank.visionDtype as 'fp16' });
console.log(`[ml] ${bank.model} (${bank.visionDtype}) loaded in ${Date.now() - t0} ms`);

let ok = 0, total = 0;
for (const d of DOODLES) {
  for (let i = 0; i < 3; i++) {
    const img = await RawImage.fromBlob(await (await fetch(doodle(d))).blob());
    const t1 = Date.now();
    const { image_embeds } = await vision(await processor(img));
    const v = scoreEmbedding(bank, image_embeds.data as Float32Array);
    const ms = Date.now() - t1;
    const want = d === 'scribble' ? 'unknown' : d;
    total++; if (v.label === want) ok++;
    console.log(`${d.padEnd(9)} -> ${v.label.padEnd(8)} ${Math.round(v.confidence * 100)}%  ${ms} ms  ${v.top.map((t) => `${t.label}:${t.p}`).join(' ')}`);
  }
}
console.log(`[ml] ${ok}/${total} correct`);
