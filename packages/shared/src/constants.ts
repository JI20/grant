// packages/shared/src/constants.ts
import type { FormId, Phase, Thresholds } from './messages';
export const DEFAULT_THRESHOLDS: Thresholds = {
  // v4: lenient smile judge (real laughter was rejected too often)
  smileOn: 0.45, smileLaugh: 0.6, eyesDelta: 0.06,
  echtHoldMs: 250, fakeHoldMs: 1500, laughHoldMs: 300,
  micMargin: 0.08, laughBurst: 0.15,
  grumpyOn: 0.35,
};
export const METRICS_HZ = 5;              // phones send 5x/s during ACTIVE
export const HEARTBEAT_MS = 2000;         // otherwise
export const STATE_HZ = 5;                // server broadcast rate during forms
export const MESH_HZ = 4;                 // phones stream face meshes (after calibration), server relays to screens
export const ACTIVE_WINDOW_MS = 2000;
export const IMPROV_COOLDOWN_MS = 8000;
export const IMPROV_TIMEOUT_MS = 2500;
/** v4: form1 is a single 10 s voice round (complain out loud; form1B unused). */
export const DEMO_BUDGETS_MS = { form1A: 10000, form1B: 0, bribe: 20000, form2A: 12000, form2B: 8000, form3: 20000 }; // v7 fast show
/**
 * v4: G.R.A.N.T.'s grumpiness only drops in the final smile challenge (the only place the bar is shown):
 * the room has to laugh/smile genuinely together, every real laugh is a hit (see SMILE_HITS_PER_PLAYER).
 */
export const SLICES = {
  form2: [100, 100], form1: [100, 100], bribe: [100, 100], form3: [100, 1], finale: [1, 0],
} as const;
/** form3: hits needed = active players x this (each ECHT onset of a phone = one hit, debounced per phone). */
export const SMILE_HITS_PER_PLAYER = 2; // v7: one or two real laughs per person
export const SMILE_HIT_DEBOUNCE_MS = 1200;
export const ROOM_ID_DEFAULT = 'S8';

// ---------------------------------------------------------------- v2: form order & titles
// v4 order: no-laughing first (face mesh = banger start), then complain out loud, bribe, smile together.
// v7 fast demo: Lachverbot → Bestechung → Lächelpflicht (form1 = voice form exists but is not in the show)
export const FORM_ORDER: FormId[] = ['form2', 'bribe', 'form3'];
export const FORM_PHASE: Record<FormId, Phase> = {
  form1: 'FORM1_SUFFERING', bribe: 'FORM_BRIBE', form2: 'FORM2_NO_LAUGH', form3: 'FORM3_SMILE',
};
export const PHASE_FORM: Partial<Record<Phase, FormId>> = {
  FORM1_SUFFERING: 'form1', FORM_BRIBE: 'bribe', FORM2_NO_LAUGH: 'form2', FORM3_SMILE: 'form3',
};
/** Display titles; the display number is FORM_ORDER.indexOf(id) + 1. */
export const FORM_TITLES: Record<FormId, { de: string; en: string; hintDe: string }> = {
  form1: { de: 'Leidensnachweis', en: 'Proof of suffering', hintDe: 'Laut beschweren' },
  bribe: { de: 'Bestechung', en: 'Bribery', hintDe: 'Zeichne ein Geschenk' },
  form2: { de: '§12 Lachverbot', en: 'No laughing', hintDe: 'Nicht lachen' },
  form3: { de: 'Lächelpflicht', en: 'Mandatory smile', hintDe: 'Gemeinsam echt lachen' },
};

// ---------------------------------------------------------------- v2: bribery (FORM_BRIBE)
export const DRAWING_SIZE = 224;          // phones send DRAWING_SIZE x DRAWING_SIZE PNGs (white background)

export interface BribeLabel {
  id: string;
  de: string;              // shown on phones/screen
  en: string;
  value: number;           // 0..5 bribe value for G.R.A.N.T.
  prompts: string[];       // CLIP zero-shot prompts (English)
}

/** Things people can draw to bribe G.R.A.N.T. ('unknown' = nothing matched well enough). */
export const BRIBE_LABELS: BribeLabel[] = [
  { id: 'beer', de: 'Maß Bier', en: 'beer', value: 5, prompts: ['a drawing of a beer mug', 'a sketch of a glass of beer'] },
  { id: 'pretzel', de: 'Brezn', en: 'pretzel', value: 4, prompts: ['a drawing of a pretzel', 'a sketch of a pretzel'] },
  { id: 'sausage', de: 'Weißwurst', en: 'sausage', value: 4, prompts: ['a drawing of a sausage', 'a sketch of a hot dog'] },
  { id: 'coffee', de: 'Kaffee', en: 'coffee', value: 4, prompts: ['a drawing of a coffee cup', 'a sketch of a mug of coffee'] },
  { id: 'cake', de: 'Kuchen', en: 'cake', value: 3, prompts: ['a drawing of a cake', 'a sketch of a piece of cake'] },
  { id: 'heart', de: 'Herz', en: 'heart', value: 3, prompts: ['a drawing of a heart', 'a sketch of a love heart'] },
  { id: 'flower', de: 'Blumen', en: 'flowers', value: 3, prompts: ['a drawing of a flower', 'a sketch of flowers'] },
  { id: 'dog', de: 'Dackel', en: 'dog', value: 4, prompts: ['a drawing of a dog', 'a sketch of a dachshund'] },
  { id: 'money', de: 'Geld', en: 'money', value: 2, prompts: ['a drawing of money', 'a sketch of coins and a banknote'] },
  { id: 'fax', de: 'Faxgerät', en: 'fax machine', value: 5, prompts: ['a drawing of a fax machine', 'a sketch of a printer'] },
  { id: 'sun', de: 'Sonne', en: 'sun', value: 2, prompts: ['a drawing of the sun', 'a sketch of a sun'] },
  { id: 'train', de: 'Zug', en: 'train', value: 1, prompts: ['a drawing of a train', 'a sketch of a locomotive'] },
  { id: 'car', de: 'Auto', en: 'car', value: 1, prompts: ['a drawing of a car', 'a sketch of a car'] },
  { id: 'house', de: 'Haus', en: 'house', value: 2, prompts: ['a drawing of a house', 'a sketch of a house'] },
  { id: 'smiley', de: 'Smiley', en: 'smiley', value: 2, prompts: ['a drawing of a smiley face', 'a sketch of a smiling face'] },
];
/** Prompts that soak up junk; a top match here means 'unknown'. */
export const BRIBE_NEGATIVE_PROMPTS = ['random scribbles', 'a blank white image', 'abstract lines', 'text and letters'];
