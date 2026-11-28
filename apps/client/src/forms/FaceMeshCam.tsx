// Live face-mesh overlay for the phone camera (drawn on top of the mirrored <video> in the cam dock).
// Tesselation (thin) + contours / irises (bright), coloured by the current face state, plus a sci-fi HUD.
import { useEffect, useRef } from 'react';
import { FaceLandmarker } from '@mediapipe/tasks-vision';
import type { FaceState } from '@grant/shared';
import type { FaceMode, FaceSensor } from '../sensors';
import { faceDelegate } from '../sensors/face';

type Conn = { start: number; end: number };

const TESS: Conn[] = FaceLandmarker.FACE_LANDMARKS_TESSELATION;
const CONTOURS: Conn[] = [
  ...FaceLandmarker.FACE_LANDMARKS_FACE_OVAL,
  ...FaceLandmarker.FACE_LANDMARKS_LIPS,
  ...FaceLandmarker.FACE_LANDMARKS_LEFT_EYE,
  ...FaceLandmarker.FACE_LANDMARKS_RIGHT_EYE,
  ...FaceLandmarker.FACE_LANDMARKS_LEFT_EYEBROW,
  ...FaceLandmarker.FACE_LANDMARKS_RIGHT_EYEBROW,
];
const IRISES: Conn[] = [...FaceLandmarker.FACE_LANDMARKS_LEFT_IRIS, ...FaceLandmarker.FACE_LANDMARKS_RIGHT_IRIS];

export const STATE_COLOR: Record<FaceState, string> = {
  neutral: '#5ff3ff', grumpy: '#ff8a1f', laughing: '#ffd400', ECHT: '#3ee07a', FAKE: '#ff3b5c',
};

function rgba(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

const BARS: Record<FaceMode, { label: string; keys: string[]; gain?: number }[]> = {
  grumpy: [
    { label: 'browDown', keys: ['browDownLeft', 'browDownRight'] },
    { label: 'mouthFrown', keys: ['mouthFrownLeft', 'mouthFrownRight'], gain: 2 },
    { label: 'noseSneer', keys: ['noseSneerLeft', 'noseSneerRight'], gain: 1.5 },
    { label: 'mouthPress', keys: ['mouthPressLeft', 'mouthPressRight'], gain: 1.5 },
  ],
  smile: [
    { label: 'mouthSmile', keys: ['mouthSmileLeft', 'mouthSmileRight'] },
    { label: 'eyeSquint', keys: ['eyeSquintLeft', 'eyeSquintRight'] },
    { label: 'cheekSquint', keys: ['cheekSquintLeft', 'cheekSquintRight'] },
  ],
  laugh: [
    { label: 'mouthSmile', keys: ['mouthSmileLeft', 'mouthSmileRight'] },
    { label: 'jawOpen', keys: ['jawOpen'] },
    { label: 'cheekSquint', keys: ['cheekSquintLeft', 'cheekSquintRight'] },
  ],
};

export function FaceMeshCam({ face, mode, visible, showBars = true }: {
  face: FaceSensor; mode: FaceMode; visible: boolean; showBars?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef<FaceState>('neutral');
  stateRef.current = face.reading.state;

  useEffect(() => {
    if (!visible) return;
    const cv = canvasRef.current;
    if (!cv) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    let raf = 0;
    let lastVersion = -1;
    let lastW = 0, lastH = 0;
    const lmRef = face.landmarksRef;

    const draw = () => {
      raf = requestAnimationFrame(draw);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const W = Math.round(cv.clientWidth * dpr), H = Math.round(cv.clientHeight * dpr);
      if (W !== lastW || H !== lastH) { cv.width = W; cv.height = H; lastW = W; lastH = H; lastVersion = -1; }
      if (lmRef.version === lastVersion) return;
      lastVersion = lmRef.version;
      ctx.clearRect(0, 0, W, H);
      const lms = lmRef.current;
      const vw = lmRef.videoW || 480, vh = lmRef.videoH || 640;
      if (!lms || !W || !H) return;
      // object-fit: cover mapping + selfie mirror
      const s = Math.max(W / vw, H / vh);
      const dx = (W - vw * s) / 2, dy = (H - vh * s) / 2;
      const X = (i: number) => W - (lms[i].x * vw * s + dx);
      const Y = (i: number) => lms[i].y * vh * s + dy;
      const color = STATE_COLOR[stateRef.current] ?? STATE_COLOR.neutral;

      ctx.lineCap = 'round';
      // tesselation
      ctx.strokeStyle = rgba(color, 0.22);
      ctx.lineWidth = 0.7 * dpr;
      ctx.beginPath();
      for (const c of TESS) {
        if (!lms[c.start] || !lms[c.end]) continue;
        ctx.moveTo(X(c.start), Y(c.start)); ctx.lineTo(X(c.end), Y(c.end));
      }
      ctx.stroke();
      // contours with glow
      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur = 10 * dpr;
      ctx.strokeStyle = rgba(color, 0.95);
      ctx.lineWidth = 1.8 * dpr;
      ctx.beginPath();
      for (const c of CONTOURS) {
        if (!lms[c.start] || !lms[c.end]) continue;
        ctx.moveTo(X(c.start), Y(c.start)); ctx.lineTo(X(c.end), Y(c.end));
      }
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4 * dpr;
      ctx.beginPath();
      for (const c of IRISES) {
        if (!lms[c.start] || !lms[c.end]) continue;
        ctx.moveTo(X(c.start), Y(c.start)); ctx.lineTo(X(c.end), Y(c.end));
      }
      ctx.stroke();
      ctx.restore();
      // landmark dots (every 4th)
      ctx.fillStyle = rgba(color, 0.75);
      const r = 1.1 * dpr;
      for (let i = 0; i < Math.min(lms.length, 468); i += 4) {
        ctx.fillRect(X(i) - r / 2, Y(i) - r / 2, r, r);
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [visible, face.landmarksRef]);

  const r = face.reading;
  const blend = face.blendRef.current;
  const color = STATE_COLOR[r.state] ?? STATE_COLOR.neutral;
  const bars = BARS[mode];
  const lmCount = face.landmarksRef.current?.length ?? 0;

  return (
    <div className="mesh-cam" style={{ ['--mc' as string]: color }}>
      <canvas ref={canvasRef} className="mesh-canvas" />
      <div className="mesh-scan" />
      <span className="mc-corner tl" /><span className="mc-corner tr" /><span className="mc-corner bl" /><span className="mc-corner br" />
      <div className="mc-top">
        <span className="mc-live"><i />LIVE</span>
        <span className="mc-chip">FaceLandmarker · on-device{faceDelegate ? ` · ${faceDelegate}` : ''}</span>
      </div>
      {!r.hasFace && face.ready && <div className="mc-noface">Kein Gesicht erkannt</div>}
      {!face.ready && <div className="mc-noface">{face.error ? 'Kamera-Fehler' : 'KI-Modell lädt…'}</div>}
      <div className="mc-bottom">
        <div className="mc-stats">
          <b>{lmCount || 478}</b> Landmarks · <b>52</b> Blendshapes · <b>{Math.round(r.fps || 0)}</b> fps
        </div>
        {showBars && (
          <div className="mc-bars">
            {bars.map((b) => {
              const v = Math.min(1, (b.keys.reduce((a, k) => a + (blend[k] ?? 0), 0) / b.keys.length) * (b.gain ?? 1));
              return (
                <div className="mc-bar" key={b.label}>
                  <span>{b.label}</span>
                  <div><i style={{ width: `${v * 100}%` }} /></div>
                  <em>{v.toFixed(2)}</em>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
