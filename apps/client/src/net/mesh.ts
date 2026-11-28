// Orchestrator-owned: face-mesh subset shared by /play (encode + send) and /screen (decode + draw).
// Contours of the MediaPipe 478-point face mesh: face oval, lips, eyes, brows, irises + a nose line.
// Only these ~130 quantised points leave the phone (never images).
import { FaceLandmarker } from '@mediapipe/tasks-vision';

type Conn = { start: number; end: number };

const NOSE_LINE = [168, 6, 197, 195, 5, 4, 1, 19, 94, 2];

const GROUPS: Conn[][] = [
  FaceLandmarker.FACE_LANDMARKS_FACE_OVAL,
  FaceLandmarker.FACE_LANDMARKS_LIPS,
  FaceLandmarker.FACE_LANDMARKS_LEFT_EYE,
  FaceLandmarker.FACE_LANDMARKS_RIGHT_EYE,
  FaceLandmarker.FACE_LANDMARKS_LEFT_EYEBROW,
  FaceLandmarker.FACE_LANDMARKS_RIGHT_EYEBROW,
  FaceLandmarker.FACE_LANDMARKS_LEFT_IRIS,
  FaceLandmarker.FACE_LANDMARKS_RIGHT_IRIS,
  NOSE_LINE.slice(1).map((end, i) => ({ start: NOSE_LINE[i], end })),
];

const allConns: Conn[] = GROUPS.flat();

/** Landmark indices that are sent, in wire order. */
export const MESH_INDICES: number[] = [...new Set(allConns.flatMap((c) => [c.start, c.end]))].sort((a, b) => a - b);

const pos = new Map(MESH_INDICES.map((idx, i) => [idx, i]));

/** Edges as pairs of positions into the decoded point array. */
export const MESH_EDGES: [number, number][] = allConns.map((c) => [pos.get(c.start)!, pos.get(c.end)!]);

/**
 * Full 478-landmark array (normalised 0..1 image coords) -> flat quantised [x0,y0,x1,y1,…] (0..255),
 * cropped to the face's bounding box (aspect preserved, centred) and mirrored like a selfie.
 */
export function encodeMesh(landmarks: { x: number; y: number }[]): number[] {
  if (!landmarks || landmarks.length < 468) return [];
  let minX = 1, minY = 1, maxX = 0, maxY = 0;
  for (const i of MESH_INDICES) {
    const p = landmarks[i]; if (!p) continue;
    if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
  }
  const size = Math.max(maxX - minX, maxY - minY) || 1;
  const ox = (size - (maxX - minX)) / 2, oy = (size - (maxY - minY)) / 2;
  const out: number[] = [];
  for (const i of MESH_INDICES) {
    const p = landmarks[i] ?? { x: 0, y: 0 };
    const x = 1 - (p.x - minX + ox) / size; // mirror
    const y = (p.y - minY + oy) / size;
    out.push(Math.max(0, Math.min(255, Math.round(x * 255))), Math.max(0, Math.min(255, Math.round(y * 255))));
  }
  return out;
}

/** Flat quantised array -> points in 0..1. */
export function decodeMesh(pts: number[]): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i + 1 < pts.length; i += 2) out.push({ x: pts[i] / 255, y: pts[i + 1] / 255 });
  return out;
}
