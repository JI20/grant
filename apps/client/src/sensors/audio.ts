// Mic level analysis: RMS -> dBFS -> 0..1, background floor, suffering points, laugh bursts.
import type { Thresholds } from '@grant/shared';
import type { MicReading } from './types';

export const DB_MIN = -60;
export const DB_MAX = -10;
const FLOOR_WINDOW_MS = 5000;
const BURST_WINDOW_MS = 1500;
const BURST_COOLDOWN_MS = 1200;

export function rmsToLevel(rms: number): number {
  const db = 20 * Math.log10(Math.max(rms, 1e-9));
  return Math.min(1, Math.max(0, (db - DB_MIN) / (DB_MAX - DB_MIN)));
}

/** Pulls one RMS level out of an AnalyserNode. */
export class LevelMeter {
  private f32: Float32Array<ArrayBuffer> | null = null;
  private u8: Uint8Array<ArrayBuffer> | null = null;
  constructor(private an: AnalyserNode) {}
  level(): number {
    const an = this.an;
    let sum = 0;
    let n = 0;
    if (typeof an.getFloatTimeDomainData === 'function') {
      if (!this.f32 || this.f32.length !== an.fftSize) this.f32 = new Float32Array(an.fftSize);
      an.getFloatTimeDomainData(this.f32);
      for (let i = 0; i < this.f32.length; i++) { const v = this.f32[i]; sum += v * v; }
      n = this.f32.length;
    } else {
      if (!this.u8 || this.u8.length !== an.fftSize) this.u8 = new Uint8Array(an.fftSize);
      an.getByteTimeDomainData(this.u8);
      for (let i = 0; i < this.u8.length; i++) { const v = (this.u8[i] - 128) / 128; sum += v * v; }
      n = this.u8.length;
    }
    return rmsToLevel(Math.sqrt(sum / Math.max(1, n)));
  }
}

export interface MicFlags { paused: boolean; scoring: boolean; detectLaughs: boolean }

/** Pure state for mic scoring; feed it levels with timestamps. */
export class MicProcessor {
  private floorSamples: { t: number; v: number }[] = [];
  floor = 0;
  sufferingPoints = 0;
  laughCount = 0;
  level = 0;
  private burstEdges: number[] = [];
  private armed = true;
  private lastLaugh = -Infinity;
  private lastT: number | null = null;

  resetRound() {
    this.sufferingPoints = 0;
    this.burstEdges = [];
    this.armed = true;
  }

  update(level: number, t: number, th: Thresholds, f: MicFlags): MicReading {
    const dt = this.lastT == null ? 0 : Math.min(0.25, Math.max(0, (t - this.lastT) / 1000));
    this.lastT = t;
    this.level = level;

    if (!f.paused) {
      // Background floor: learn while not scoring (bootstrap with the first samples in any case).
      if (!f.scoring || this.floorSamples.length < 10) {
        this.floorSamples.push({ t, v: level });
        while (this.floorSamples.length && t - this.floorSamples[0].t > FLOOR_WINDOW_MS) this.floorSamples.shift();
        this.floor = percentile(this.floorSamples.map((s) => s.v), 0.1);
      }

      if (f.scoring) {
        this.sufferingPoints += Math.max(0, level - this.floor - th.micMargin) * dt;

        if (f.detectLaughs) {
          const hi = this.floor + th.laughBurst;
          const lo = this.floor + th.laughBurst * 0.5;
          if (this.armed && level > hi) {
            this.armed = false;
            this.burstEdges.push(t);
            this.burstEdges = this.burstEdges.filter((x) => t - x <= BURST_WINDOW_MS);
            if (this.burstEdges.length >= 2 && t - this.lastLaugh > BURST_COOLDOWN_MS) {
              this.laughCount++;
              this.lastLaugh = t;
              this.burstEdges = [];
            }
          } else if (!this.armed && level < lo) {
            this.armed = true;
          }
        }
      }
    }

    return {
      level,
      floor: this.floor,
      above: Math.max(0, level - this.floor),
      sufferingPoints: this.sufferingPoints,
      laughCount: this.laughCount,
      t,
    };
  }
}

export function percentile(xs: number[], p: number): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const idx = Math.min(s.length - 1, Math.max(0, Math.floor(p * (s.length - 1))));
  return s[idx];
}
