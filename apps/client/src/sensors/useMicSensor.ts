// React hook: mic level, background floor, suffering points, laugh bursts. Audio never leaves the phone.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Thresholds } from '@grant/shared';
import { LevelMeter, MicProcessor } from './audio';
import { EMPTY_MIC_READING, type MicReading, type MicSensor } from './types';

const SAMPLE_MS = 50;  // 20 Hz analysis
const UI_MS = 100;     // 10 Hz React updates

export function useMicSensor(opts: {
  stream: MediaStream | null;
  audioCtx: AudioContext | null;
  thresholds: Thresholds;
  paused: boolean;        // true while G.R.A.N.T. is speaking: no scoring, no floor learning
  scoring: boolean;       // true during an ACTIVE round: accumulate suffering + detect laughs
  detectLaughs: boolean;  // form2 step B
}): MicSensor {
  const { stream, audioCtx } = opts;
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState<MicReading>(EMPTY_MIC_READING);
  const ref = useRef<MicReading>(EMPTY_MIC_READING);
  const procRef = useRef(new MicProcessor());

  const flagsRef = useRef({ paused: opts.paused, scoring: opts.scoring, detectLaughs: opts.detectLaughs });
  flagsRef.current = { paused: opts.paused, scoring: opts.scoring, detectLaughs: opts.detectLaughs };
  const thRef = useRef(opts.thresholds);
  thRef.current = opts.thresholds;

  useEffect(() => {
    if (!stream || !audioCtx || stream.getAudioTracks().length === 0) {
      setReady(false);
      return;
    }
    let src: MediaStreamAudioSourceNode;
    let an: AnalyserNode;
    let sink: GainNode;
    try {
      src = audioCtx.createMediaStreamSource(stream);
      an = audioCtx.createAnalyser();
      an.fftSize = 1024;
      an.smoothingTimeConstant = 0;
      sink = audioCtx.createGain();
      sink.gain.value = 0; // keep the graph pulled (Safari) without playing anything
      src.connect(an);
      an.connect(sink);
      sink.connect(audioCtx.destination);
    } catch (e) {
      setError(`mic init failed: ${String((e as Error)?.message ?? e)}`);
      return;
    }
    const meter = new LevelMeter(an);
    let lastUi = 0;
    setReady(true);
    setError(null);

    const iv = setInterval(() => {
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => undefined);
      const now = performance.now();
      const level = meter.level();
      const r = procRef.current.update(level, now, thRef.current, flagsRef.current);
      const out: MicReading = { ...r, t: Date.now() };
      ref.current = out;
      if (now - lastUi >= UI_MS) { lastUi = now; setReading(out); }
    }, SAMPLE_MS);

    return () => {
      clearInterval(iv);
      try { src.disconnect(); an.disconnect(); sink.disconnect(); } catch { /* ignore */ }
    };
  }, [stream, audioCtx]);

  const resetRound = useCallback(() => {
    procRef.current.resetRound();
    ref.current = { ...ref.current, sufferingPoints: 0 };
    setReading(ref.current);
  }, []);

  return { ready, error, reading, ref, resetRound };
}
