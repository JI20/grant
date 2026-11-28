// Neutral-face calibration: median of eyesRaw/smile/grumpyRaw over `ms`.
import { median } from './face';
import type { Baseline, FaceSensor } from './types';

export const DEFAULT_BASELINE: Baseline = { eyesRaw: 0.1, smile: 0.05, grumpyRaw: 0.05 };

/** Collects `ms` of readings while the player looks neutral; resolves with the median baseline. */
export function calibrateNeutral(face: FaceSensor, ms = 2000, onProgress?: (p: number) => void): Promise<Baseline> {
  return new Promise((resolve) => {
    const eyes: number[] = [];
    const smiles: number[] = [];
    const grumps: number[] = [];
    const start = performance.now();
    let lastT = -1;
    onProgress?.(0);
    const iv = setInterval(() => {
      const r = face.ref.current;
      if (r.hasFace && r.t !== lastT) {
        lastT = r.t;
        eyes.push(r.eyesRaw);
        smiles.push(r.smile);
        grumps.push(r.grumpyRaw ?? 0);
      }
      const p = Math.min(1, (performance.now() - start) / ms);
      onProgress?.(p);
      if (p >= 1) {
        clearInterval(iv);
        if (eyes.length < 3) resolve({ ...DEFAULT_BASELINE });
        else resolve({ eyesRaw: median(eyes), smile: median(smiles), grumpyRaw: median(grumps) });
      }
    }, 50);
  });
}
