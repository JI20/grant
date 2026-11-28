// Screen-only: plays G.R.A.N.T.'s lines, drives his mouth, reports say.done.
// Order of preference: server audio clip (AnalyserNode → mouth) → browser speechSynthesis (German voice)
// → silent timer. All free, no API keys.
import { useEffect, useRef, useState } from 'react';
import type { ClientMsg, SayMsg } from '@grant/shared';
import { getCtx } from './sfx';

let cachedVoice: SpeechSynthesisVoice | null | undefined;
// G.R.A.N.T. speaks German now: prefer good German voices, then any German, then English.
const PREFERRED = ['Markus', 'Anna', 'Google Deutsch', 'Microsoft Conrad', 'Microsoft Katja', 'Yannick', 'Helena', 'Viktor'];

export function pickVoice(): SpeechSynthesisVoice | null {
  if (cachedVoice !== undefined && cachedVoice !== null) return cachedVoice;
  const synth = window.speechSynthesis;
  if (!synth) return null;
  const voices = synth.getVoices();
  if (!voices.length) return null;
  const de = voices.filter((v) => v.lang.toLowerCase().startsWith('de'));
  for (const name of PREFERRED) {
    const v = de.find((x) => x.name.includes(name) && /enhanced|premium/i.test(x.name)) ?? de.find((x) => x.name.includes(name));
    if (v) return (cachedVoice = v);
  }
  cachedVoice = de[0] ?? voices.find((v) => v.lang.startsWith('en')) ?? null;
  return cachedVoice;
}

export function primeSpeech() {
  const synth = window.speechSynthesis;
  if (!synth) return;
  synth.getVoices();
  synth.addEventListener?.('voiceschanged', () => { cachedVoice = undefined; pickVoice(); });
  // a silent utterance inside the gesture unlocks speech on Safari
  const u = new SpeechSynthesisUtterance(' ');
  u.volume = 0;
  synth.speak(u);
}

/** startDelayMs: hold this line back (e.g. for an entrance animation); say.done is still sent when it ends. */
export function useGrantVoice(say: SayMsg | null, send: (m: ClientMsg) => void, enabled: boolean, startDelayMs = 0) {
  const [mouth, setMouth] = useState(0);
  const [talking, setTalking] = useState(false);
  const sendRef = useRef(send);
  sendRef.current = send;

  useEffect(() => {
    if (!say || !enabled) return;
    let done = false;
    let raf = 0;
    let sim: ReturnType<typeof setInterval> | undefined;
    const cleanups: (() => void)[] = [];
    setTalking(true);

    const finish = () => {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf);
      if (sim) clearInterval(sim);
      setMouth(0);
      setTalking(false);
      sendRef.current({ type: 'say.done', id: say.id });
    };
    const delay = Math.max(0, Math.min(3000, startDelayMs));
    const hardStop = setTimeout(finish, say.durationMs + 8000 + delay);

    const simulateMouth = () => {
      let ph = 0;
      sim = setInterval(() => {
        ph += 0.9 + Math.random() * 0.8;
        setMouth(Math.max(0, Math.abs(Math.sin(ph)) * (0.45 + Math.random() * 0.55)));
      }, 90);
    };

    const silentTimer = () => {
      simulateMouth();
      const t = setTimeout(finish, say.durationMs);
      cleanups.push(() => clearTimeout(t));
    };

    const speak = () => {
      const synth = window.speechSynthesis;
      if (!synth) return silentTimer();
      try {
        synth.cancel();
        const u = new SpeechSynthesisUtterance(say.text.replace(/G\.R\.A\.N\.T\./g, 'Grant'));
        const v = pickVoice();
        if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'de-DE';
        u.pitch = 0.85;
        u.rate = 0.95;
        let started = false;
        u.onstart = () => { started = true; };
        u.onend = () => finish();
        u.onerror = () => finish();
        synth.speak(u);
        simulateMouth();
        // Chrome sometimes never fires onstart/onend — fall back to the estimate.
        const watchdog = setTimeout(() => { if (!started) { synth.cancel(); finish(); } }, 2500);
        const est = setTimeout(() => finish(), say.durationMs * 1.8 + 2500);
        cleanups.push(() => { clearTimeout(watchdog); clearTimeout(est); synth.cancel(); });
      } catch {
        silentTimer();
      }
    };

    const begin = () => {
    const ctx = getCtx();
    if (say.audio) {
      const el = new Audio();
      el.crossOrigin = 'anonymous';
      el.preload = 'auto';
      el.src = say.audio;
      let analyser: AnalyserNode | null = null;
      let srcNode: MediaElementAudioSourceNode | null = null;
      try {
        if (ctx) {
          srcNode = ctx.createMediaElementSource(el);
          analyser = ctx.createAnalyser();
          analyser.fftSize = 1024;
          srcNode.connect(analyser);
          analyser.connect(ctx.destination);
        }
      } catch { analyser = null; }
      const buf = analyser ? new Float32Array(analyser.fftSize) : null;
      let smooth = 0;
      const loop = () => {
        if (analyser && buf) {
          analyser.getFloatTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
          const rms = Math.sqrt(sum / buf.length);
          const target = Math.min(1, rms * 7);
          smooth = smooth * 0.5 + target * 0.5;
          setMouth(smooth < 0.04 ? 0 : smooth);
        }
        raf = requestAnimationFrame(loop);
      };
      let fellBack = false;
      const fallback = () => { if (fellBack || done) return; fellBack = true; el.pause(); speak(); };
      el.onended = () => finish();
      el.onerror = () => fallback();
      el.play().then(() => { if (analyser) loop(); else simulateMouth(); }).catch(() => fallback());
      cleanups.push(() => {
        el.onended = null; el.onerror = null;
        el.pause();
        try { srcNode?.disconnect(); analyser?.disconnect(); } catch { /* */ }
      });
    } else {
      speak();
    }
    };
    if (delay > 0) {
      const t = setTimeout(begin, delay);
      cleanups.push(() => clearTimeout(t));
    } else begin();

    return () => {
      clearTimeout(hardStop);
      cancelAnimationFrame(raf);
      if (sim) clearInterval(sim);
      cleanups.forEach((f) => f());
      setMouth(0);
      setTalking(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [say?.id, enabled]);

  return { mouth, talking };
}
