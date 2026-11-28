// player.metrics -> RoomStats + brain events (§6 Aggregation).
import { ACTIVE_WINDOW_MS, type FormId, type PlayerMetricsMsg, type RoomStats, type Step, type SubStep } from '@grant/shared';
import type { BrainEvent } from '../contracts';
import type { PlayerRec } from '../room';

export interface AggCtx {
  now: number;
  form: FormId | null;
  step: Step;
  subStep: SubStep;
  sufferingTarget: number;
}

/** Heartbeats come every 2 s; give a little slack so players don't flicker in/out of "active". */
const ACTIVE_MS = ACTIVE_WINDOW_MS + 1500;
const FRESH_METRICS_MS = 2000;
const LAUGH_RECENT_MS = 500;
const VIOLATION_DEBOUNCE_MS = 1500;

export class Aggregator {
  violations = 0;
  private fakeHistory: Array<[t: number, fake: number]> = [];
  private lastFakeEventAt = 0;
  private sighCrossed = new Set<number>();
  private silentSince: number | null = null;
  private lastSilentEventAt = 0;
  private lastViolationEventAt = 0;
  private lastViolationsSeen = 0;

  constructor(private emit: (e: BrainEvent) => void) {}

  /** Reset per form (violations etc.). */
  resetForm() {
    this.violations = 0;
    this.lastViolationsSeen = 0;
    this.resetRound();
  }

  /** Reset per ACTIVE round (suffering crossings, silence timers). */
  resetRound() {
    this.sighCrossed.clear();
    this.silentSince = null;
    this.fakeHistory = [];
  }

  /** Called for every accepted player.metrics message. */
  onMetrics(p: PlayerRec, m: PlayerMetricsMsg, ctx: AggCtx) {
    const now = ctx.now;
    p.metrics = m;
    p.metricsAt = now;
    p.lastSeen = now;
    const state = m.state ?? 'neutral';
    const newLaugh = m.laugh === true || (state === 'laughing' && p.prevFaceState !== 'laughing');
    if (m.laugh === true || state === 'laughing') p.lastLaughAt = now;
    if (newLaugh && ctx.form === 'form2' && ctx.step === 'ACTIVE' && now - p.lastViolationAt > VIOLATION_DEBOUNCE_MS) {
      p.lastViolationAt = now;
      this.violations++;
    }
    if (state === 'FAKE') { if (p.fakeSince == null) p.fakeSince = now; } else p.fakeSince = null;
    p.prevFaceState = state;
  }

  private fresh(p: PlayerRec, ctx: AggCtx): PlayerMetricsMsg | null {
    const m = p.metrics;
    if (!m || ctx.now - p.metricsAt > FRESH_METRICS_MS) return null;
    if (m.form !== ctx.form) return null;
    return m;
  }

  compute(players: PlayerRec[], ctx: AggCtx): RoomStats {
    const stats: RoomStats = { players: 0, active: 0, echt: 0, fake: 0, laughing: 0, violations: this.violations, suffering: 0 };
    let sufferSum = 0;
    for (const p of players) {
      if (!p.connected) continue;
      stats.players++;
      if (ctx.now - p.lastSeen > ACTIVE_MS) continue;
      stats.active++;
      const m = this.fresh(p, ctx);
      if (!m) continue;
      if (ctx.now - p.lastLaughAt < LAUGH_RECENT_MS) stats.laughing++;
      if (typeof m.manual === 'number') {
        if (ctx.form === 'form3' && m.manual >= 0.5) stats.echt++;
        if (ctx.form === 'form1') sufferSum += clamp01(m.manual);
        continue;
      }
      if (m.state === 'ECHT') stats.echt++;
      else if (m.state === 'FAKE') stats.fake++;
      if (ctx.form === 'form1' && m.subStep === ctx.subStep && typeof m.sufferingPoints === 'number') {
        sufferSum += clamp01(m.sufferingPoints / Math.max(0.01, ctx.sufferingTarget));
      }
    }
    stats.suffering = stats.active > 0 ? clamp01(sufferSum / stats.active) : 0;
    return stats;
  }

  /** Detect room events from the latest stats. Only during ACTIVE steps. */
  detect(stats: RoomStats, players: PlayerRec[], ctx: AggCtx) {
    const now = ctx.now;
    if (ctx.step !== 'ACTIVE') return;

    if (ctx.form === 'form1') {
      for (const th of [0.5, 0.8]) {
        if (stats.suffering >= th && !this.sighCrossed.has(th)) {
          this.sighCrossed.add(th);
          this.emit({ type: 'big_sigh', detail: { suffering: stats.suffering, threshold: th } });
        }
      }
      this.silence(stats.active > 0 && stats.suffering < 0.05, 5000, now, { suffering: stats.suffering });
    }

    if (ctx.form === 'form2') {
      if (this.violations > this.lastViolationsSeen && now - this.lastViolationEventAt > 3000) {
        this.lastViolationEventAt = now;
        this.emit({ type: 'laugh_violation', detail: { violations: this.violations, laughing: stats.laughing } });
      }
      this.lastViolationsSeen = this.violations;
    }

    if (ctx.form === 'form3') {
      this.fakeHistory.push([now, stats.fake]);
      while (this.fakeHistory.length && now - this.fakeHistory[0][0] > 2000) this.fakeHistory.shift();
      const minFake = Math.min(...this.fakeHistory.map(([, f]) => f));
      let longFake = false;
      for (const p of players) {
        if (p.connected && p.fakeSince != null && now - p.fakeSince > 3000) { longFake = true; p.fakeSince = now; }
      }
      if ((stats.fake - minFake >= 2 || longFake) && now - this.lastFakeEventAt > 4000) {
        this.lastFakeEventAt = now;
        this.emit({ type: 'fake_smile', detail: { fake: stats.fake, echt: stats.echt } });
      }
      const share = stats.active > 0 ? stats.echt / stats.active : 0;
      this.silence(stats.active > 0 && share < 0.2, 8000, now, { echtShare: share });
    }
  }

  private silence(isSilent: boolean, holdMs: number, now: number, detail: Record<string, unknown>) {
    if (!isSilent) { this.silentSince = null; return; }
    if (this.silentSince == null) { this.silentSince = now; return; }
    if (now - this.silentSince >= holdMs && now - this.lastSilentEventAt > holdMs) {
      this.lastSilentEventAt = now;
      this.silentSince = now;
      this.emit({ type: 'room_silent', detail });
    }
  }
}

function clamp01(x: number) { return Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0; }
