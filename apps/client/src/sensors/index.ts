// CONTRACT (orchestrator) — public API of the sensing layer used by /play (agent D).
// Implemented by agent B in sensors/*.ts. Signatures are stable; additions are marked "Additive".
//
//   startMedia(opts?)                         -> Promise<MediaHandles>   (call directly in a tap handler)
//   useFaceSensor({ videoEl, stream, thresholds, baseline, enabled, mode? }) -> FaceSensor
//   useMicSensor({ stream, audioCtx, thresholds, paused, scoring, detectLaughs }) -> MicSensor
//   calibrateNeutral(face, ms = 2000, onProgress?) -> Promise<Baseline>
//
// Notes for the UI:
// - Keep the <video> element rendered (e.g. tiny/opacity 0) rather than display:none — iOS stops
//   decoding hidden videos and the face loop would freeze.
// - Form 2 (no laugh): pass mode: 'laugh' so `state` becomes 'laughing'; `laughCount` increments on
//   every laugh onset in any mode (use its delta for PlayerMetricsMsg.laugh).
// - Form 3 (smile): default mode 'smile' -> ECHT / FAKE / neutral (a real laugh counts as ECHT).
// - v2 Form 1 (grumpiest face): mode 'grumpy' -> neutral / grumpy; reading.grumpy is 0..1 in every mode.
// - v2: face.landmarksRef (478 landmarks, for the mesh overlay + player.mesh) and face.blendRef (52 blendshapes).
// - Nothing (frames or audio) ever leaves the phone; only numbers are exposed.

export type {
  MediaHandles, Baseline, FaceMode, FaceReading, FaceSensor, MicReading, MicSensor, Landmark,
} from './types';
export { EMPTY_FACE_READING, EMPTY_MIC_READING } from './types';

export { startMedia, stopMedia, getAudioContext } from './media';
export { useFaceSensor, attachStream } from './useFaceSensor';
export { useMicSensor } from './useMicSensor';
export { calibrateNeutral, DEFAULT_BASELINE } from './calibrate';
export { loadFaceLandmarker, FaceStateMachine, extractMetrics, grumpyScore, GRUMPY_GAIN, BIG_GRIN } from './face';
export { MicProcessor, rmsToLevel } from './audio';
