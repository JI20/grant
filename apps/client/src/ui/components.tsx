import { useEffect, useRef, useState } from 'react';
import type { Action, Emotion, Phase, SayMsg, StateMsg } from '@grant/shared';
import type { Shutter } from '../avatar/Grant';

export function MiniBar({ value, label = 'GRANT' }: { value: number; label?: string }) {
  return (
    <div className="mini-bar">
      <div className="mini-bar-label"><span>{label}</span><span>{Math.round(value)}%</span></div>
      <div className="mini-bar-track"><div className="mini-bar-fill" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} /></div>
    </div>
  );
}

/** Tracks the avatar's emotion / shutter / self-stamp from say lines + phase (shared by screen + phone). */
export function useAvatarState(state: StateMsg | null, say: SayMsg | null, onAction?: (a: Action) => void) {
  const [emotion, setEmotion] = useState<Emotion>('neutral');
  const [slamUntil, setSlamUntil] = useState(0);
  const [halfUntil, setHalfUntil] = useState(0);
  const [selfStamp, setSelfStamp] = useState(false);
  const [, force] = useState(0);
  const actRef = useRef(onAction);
  actRef.current = onAction;
  const phase: Phase = state?.phase ?? 'LOBBY';

  useEffect(() => {
    if (!say) return;
    setEmotion(say.emotion);
    for (const a of say.actions) {
      actRef.current?.(a);
      if (a === 'shutter_slam') {
        const now = Date.now();
        setSlamUntil(now + 2000);
        setHalfUntil(now + 3800);
        setTimeout(() => force((x) => x + 1), 2010);
        setTimeout(() => force((x) => x + 1), 3810);
      }
      if (a === 'self_stamp') setSelfStamp(true);
    }
  }, [say?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (phase === 'LOBBY') { setSelfStamp(false); setEmotion('neutral'); }
    if (phase === 'ARRIVAL') { setSelfStamp(true); setEmotion('smiling'); }
  }, [phase]);

  const now = Date.now();
  let shutter: Shutter = phase === 'LOBBY' ? 'down' : 'up';
  let slam = false;
  if (now < slamUntil) { shutter = 'down'; slam = true; }
  else if (now < halfUntil) shutter = 'half';
  // never smile before the finale
  const shown: Emotion = emotion === 'smiling' && !(phase === 'FINALE' || phase === 'ARRIVAL') ? 'cracking' : emotion;
  return { emotion: shown, shutter, slam, selfStamp: selfStamp && (phase === 'FINALE' || phase === 'ARRIVAL') };
}

export const PHASE_TITLE: Record<Phase, { kicker: string; title: string }> = {
  LOBBY: { kicker: 'Schalter geschlossen', title: 'Bitte warten' },
  INTRO: { kicker: 'Durchsage', title: 'Verspätung' },
  FORM1_SUFFERING: { kicker: 'Formular 1', title: 'Leidensnachweis' },
  FORM_BRIBE: { kicker: 'Formular 2', title: 'Bestechung' },
  FORM2_NO_LAUGH: { kicker: 'Formular 3 · §12', title: 'Lachverbot' },
  FORM3_SMILE: { kicker: 'Formular 4', title: 'Lächelpflicht' },
  FINALE: { kicker: 'Systemmeldung', title: 'Fehlfunktion' },
  ARRIVAL: { kicker: 'Einfahrt', title: 'Ihr Zug' },
};

export function useNow(ms = 250) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const iv = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(iv);
  }, [ms]);
  return now;
}
