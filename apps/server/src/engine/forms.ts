import type { FormId, Phase, SubStep } from '@grant/shared';
import { DEMO_BUDGETS_MS, PHASE_FORM as SHARED_PHASE_FORM } from '@grant/shared';

export type BudgetKey = keyof typeof DEMO_BUDGETS_MS;

/** One ACTIVE window inside a form. Progress of the whole form = base + span * roundProgress. */
export interface RoundDef {
  subStep: SubStep;
  budget: BudgetKey;
  base: number;
  span: number;
  /** 'perf' = floor/ceil-bounded room performance; 'linear' = t/T (bar drops anyway). */
  kind: 'perf' | 'linear';
}

export interface FormDef {
  id: FormId;
  phase: Phase;
  rounds: RoundDef[];
}

export const FORMS: Record<FormId, FormDef> = {
  // v4: Formular 2 = complain out loud (mic), one 10 s round, each phone counts once.
  form1: {
    id: 'form1', phase: 'FORM1_SUFFERING',
    rounds: [{ subStep: 'A', budget: 'form1A', base: 0, span: 1, kind: 'perf' }],
  },
  bribe: {
    id: 'bribe', phase: 'FORM_BRIBE',
    rounds: [{ subStep: null, budget: 'bribe', base: 0, span: 1, kind: 'perf' }],
  },
  form2: {
    id: 'form2', phase: 'FORM2_NO_LAUGH',
    // fast show: one 12 s round with two jokes (the neighbour round B is dropped)
    rounds: [{ subStep: 'A', budget: 'form2A', base: 0, span: 1, kind: 'linear' }],
  },
  form3: {
    id: 'form3', phase: 'FORM3_SMILE',
    rounds: [{ subStep: null, budget: 'form3', base: 0, span: 1, kind: 'perf' }],
  },
};

export const PHASE_FORM = SHARED_PHASE_FORM;

/** Used only if the brain has no line for an offer beat. */
export const FALLBACK_OFFERS: Record<string, string> = {
  // v4 order: form2 (Lachverbot) -> form1 (Beschwerde) -> bribe -> form3 (Lächeln)
  'form2.offer': 'Gegenangebot: ein E-Scooter. Für alle. Abwechselnd.',
  'form1.offer': 'Neues Angebot: Schienenersatzverkehr. Kommt in vierzig Minuten. Vielleicht.',
  'bribe.offer': 'Neues Angebot: Schienenersatzverkehr. Kommt in vierzig Minuten. Vielleicht.',
  'form3.offer': 'Letztes Angebot: eine Rikscha. Der Fahrer ist mein Cousin.',
};

/** form3: the bar may run at most this far ahead of time (so a fast room still needs ~half the budget). */
export const SMILE_CEIL_SLACK = 0.5;

export const INTRO_BEATS = ['intro.announce', 'intro.hello', 'intro.colleagues', 'intro.authority', 'intro.obliged'];
export const FORM2_JOKES = ['form2.joke1', 'form2.joke3'];
export const FINALE_BEATS: Array<[beat: string, progressAfter: number]> = [
  ['finale.detector', 0.1],
  ['finale.malfunction', 0.3],
  ['finale.confession', 0.55],
  ['finale.friends', 1],
];

/** Milestones for player_joined events. */
export const JOIN_MILESTONES = [1, 5, 10, 20, 30, 50];

/** Bribe rules. */
export const BRIBE_MAX_PER_PLAYER = 1; // fast show: one drawing per phone
export const BRIBE_REACT_GAP_MS = 6000;
export const BRIBE_GALLERY_MAX = 24;
export const BRIBE_TARGET_PER_PLAYER = 2.5;
