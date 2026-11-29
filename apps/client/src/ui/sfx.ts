// All sound effects are synthesized with Web Audio (no files, no licences, free).
let ctx: AudioContext | null = null;

/** Create/resume the shared AudioContext. Call inside a user gesture. */
export function unlockAudio(): AudioContext | null {
  try {
    if (!ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') void ctx.resume();
  } catch {
    ctx = null;
  }
  return ctx;
}
export const getCtx = () => ctx;

function master(c: AudioContext, gain = 0.6) {
  const g = c.createGain();
  g.gain.value = gain;
  g.connect(c.destination);
  return g;
}

function noiseBuffer(c: AudioContext, seconds: number) {
  const buf = c.createBuffer(1, Math.floor(c.sampleRate * seconds), c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

function tone(c: AudioContext, out: AudioNode, freq: number, start: number, dur: number, type: OscillatorType = 'sine', vol = 0.3) {
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, start);
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(vol, start + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  o.connect(g).connect(out);
  o.start(start);
  o.stop(start + dur + 0.05);
}

/** Station announcement chime: three descending bell tones. */
export function gong() {
  const c = ctx; if (!c) return;
  const out = master(c, 0.5);
  const t = c.currentTime + 0.02;
  [784, 659, 523].forEach((f, i) => {
    const s = t + i * 0.55;
    tone(c, out, f, s, 2.2, 'sine', 0.35);
    tone(c, out, f * 2.01, s, 1.2, 'sine', 0.08);
    tone(c, out, f * 3.02, s, 0.6, 'triangle', 0.04);
  });
}

/** Heavy rubber stamp thud. */
export function stampThud() {
  const c = ctx; if (!c) return;
  const out = master(c, 0.9);
  const t = c.currentTime + 0.01;
  const o = c.createOscillator();
  const g = c.createGain();
  o.frequency.setValueAtTime(160, t);
  o.frequency.exponentialRampToValueAtTime(40, t + 0.18);
  g.gain.setValueAtTime(0.9, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
  o.connect(g).connect(out);
  o.start(t); o.stop(t + 0.3);
  const n = c.createBufferSource();
  n.buffer = noiseBuffer(c, 0.15);
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
  const ng = c.createGain();
  ng.gain.setValueAtTime(0.6, t);
  ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
  n.connect(lp).connect(ng).connect(out);
  n.start(t);
}

/** Roller shutter rattle (fast clicks then a clunk). */
export function shutterRattle(fast = true) {
  const c = ctx; if (!c) return;
  const out = master(c, 0.5);
  const t0 = c.currentTime + 0.01;
  const clicks = fast ? 14 : 22;
  const span = fast ? 0.28 : 0.9;
  const buf = noiseBuffer(c, 0.03);
  for (let i = 0; i < clicks; i++) {
    const s = t0 + (span * i) / clicks;
    const n = c.createBufferSource();
    n.buffer = buf;
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1800 + Math.random() * 1200; bp.Q.value = 3;
    const g = c.createGain();
    g.gain.setValueAtTime(0.5, s);
    g.gain.exponentialRampToValueAtTime(0.0001, s + 0.025);
    n.connect(bp).connect(g).connect(out);
    n.start(s);
  }
  if (fast) {
    const s = t0 + span;
    tone(c, out, 70, s, 0.25, 'square', 0.25);
  }
}

/** Fax machine handshake screech. */
export function fax() {
  const c = ctx; if (!c) return;
  const out = master(c, 0.18);
  const t = c.currentTime + 0.02;
  const seq: [number, number][] = [[1100, 0.35], [2100, 0.25], [1650, 0.2], [1850, 0.2], [980, 0.25], [2250, 0.3]];
  let s = t;
  for (const [f, d] of seq) {
    tone(c, out, f, s, d, 'square', 0.25);
    s += d * 0.9;
  }
  const n = c.createBufferSource();
  n.buffer = noiseBuffer(c, 0.6);
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2500; bp.Q.value = 0.8;
  const g = c.createGain(); g.gain.setValueAtTime(0.2, s); g.gain.exponentialRampToValueAtTime(0.0001, s + 0.6);
  n.connect(bp).connect(g).connect(out);
  n.start(s);
}

/** Game-show VIOLATION buzzer. */
export function buzzer() {
  const c = ctx; if (!c) return;
  const out = master(c, 0.25);
  const t = c.currentTime + 0.01;
  tone(c, out, 110, t, 0.55, 'sawtooth', 0.5);
  tone(c, out, 113, t, 0.55, 'square', 0.3);
}

/** Little arcade "hit" blip when the boss bar drops. */
export function hit() {
  const c = ctx; if (!c) return;
  const out = master(c, 0.15);
  const t = c.currentTime + 0.01;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = 'square';
  o.frequency.setValueAtTime(660, t);
  o.frequency.exponentialRampToValueAtTime(110, t + 0.15);
  g.gain.setValueAtTime(0.4, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
  o.connect(g).connect(out);
  o.start(t); o.stop(t + 0.2);
}

/** Train arrival fanfare (finale). */
export function fanfare() {
  const c = ctx; if (!c) return;
  const out = master(c, 0.35);
  const t = c.currentTime + 0.02;
  [523, 659, 784, 1047].forEach((f, i) => tone(c, out, f, t + i * 0.14, 0.6 + (i === 3 ? 0.8 : 0), 'triangle', 0.3));
}

/** Cash-register "ka-ching" for an accepted bribe. */
export function kaching() {
  const c = ctx; if (!c) return;
  const out = master(c, 0.3);
  const t = c.currentTime + 0.01;
  // drawer clunk
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, 0.08);
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 600;
  const g = c.createGain(); g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
  n.connect(lp).connect(g).connect(out); n.start(t);
  // bell
  tone(c, out, 1568, t + 0.07, 0.5, 'sine', 0.35);
  tone(c, out, 2093, t + 0.12, 0.7, 'sine', 0.3);
  tone(c, out, 3136, t + 0.12, 0.35, 'triangle', 0.08);
}

// ---------------------------------------------------------------- intro choreography (all soft)

/** Gentle two-tone station alarm: 3 soft pulses (deliberately quiet). */
export function alarmSoft() {
  const c = ctx; if (!c) return;
  const out = master(c, 0.11);
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400; lp.connect(out);
  const t = c.currentTime + 0.03;
  for (let i = 0; i < 3; i++) {
    const s = t + i * 0.56;
    tone(c, lp, 740, s, 0.26, 'triangle', 0.8);
    tone(c, lp, 740 * 2, s, 0.18, 'sine', 0.12);
    tone(c, lp, 587, s + 0.28, 0.26, 'triangle', 0.8);
    tone(c, lp, 587 * 2, s + 0.28, 0.18, 'sine', 0.12);
  }
}

/** Little power-on blips when his LED face boots. */
export function bootBlip() {
  const c = ctx; if (!c) return;
  const out = master(c, 0.07);
  const t = c.currentTime + 0.01;
  [0, 0.28, 0.43].forEach((d, i) => {
    const o = c.createOscillator(); const g = c.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(380 + i * 160, t + d);
    o.frequency.exponentialRampToValueAtTime(900 + i * 300, t + d + 0.12);
    g.gain.setValueAtTime(0.0001, t + d);
    g.gain.exponentialRampToValueAtTime(0.8, t + d + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.14);
    o.connect(g).connect(out); o.start(t + d); o.stop(t + d + 0.2);
  });
}

/** Soft airy whoosh (hat falling, HUD flying in). */
export function whoosh(dur = 0.55, vol = 0.16, from = 400, to = 2600) {
  const c = ctx; if (!c) return;
  const out = master(c, vol);
  const t = c.currentTime + 0.01;
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, dur + 0.1);
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.2;
  bp.frequency.setValueAtTime(from, t);
  bp.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.9, t + dur * 0.7);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  n.connect(bp).connect(g).connect(out);
  n.start(t); n.stop(t + dur + 0.05);
}

/** Soft felt-hat landing thump. */
export function hatThud() {
  const c = ctx; if (!c) return;
  const out = master(c, 0.32);
  const t = c.currentTime + 0.01;
  const o = c.createOscillator(); const g = c.createGain();
  o.frequency.setValueAtTime(120, t);
  o.frequency.exponentialRampToValueAtTime(48, t + 0.16);
  g.gain.setValueAtTime(0.8, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
  o.connect(g).connect(out); o.start(t); o.stop(t + 0.25);
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, 0.1);
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700;
  const ng = c.createGain(); ng.gain.setValueAtTime(0.35, t); ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
  n.connect(lp).connect(ng).connect(out); n.start(t);
  // tiny "boing" of the feather
  tone(c, out, 520, t + 0.05, 0.35, 'sine', 0.05);
}

/** Soft wooden "clack" for office pieces snapping into place (room assembling). */
export function clack(pitch = 1) {
  const c = ctx; if (!c) return;
  const out = master(c, 0.22);
  const t = c.currentTime + 0.01;
  const n = c.createBufferSource(); n.buffer = noiseBuffer(c, 0.06);
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1400 * pitch; bp.Q.value = 3;
  const g = c.createGain(); g.gain.setValueAtTime(0.6, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
  n.connect(bp).connect(g).connect(out); n.start(t);
  tone(c, out, 260 * pitch, t, 0.09, 'triangle', 0.12);
}

/** Big rubber stamp slam for the verdict card (slightly heavier than stampThud). */
export function verdictSlam() {
  stampThud();
}

/** v4: soft "hit" when a genuine laugh knocks a chunk off his grumpiness (Formular 4). Gentle, not arcade-loud. */
export function laughHit(pitch = 1) {
  const c = ctx; if (!c) return;
  const out = master(c, 0.22);
  const t = c.currentTime + 0.01;
  // muffled body thump
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(220 * pitch, t);
  o.frequency.exponentialRampToValueAtTime(70, t + 0.18);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.5, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
  o.connect(g).connect(out);
  o.start(t); o.stop(t + 0.26);
  // little sparkle on top (two quick bell partials)
  tone(c, out, 1318 * pitch, t + 0.02, 0.35, 'triangle', 0.07);
  tone(c, out, 1975 * pitch, t + 0.07, 0.3, 'sine', 0.05);
}

/** v4: "system online" sweep for the first challenge panel (soft). */
export function systemOn() {
  const c = ctx; if (!c) return;
  const out = master(c, 0.18);
  const t = c.currentTime + 0.01;
  [440, 660, 880, 1320].forEach((f, i) => tone(c, out, f, t + i * 0.07, 0.22, 'square', 0.06));
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = 'sawtooth';
  o.frequency.setValueAtTime(180, t);
  o.frequency.exponentialRampToValueAtTime(1400, t + 0.45);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.06, t + 0.05);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
  o.connect(g).connect(out);
  o.start(t); o.stop(t + 0.55);
}

/** v5: soft bubble "blip" when someone joins the lobby (pitch varies a little per player). */
export function joinBlip(pitch = 1) {
  const c = ctx; if (!c) return;
  const out = master(c, 0.16);
  const t = c.currentTime + 0.01;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(420 * pitch, t);
  o.frequency.exponentialRampToValueAtTime(980 * pitch, t + 0.09);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.35, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
  o.connect(g).connect(out);
  o.start(t); o.stop(t + 0.24);
  tone(c, out, 1560 * pitch, t + 0.06, 0.18, 'triangle', 0.05);
}
