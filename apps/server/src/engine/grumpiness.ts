import { SLICES } from '@grant/shared';

export type SliceKey = keyof typeof SLICES;

export const clamp01 = (x: number) => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0);

/** G = from - (from - to) * progress */
export function grumpinessFor(slice: SliceKey, progress: number): number {
  const [from, to] = SLICES[slice];
  return from - (from - to) * clamp01(progress);
}

/**
 * floor = (t/T)^2, ceil = min(1, t/T + 0.3), progress = clamp(perf, floor, ceil).
 * A shy room still finishes on time; a loud room can't finish in 3 s.
 */
export function boundedProgress(perf: number, t: number, T: number, ceilSlack = 0.3): number {
  const tp = clamp01(T > 0 ? t / T : 1);
  const floor = tp * tp;
  const ceil = Math.min(1, tp + ceilSlack);
  return Math.min(Math.max(clamp01(perf), floor), ceil);
}
