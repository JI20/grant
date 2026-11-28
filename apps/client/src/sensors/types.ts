// Public types of the sensing layer (re-exported from ./index.ts).
import type { Caps, FaceState } from '@grant/shared';

export interface MediaHandles {
  videoStream: MediaStream | null;   // front camera, video only
  audioStream: MediaStream | null;   // mic, no echoCancellation/noiseSuppression/AGC
  audioCtx: AudioContext | null;     // created + resumed inside the tap gesture
  caps: Caps;
  errors: string[];
}

export interface Baseline { eyesRaw: number; smile: number; /** Additive (v2): neutral grumpy score */ grumpyRaw?: number }

/**
 * Which states the face state machine may output.
 * - 'smile' (default): neutral | ECHT | FAKE  (form 3; a real laugh counts as ECHT)
 * - 'laugh': neutral | laughing             (form 2)
 * - 'grumpy': neutral | grumpy              (form 1, v2: grumpiest face)
 * `reading.laughing` and `laughCount` are computed in every mode.
 */
export type FaceMode = 'smile' | 'laugh' | 'grumpy';

export interface FaceReading {
  hasFace: boolean;
  smile: number;     // avg(mouthSmileLeft, mouthSmileRight)
  eyesRaw: number;   // avg(eyeSquintL/R, cheekSquintL/R)
  eyes: number;      // eyesRaw - baseline.eyesRaw
  state: FaceState;  // hysteresis state machine output
  fps: number;
  t: number;
  /** Additive: laugh condition (smile > smileLaugh held laughHoldMs) currently on, in any mode. */
  laughing?: boolean;
  /** Additive (v2): grumpy-face score 0..1 (brows down, frown, sneer, pressed lips) relative to neutral. */
  grumpy?: number;
  grumpyRaw?: number;
}

/** Additive (v2): one normalised face landmark (0..1 image coords). */
export interface Landmark { x: number; y: number; z: number }

export interface FaceSensor {
  ready: boolean;              // model loaded and frames flowing
  error: string | null;
  reading: FaceReading;        // React state, updated ~10 Hz (for rendering)
  ref: { current: FaceReading }; // updated every processed frame (for sending metrics)
  laughCount: number;          // increments on each new 'laughing' onset
  /** Additive (v2): latest 478 landmarks of the tracked face (null = no face). Updated every processed frame. */
  landmarksRef: { current: Landmark[] | null; version: number; videoW: number; videoH: number };
  /** Additive (v2): latest blendshape scores by name (52 categories). */
  blendRef: { current: Record<string, number> };
}

export interface MicReading {
  level: number;            // 0..1 (-60..-10 dBFS)
  floor: number;            // background floor (rolling 10th percentile, learned while not scoring)
  above: number;            // max(0, level - floor)
  sufferingPoints: number;  // accumulated while scoring (reset via resetRound)
  laughCount: number;       // increments on each detected laugh burst (while scoring + detectLaughs)
  t: number;
}

export interface MicSensor {
  ready: boolean;
  error: string | null;
  reading: MicReading;        // React state ~10 Hz
  ref: { current: MicReading };
  resetRound(): void;         // zero sufferingPoints (call at the start of each round)
}

export const EMPTY_FACE_READING: FaceReading = {
  hasFace: false, smile: 0, eyesRaw: 0, eyes: 0, state: 'neutral', fps: 0, t: 0, laughing: false, grumpy: 0, grumpyRaw: 0,
};

export const EMPTY_MIC_READING: MicReading = {
  level: 0, floor: 0, above: 0, sufferingPoints: 0, laughCount: 0, t: 0,
};
