// packages/shared/src/constants.ts
import type { Thresholds } from './messages';
export const DEFAULT_THRESHOLDS: Thresholds = {
  smileOn: 0.5, smileLaugh: 0.6, eyesDelta: 0.12,
  echtHoldMs: 400, fakeHoldMs: 800, laughHoldMs: 300,
  micMargin: 0.08, laughBurst: 0.15,
};
export const METRICS_HZ = 5;              // phones send 5x/s during ACTIVE
export const HEARTBEAT_MS = 2000;         // otherwise
export const STATE_HZ = 5;                // server broadcast rate during forms
export const ACTIVE_WINDOW_MS = 2000;
export const IMPROV_COOLDOWN_MS = 8000;
export const IMPROV_TIMEOUT_MS = 2500;
export const DEMO_BUDGETS_MS = { form1A: 10000, form1B: 12000, form2A: 15000, form2B: 10000, form3: 45000 };
export const SLICES = { form1: [100, 70], form2: [70, 45], form3: [45, 1], finale: [1, 0] } as const;
export const ROOM_ID_DEFAULT = 'S8';
