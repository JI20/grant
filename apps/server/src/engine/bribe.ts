// Bribe verdicts (no ML on the server). Phones judge their drawings on-device (MobileCLIP-S0) and send
// label/confidence/top with the final drawing; the server only validates, scores and relays.
import { BRIBE_LABELS, type BribeLabelId, type PlayerDrawingMsg } from '@grant/shared';

export const UNKNOWN: BribeLabelId = 'unknown';
const KNOWN_IDS = new Set(BRIBE_LABELS.map((l) => l.id));

export interface Verdict {
  label: BribeLabelId;
  confidence: number;
  top: { label: BribeLabelId; p: number }[];
  device: boolean; // false = phone had no model ('none') or sent nothing usable
}

const clamp01 = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0);
const round = (x: number) => Math.round(x * 1000) / 1000;

/** Never trusts the client blindly: unknown ids -> 'unknown', numbers clamped, top-3 only. */
export function sanitizeVerdict(m: PlayerDrawingMsg): Verdict {
  const label = typeof m.label === 'string' && KNOWN_IDS.has(m.label) ? m.label : UNKNOWN;
  const top = Array.isArray(m.top)
    ? m.top
        .filter((t) => t && typeof t.label === 'string' && KNOWN_IDS.has(t.label))
        .slice(0, 3)
        .map((t) => ({ label: t.label, p: round(clamp01(t.p)) }))
    : [];
  return { label, confidence: round(clamp01(m.confidence)), top, device: m.judgedBy === 'device' };
}

/** Bribe value for an accepted drawing (unknown/unjudged → 1: "formlos, aber angenommen"). */
export function bribeValue(label: BribeLabelId): number {
  return BRIBE_LABELS.find((b) => b.id === label)?.value ?? 1;
}

/** Short German comment for the phone. */
export function bribeComment(label: BribeLabelId, accepted: boolean): string {
  const l = BRIBE_LABELS.find((b) => b.id === label);
  if (!accepted) return 'Zu spät. Der Schalter ist geschlossen.';
  if (!l) return 'Formlos, aber angenommen. Wert: 1.';
  if (l.value >= 5) return `${l.de}! Das… wird wohlwollend geprüft.`;
  if (l.value >= 3) return `${l.de}. Angenommen.`;
  return `${l.de}? Na gut. Wert: ${l.value}.`;
}
