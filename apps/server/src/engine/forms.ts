import type { FormId, Phase, SubStep } from '@grant/shared';
import { DEMO_BUDGETS_MS } from '@grant/shared';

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
  form1: {
    id: 'form1', phase: 'FORM1_SUFFERING',
    rounds: [
      { subStep: 'A', budget: 'form1A', base: 0, span: 0.35, kind: 'perf' },
      { subStep: 'B', budget: 'form1B', base: 0.35, span: 0.65, kind: 'perf' },
    ],
  },
  form2: {
    id: 'form2', phase: 'FORM2_NO_LAUGH',
    rounds: [
      { subStep: 'A', budget: 'form2A', base: 0, span: 0.6, kind: 'linear' },
      { subStep: 'B', budget: 'form2B', base: 0.6, span: 0.4, kind: 'linear' },
    ],
  },
  form3: {
    id: 'form3', phase: 'FORM3_SMILE',
    rounds: [{ subStep: null, budget: 'form3', base: 0, span: 1, kind: 'perf' }],
  },
};

export const PHASE_FORM: Partial<Record<Phase, FormId>> = {
  FORM1_SUFFERING: 'form1', FORM2_NO_LAUGH: 'form2', FORM3_SMILE: 'form3',
};

/** Used only if the brain has no line for an offer beat. */
export const FALLBACK_OFFERS: Record<string, string> = {
  'form1.offer': 'Counter-offer: one e-scooter. For all of you. Take turns.',
  'form2.offer': 'Revised counter-offer: a rail replacement bus. It arrives in forty minutes. Probably.',
  'form3.offer': 'Final offer. A rickshaw. The driver is my cousin.',
};

export const INTRO_BEATS = ['intro.announce', 'intro.hello', 'intro.colleagues', 'intro.authority', 'intro.obliged'];
export const FORM2_JOKES = ['form2.joke1', 'form2.joke2', 'form2.joke3'];
export const FINALE_BEATS: Array<[beat: string, progressAfter: number]> = [
  ['finale.detector', 0.1],
  ['finale.malfunction', 0.3],
  ['finale.confession', 0.55],
  ['finale.friends', 0.8],
  ['finale.delete', 1],
];

/** Milestones for player_joined events. */
export const JOIN_MILESTONES = [1, 5, 10, 20, 30, 50];
