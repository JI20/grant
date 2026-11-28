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
  for (const src of SOURCES) {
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

export interface RawFace { hasFace: boolean; smile: number; eyesRaw: number }

export function extractMetrics(res: FaceLandmarkerResult | null | undefined): RawFace {
  const cats = res?.faceBlendshapes?.[0]?.categories;
  if (!cats || cats.length === 0) return { hasFace: false, smile: 0, eyesRaw: 0 };
  const m = new Map<string, number>();
  for (const c of cats) m.set(c.categoryName, c.score);
  const g = (n: string) => m.get(n) ?? 0;
  const smile = (g('mouthSmileLeft') + g('mouthSmileRight')) / 2;
  const eyesRaw = (g('eyeSquintLeft') + g('eyeSquintRight') + g('cheekSquintLeft') + g('cheekSquintRight')) / 4;
  return { hasFace: true, smile, eyesRaw };
}

const EXIT_MS = 300;

/**
 * Hold-time + hysteresis state machine.
 *  laughing: smile > smileLaugh for laughHoldMs
 *  ECHT:     smile > smileOn && eyes > eyesDelta for echtHoldMs
 *  FAKE:     smile > smileOn && eyes <= eyesDelta for fakeHoldMs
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

  update(hasFace: boolean, smile: number, eyes: number, t: number, th: Thresholds, mode: FaceMode): FaceState {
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
      else if (smile > th.smileOn) raw = eyes > th.eyesDelta ? 'ECHT' : 'FAKE';
    }
    if (raw !== this.raw) { this.raw = raw; this.rawSince = t; }
    if (mode === 'laugh' && (this.state === 'ECHT' || this.state === 'FAKE')) this.state = 'neutral';
    if (mode === 'smile' && this.state === 'laughing') this.state = 'neutral';

    if (raw === this.state) { this.exitSince = null; return this.state; }

    if (this.state !== 'neutral') {
      if (this.exitSince == null) this.exitSince = t;
      if (t - this.exitSince < EXIT_MS) return this.state;
    }
    const need =
      raw === 'ECHT' ? th.echtHoldMs : raw === 'FAKE' ? th.fakeHoldMs : raw === 'laughing' ? th.laughHoldMs : 0;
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
  push(smile: number, eyesRaw: number) {
    if (smile > 0.25) return;
    this.samples.push(eyesRaw);
    if (this.samples.length > 120) this.samples.shift();
  }
  value(): number {
    if (this.samples.length < 5) return 0;
    return median(this.samples);
  }
}

export function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}
