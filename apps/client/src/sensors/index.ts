// CONTRACT (orchestrator) — public API of the sensing layer used by /play (agent D).
// Agent B implements these in sensors/*.ts and re-exports them from here, keeping the signatures.
// STUB implementations below so the rest of the app compiles until agent B lands.
import type { Caps, FaceState, Thresholds } from '@grant/shared';

export interface MediaHandles {
  videoStream: MediaStream | null;   // front camera, video only
  audioStream: MediaStream | null;   // mic, no echoCancellation/noiseSuppression/AGC
  audioCtx: AudioContext | null;     // created + resumed inside the tap gesture
  caps: Caps;
  errors: string[];
}

/** Call DIRECTLY from a user tap handler (creates/resumes the AudioContext inside the gesture). */
export async function startMedia(_opts?: { camera?: boolean; mic?: boolean }): Promise<MediaHandles> {
  return { videoStream: null, audioStream: null, audioCtx: null, caps: { camera: false, mic: false, motion: false }, errors: ['stub'] };
}

export interface Baseline { eyesRaw: number; smile: number }

export interface FaceReading {
  hasFace: boolean;
  smile: number;     // avg(mouthSmileLeft, mouthSmileRight)
  eyesRaw: number;   // avg(eyeSquintL/R, cheekSquintL/R)
  eyes: number;      // eyesRaw - baseline.eyesRaw
  state: FaceState;  // hysteresis state machine output
  fps: number;
  t: number;
}

export interface FaceSensor {
  ready: boolean;              // model loaded and frames flowing
  error: string | null;
  reading: FaceReading;        // React state, updated ~10 Hz (for rendering)
  ref: { current: FaceReading }; // updated every processed frame (for sending metrics)
  laughCount: number;          // increments on each new 'laughing' onset
}

/** Attaches `stream` to `videoEl` (muted, playsInline) if not already attached, runs FaceLandmarker at ~12 fps. */
export function useFaceSensor(_opts: {
  videoEl: HTMLVideoElement | null;
  stream: MediaStream | null;
  thresholds: Thresholds;
  baseline: Baseline | null;
  enabled: boolean;
}): FaceSensor {
  const reading: FaceReading = { hasFace: false, smile: 0, eyesRaw: 0, eyes: 0, state: 'neutral', fps: 0, t: 0 };
  return { ready: false, error: 'stub', reading, ref: { current: reading }, laughCount: 0 };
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

export function useMicSensor(_opts: {
  stream: MediaStream | null;
  audioCtx: AudioContext | null;
  thresholds: Thresholds;
  paused: boolean;        // true while G.R.A.N.T. is speaking: no scoring, no floor learning
  scoring: boolean;       // true during an ACTIVE round: accumulate suffering + detect laughs
  detectLaughs: boolean;  // form2 step B
}): MicSensor {
  const reading: MicReading = { level: 0, floor: 0, above: 0, sufferingPoints: 0, laughCount: 0, t: 0 };
  return { ready: false, error: 'stub', reading, ref: { current: reading }, resetRound() {} };
}

/** Collects `ms` of readings while the player looks neutral; resolves with the median baseline. */
export async function calibrateNeutral(_face: FaceSensor, _ms = 2000, onProgress?: (p: number) => void): Promise<Baseline> {
  onProgress?.(1);
  return { eyesRaw: 0, smile: 0 };
}
