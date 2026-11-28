// React hook: runs FaceLandmarker on a <video> at ~12 fps and exposes smile/eyes/state.
import { useEffect, useRef, useState } from 'react';
import type { Thresholds } from '@grant/shared';
import type { FaceLandmarker } from '@mediapipe/tasks-vision';
import { AutoBaseline, FaceStateMachine, GRUMPY_GAIN, detect, extractMetrics, loadFaceLandmarker } from './face';
import { EMPTY_FACE_READING, type Baseline, type FaceMode, type FaceReading, type FaceSensor, type Landmark } from './types';

const TARGET_FPS = 12;
const UI_MS = 90;

/** Make sure the stream is attached and playing (muted + playsInline for iOS). */
export function attachStream(videoEl: HTMLVideoElement, stream: MediaStream) {
  if (videoEl.srcObject !== stream) videoEl.srcObject = stream;
  videoEl.muted = true;
  videoEl.playsInline = true;
  videoEl.autoplay = true;
  videoEl.setAttribute('playsinline', '');
  videoEl.setAttribute('muted', '');
  if (videoEl.paused) videoEl.play().catch(() => undefined);
}

/** Attaches `stream` to `videoEl` (muted, playsInline) if not already attached, runs FaceLandmarker at ~12 fps. */
export function useFaceSensor(opts: {
  videoEl: HTMLVideoElement | null;
  stream: MediaStream | null;
  thresholds: Thresholds;
  baseline: Baseline | null;
  enabled: boolean;
  /** Additive: 'smile' (default) -> neutral/ECHT/FAKE, 'laugh' -> neutral/laughing. */
  mode?: FaceMode;
}): FaceSensor {
  const { videoEl, stream, enabled } = opts;
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState<FaceReading>(EMPTY_FACE_READING);
  const [laughCount, setLaughCount] = useState(0);
  const ref = useRef<FaceReading>(EMPTY_FACE_READING);
  const landmarksRef = useRef<FaceSensor['landmarksRef']>({ current: null, version: 0, videoW: 0, videoH: 0 }).current;
  const blendRef = useRef<FaceSensor['blendRef']>({ current: {} }).current;

  const thRef = useRef(opts.thresholds);
  thRef.current = opts.thresholds;
  const blRef = useRef(opts.baseline);
  blRef.current = opts.baseline;
  const modeRef = useRef<FaceMode>(opts.mode ?? 'smile');
  modeRef.current = opts.mode ?? 'smile';
  const smRef = useRef(new FaceStateMachine());
  const autoRef = useRef(new AutoBaseline());

  // Attach the stream to the video element.
  useEffect(() => {
    if (!videoEl || !stream) return;
    attachStream(videoEl, stream);
  }, [videoEl, stream]);

  // Detection loop.
  useEffect(() => {
    if (!enabled || !videoEl || !stream || stream.getVideoTracks().length === 0) {
      setReady(false);
      smRef.current.reset();
      const idle: FaceReading = { ...ref.current, state: 'neutral', laughing: false, fps: 0 };
      landmarksRef.current = null;
      landmarksRef.version++;
      ref.current = idle;
      setReading(idle);
      return;
    }
    let cancelled = false;
    let lm: FaceLandmarker | null = null;
    let raf = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastProc = 0;
    let lastUi = 0;
    let fpsCount = 0;
    let fpsSince = performance.now();
    let fps = 0;
    let gotFrame = false;
    let lastLaughCount = smRef.current.laughCount;

    const schedule = () => {
      if (cancelled) return;
      raf = requestAnimationFrame(tick);
      // Fallback in case rAF is throttled (e.g. low-power mode): keep a slow heartbeat.
      clearTimeout(timer);
      timer = setTimeout(() => { cancelAnimationFrame(raf); tick(); }, 250);
    };

    const tick = () => {
      if (cancelled) return;
      const now = performance.now();
      if (lm && now - lastProc >= 1000 / TARGET_FPS - 2) {
        if (videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
          lastProc = now;
          if (videoEl.paused) videoEl.play().catch(() => undefined);
          try {
            const res = detect(lm, videoEl, now);
            const m = extractMetrics(res);
            const th = thRef.current;
            if (m.hasFace) autoRef.current.push(m.smile, m.eyesRaw, m.grumpyRaw);
            const base = blRef.current?.eyesRaw ?? autoRef.current.value();
            const eyes = m.eyesRaw - base;
            const gBase = blRef.current?.grumpyRaw ?? autoRef.current.grumpy();
            const grumpy = m.hasFace ? Math.max(0, Math.min(1, (m.grumpyRaw - gBase) * GRUMPY_GAIN)) : 0;
            const state = smRef.current.update(m.hasFace, m.smile, eyes, now, th, modeRef.current, grumpy);
            landmarksRef.current = (m.landmarks as Landmark[] | null);
            landmarksRef.version++;
            landmarksRef.videoW = videoEl.videoWidth;
            landmarksRef.videoH = videoEl.videoHeight;
            blendRef.current = m.blend;
            fpsCount++;
            if (now - fpsSince >= 1000) { fps = (fpsCount * 1000) / (now - fpsSince); fpsCount = 0; fpsSince = now; }
            const r: FaceReading = {
              hasFace: m.hasFace, smile: m.smile, eyesRaw: m.eyesRaw, eyes, state,
              fps: Math.round(fps * 10) / 10, t: Date.now(), laughing: smRef.current.laughOn,
              grumpy, grumpyRaw: m.grumpyRaw,
            };
            ref.current = r;
            if (!gotFrame) { gotFrame = true; setReady(true); setError(null); }
            if (smRef.current.laughCount !== lastLaughCount) {
              lastLaughCount = smRef.current.laughCount;
              setLaughCount(lastLaughCount);
            }
            if (now - lastUi >= UI_MS) { lastUi = now; setReading(r); }
          } catch (e) {
            setError(`detect failed: ${String((e as Error)?.message ?? e)}`);
          }
        }
      }
      schedule();
    };

    loadFaceLandmarker()
      .then((l) => { if (!cancelled) { lm = l; schedule(); } })
      .catch((e) => { if (!cancelled) setError(`face model failed to load: ${String((e as Error)?.message ?? e)}`); });

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      clearTimeout(timer);
    };
  }, [enabled, videoEl, stream]);

  return { ready, error, reading, ref, laughCount, landmarksRef, blendRef };
}
