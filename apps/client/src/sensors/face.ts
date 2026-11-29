// FaceLandmarker loader (singleton) + blendshape metrics + hysteresis state machine.
import type { FaceLandmarker, FaceLandmarkerResult } from '@mediapipe/tasks-vision';
import type { FaceState, Thresholds } from '@grant/shared';
import type { FaceMode } from './types';

const MP_VERSION = '0.10.35';
const SOURCES = [
  { wasm: '/mediapipe/wasm', model: '/mediapipe/face_landmarker.task' },
  {
    wasm: `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/wasm`,
    model: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
  },
];

let landmarkerP: Promise<FaceLandmarker> | null = null;
export let faceDelegate: 'GPU' | 'CPU' | null = null;

async function createLandmarker(): Promise<FaceLandmarker> {
  const { FilesetResolver, FaceLandmarker: FL } = await import('@mediapipe/tasks-vision');
  let lastErr: unknown = null;
  // local/LAN: self-hosted first (venue Wi-Fi). Public host/tunnel: CDN first, so 100+ phones don't pull ~15 MB each through our server.
  const h = typeof location !== 'undefined' ? location.hostname : 'localhost';
  const isLocal = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\])/.test(h) || h.endsWith('.local');
  for (const src of isLocal ? SOURCES : [...SOURCES].reverse()) {
    let fileset;
    try { fileset = await FilesetResolver.forVisionTasks(src.wasm); } catch (e) { lastErr = e; continue; }
    for (const delegate of ['GPU', 'CPU'] as const) {
      try {
        const lm = await FL.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: src.model, delegate },
          runningMode: 'VIDEO',
          numFaces: 1,
          outputFaceBlendshapes: true,
          outputFacialTransformationMatrixes: false,
        });
        faceDelegate = delegate;
        return lm;
      } catch (e) {
        lastErr = e;
      }
    }
  }
  throw lastErr ?? new Error('FaceLandmarker failed to load');
}

/** Loads the model once and reuses it. Safe to call early (e.g. right after the Join tap) to preload. */
export function loadFaceLandmarker(): Promise<FaceLandmarker> {
  if (!landmarkerP) {
    landmarkerP = createLandmarker().catch((e) => { landmarkerP = null; throw e; });
  }
  return landmarkerP;
}

let lastTs = 0;
/** detectForVideo with a strictly increasing timestamp (shared across all callers). */
export function detect(lm: FaceLandmarker, video: HTMLVideoElement, now: number): FaceLandmarkerResult {
  const ts = Math.max(now, lastTs + 1);
  lastTs = ts;
  return lm.detectForVideo(video, ts);
}

export interface RawFace {
  hasFace: boolean; smile: number; eyesRaw: number;
  /** v2: raw grumpy-face score (before neutral baseline). */
  grumpyRaw: number;
  /** v2: all blendshape scores by name. */
  blend: Record<string, number>;
  /** v2: 478 normalised landmarks of face 0, or null. */
  landmarks: { x: number; y: number; z: number }[] | null;
}

/** Grumpiest face: lowered brows, frown, nose sneer, pressed lips; smiling cancels it out. */
export function grumpyScore(g: (n: string) => number): number {
  const browDown = (g('browDownLeft') + g('browDownRight')) / 2;
  const frown = (g('mouthFrownLeft') + g('mouthFrownRight')) / 2;
  const sneer = (g('noseSneerLeft') + g('noseSneerRight')) / 2;
  const press = (g('mouthPressLeft') + g('mouthPressRight')) / 2;
  const pout = g('mouthShrugLower');
  const smile = (g('mouthSmileLeft') + g('mouthSmileRight')) / 2;
  const raw = 0.42 * browDown + 0.25 * frown + 0.18 * sneer + 0.1 * press + 0.1 * pout - 0.35 * smile;
  return Math.max(0, raw);
}

/** Gain applied to (grumpyRaw - neutral) to get a 0..1 score. */
export const GRUMPY_GAIN = 2.6;

export function extractMetrics(res: FaceLandmarkerResult | null | undefined): RawFace {
  const cats = res?.faceBlendshapes?.[0]?.categories;
  const lms = res?.faceLandmarks?.[0] ?? null;
  if (!cats || cats.length === 0) return { hasFace: false, smile: 0, eyesRaw: 0, grumpyRaw: 0, blend: {}, landmarks: null };
  const blend: Record<string, number> = {};
  for (const c of cats) blend[c.categoryName] = c.score;
  const g = (n: string) => blend[n] ?? 0;
  const smile = (g('mouthSmileLeft') + g('mouthSmileRight')) / 2;
  const eyesRaw = (g('eyeSquintLeft') + g('eyeSquintRight') + g('cheekSquintLeft') + g('cheekSquintRight')) / 4;
  return { hasFace: true, smile, eyesRaw, grumpyRaw: grumpyScore(g), blend, landmarks: lms && lms.length ? lms : null };
}

const EXIT_MS = 300;

/**
 * v4 lenient judge: a big grin / real laugh counts as ECHT even with little eye squint
 * (real laughter was being stamped FAKE too often).
 */
export const BIG_GRIN = 0.7;

/**
 * Hold-time + hysteresis state machine.
 *  laughing: smile > smileLaugh for laughHoldMs
 *  ECHT:     (smile ≥ BIG_GRIN) or (smile > smileOn && eyes > eyesDelta), for echtHoldMs
 *  FAKE:     moderate mouth-only smile (smileOn < smile < BIG_GRIN, eyes ≤ eyesDelta) for fakeHoldMs
 *  else neutral. Leaving a state needs EXIT_MS of its condition being false.
 */
export class FaceStateMachine {
  state: FaceState = 'neutral';
  private raw: FaceState = 'neutral';
  private rawSince = 0;
  private exitSince: number | null = null;

  laughOn = false;
  laughCount = 0;
  private laughRawSince: number | null = null;
  private laughOffSince: number | null = null;

  reset() {
    this.state = 'neutral'; this.raw = 'neutral'; this.rawSince = 0; this.exitSince = null;
    this.laughOn = false; this.laughRawSince = null; this.laughOffSince = null;
  }

  update(hasFace: boolean, smile: number, eyes: number, t: number, th: Thresholds, mode: FaceMode, grumpy = 0): FaceState {
    // --- laugh detector (all modes) ---
    const laughRaw = hasFace && smile > th.smileLaugh;
    if (laughRaw) {
      this.laughOffSince = null;
      if (this.laughRawSince == null) this.laughRawSince = t;
      if (!this.laughOn && t - this.laughRawSince >= th.laughHoldMs) {
        this.laughOn = true;
        this.laughCount++;
      }
    } else {
      this.laughRawSince = null;
      if (this.laughOn) {
        if (this.laughOffSince == null) this.laughOffSince = t;
        if (t - this.laughOffSince >= EXIT_MS) { this.laughOn = false; this.laughOffSince = null; }
      }
    }

    // --- main state ---
    let raw: FaceState = 'neutral';
    if (hasFace) {
      if (mode === 'laugh') raw = smile > th.smileLaugh ? 'laughing' : 'neutral';
      else if (mode === 'grumpy') raw = grumpy > (th.grumpyOn ?? 0.35) ? 'grumpy' : 'neutral';
      else if (smile >= Math.max(BIG_GRIN, th.smileOn)) raw = 'ECHT';
      else if (smile > th.smileOn) raw = eyes > th.eyesDelta ? 'ECHT' : 'FAKE';
    }
    if (raw !== this.raw) { this.raw = raw; this.rawSince = t; }
    if (mode === 'laugh' && (this.state === 'ECHT' || this.state === 'FAKE')) this.state = 'neutral';
    if (mode === 'smile' && this.state === 'laughing') this.state = 'neutral';
    if (mode !== 'grumpy' && this.state === 'grumpy') this.state = 'neutral';
    if (mode === 'grumpy' && this.state !== 'grumpy' && this.state !== 'neutral') this.state = 'neutral';

    if (raw === this.state) { this.exitSince = null; return this.state; }

    if (this.state !== 'neutral') {
      if (this.exitSince == null) this.exitSince = t;
      if (t - this.exitSince < EXIT_MS) return this.state;
    }
    const need =
      raw === 'ECHT' ? th.echtHoldMs : raw === 'FAKE' ? th.fakeHoldMs : raw === 'laughing' ? th.laughHoldMs : raw === 'grumpy' ? 250 : 0;
    if (raw === 'neutral') {
      this.state = 'neutral'; this.exitSince = null;
    } else if (t - this.rawSince >= need) {
      this.state = raw; this.exitSince = null;
    }
    return this.state;
  }
}

/** Rolling neutral-eyes estimate used until a calibration baseline exists. */
export class AutoBaseline {
  private samples: number[] = [];
  private gSamples: number[] = [];
  push(smile: number, eyesRaw: number, grumpyRaw = 0) {
    if (smile > 0.25) return;
    this.samples.push(eyesRaw);
    if (this.samples.length > 120) this.samples.shift();
    this.gSamples.push(grumpyRaw);
    if (this.gSamples.length > 120) this.gSamples.shift();
  }
  value(): number {
    if (this.samples.length < 5) return 0;
    return median(this.samples);
  }
  /** Neutral grumpy estimate: a low percentile, so a long grumpy face doesn't become 'neutral'. */
  grumpy(): number {
    if (this.gSamples.length < 5) return 0.05;
    const s = [...this.gSamples].sort((a, b) => a - b);
    return s[Math.floor(s.length * 0.2)];
  }
}

export function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}
