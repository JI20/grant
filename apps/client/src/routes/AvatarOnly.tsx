// /avatar — just G.R.A.N.T. (robot + Tirolerhut, no office), transparent background.
// Used by the pitch deck (iframe). Query: ?emotion=annoyed&cycle=1&talk=0
import { useEffect, useState } from 'react';
import type { Emotion } from '@grant/shared';
import Grant from '../avatar/Grant';

const CYCLE: Emotion[] = ['annoyed', 'smug', 'suspicious', 'annoyed', 'cracking'];

export default function AvatarOnly() {
  const q = new URLSearchParams(window.location.search);
  const base = (q.get('emotion') as Emotion) || 'annoyed';
  const cycle = q.get('cycle') === '1';
  const talk = q.get('talk') === '1';
  const [emotion, setEmotion] = useState<Emotion>(base);
  const [mouth, setMouth] = useState(0);
  const [size, setSize] = useState(() => Math.min(window.innerWidth, window.innerHeight / 1.15));

  useEffect(() => {
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    document.body.style.margin = '0';
    const onResize = () => setSize(Math.min(window.innerWidth, window.innerHeight / 1.15));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!cycle) return;
    let i = 0;
    const iv = setInterval(() => { i = (i + 1) % CYCLE.length; setEmotion(CYCLE[i]); }, 2600);
    return () => clearInterval(iv);
  }, [cycle]);

  useEffect(() => {
    if (!talk) return;
    let raf = 0;
    const t0 = performance.now();
    const loop = () => {
      const t = (performance.now() - t0) / 1000;
      setMouth(Math.max(0, Math.sin(t * 11) * 0.5 + Math.sin(t * 4.3) * 0.3));
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [talk]);

  return (
    <div style={{ width: '100vw', height: '100vh', display: 'grid', placeItems: 'center', overflow: 'hidden', background: 'transparent' }}>
      <Grant emotion={emotion} mouthOpen={mouth} room="hidden" sign={false} hat="on" power="on" shutter="up" size={size} />
    </div>
  );
}
