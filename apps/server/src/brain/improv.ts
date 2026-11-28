// Improv pipeline: skip rules -> LLM (timeout) -> validate -> fallback to canned.
import { IMPROV_COOLDOWN_MS, IMPROV_TIMEOUT_MS, type Action, type Emotion } from '@grant/shared';
import type { BrainEvent, BrainSnapshot } from '../contracts';
import { callLlm, getLlmProvider, type ImprovResult } from './llm';
import { EMOTIONS } from './script';

export const IMPROV_ACTIONS: Action[] = ['shutter_slam', 'fax'];
/** Minimum gap between canned reactions (when improv is off or fails). */
export const CANNED_COOLDOWN_MS = 5000;

const BLOCKLIST = [
  /\bf+u+c+k/i, /\bshit/i, /\bbitch/i, /\bass(hole)?\b/i, /\bdamn\b/i, /\bbastard/i, /\bcrap\b/i,
  /\bnazi/i, /\bhitler/i, /\bsoeder\b|\bsöder\b/i, /\breiter\b/i, /\bscholz\b|\bmerz\b/i,
  /\b(fat|ugly|old|skinny|bald|black|white|gay)\b/i,
  /\b(train|replacement)\b.*\b(is|will be) (coming|on its way|arriving)\b/i,
  /\bhal\b|\bglados\b|\bskynet\b/i,
  // German
  /schei(ß|ss)e?/i, /\barsch/i, /\bfick/i, /\bverdammt/i, /\bhure/i, /\bidiot/i, /\bdepp/i, /\btrottel/i,
  /\b(fett|hässlich|dick|glatze|schwul)/i,
  /\b(zug|ersatzzug)\b.*\b(kommt|ist unterwegs|fährt ein)\b/i,
];

export interface ValidLine { line: string; en?: string; emotion: Emotion; actions: Action[] }

export function validate(r: ImprovResult | null): ValidLine | null {
  if (!r || typeof r.line !== 'string') return null;
  const line = r.line.replace(/\s+/g, ' ').replace(/^["'\s]+|["'\s]+$/g, '').trim();
  if (!line) return null;
  const words = line.split(' ').filter(Boolean).length;
  if (words > 20) return null;
  if (BLOCKLIST.some((re) => re.test(line))) return null;
  const emotion = (EMOTIONS as string[]).includes(String(r.emotion)) ? (r.emotion as Emotion) : 'annoyed';
  // The finale owns 'smiling'; improv must not smile early.
  const safeEmotion: Emotion = emotion === 'smiling' ? 'cracking' : emotion;
  const actions = (IMPROV_ACTIONS as string[]).includes(String(r.action)) ? [r.action as Action] : [];
  const enRaw = typeof r.en === 'string' ? r.en.replace(/\s+/g, ' ').trim() : '';
  const en = enRaw && enRaw.split(' ').length <= 30 && !BLOCKLIST.some((re) => re.test(enRaw)) ? enRaw : undefined;
  return { line, en, emotion: safeEmotion, actions };
}

export type SkipReason = 'speaking' | 'scripted_due' | 'cooldown' | null;

export class ImprovGate {
  private lastAny = 0;
  private lastImprov = 0;

  skipReason(snap: BrainSnapshot, now = Date.now()): SkipReason {
    if (snap.speaking) return 'speaking';
    if (snap.scriptedDueInMs !== null && snap.scriptedDueInMs < 3000) return 'scripted_due';
    if (now - this.lastAny < CANNED_COOLDOWN_MS) return 'cooldown';
    if (snap.improv && now - this.lastImprov < IMPROV_COOLDOWN_MS) return 'cooldown';
    return null;
  }

  markSpoken(kind: 'improv' | 'canned', now = Date.now()) {
    this.lastAny = now;
    if (kind === 'improv') this.lastImprov = now;
  }
}

/** LLM line within IMPROV_TIMEOUT_MS, validated; null on timeout / failure / invalid. Never throws. */
export async function improvise(event: BrainEvent, snap: BrainSnapshot, recent: string[]): Promise<ValidLine | null> {
  const ctrl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((res) => {
    timer = setTimeout(() => { ctrl.abort(); res(null); }, IMPROV_TIMEOUT_MS);
  });
  try {
    const r = await Promise.race([callLlm(event, snap, recent, ctrl.signal).catch((err) => {
      if (getLlmProvider() !== 'mock') console.warn('[brain] llm failed:', (err as Error).message);
      return null;
    }), timeout]);
    return validate(r);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
