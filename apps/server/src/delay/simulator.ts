import type { DelayInfo } from '@grant/shared';

/** Fake S-Bahn delay. Real MVG data is out of scope. */
export function simulateDelay(delayMin = 7, now = Date.now()): DelayInfo {
  const d = Number.isFinite(delayMin) && delayMin > 0 ? Math.round(delayMin) : 7;
  return {
    line: 'S8',
    destination: 'Flughafen',
    delayMin: d,
    arrivalEta: new Date(now + d * 60_000).toISOString(),
  };
}
