// G.R.A.N.T. — original design: a simplified robot civil servant in a Tirolerhut, behind a counter window.
import { useEffect, useId, useState } from 'react';
import type { Emotion } from '@grant/shared';
import './grant.css';

export type Shutter = 'up' | 'half' | 'down';
export type Power = 'off' | 'boot' | 'on';
export type HatState = 'off' | 'dropping' | 'on';
/** The office around him: hidden (robot alone), assembling (pieces fly in), shown. */
export type RoomState = 'hidden' | 'assembling' | 'shown';

export interface GrantProps {
  emotion?: Emotion;
  mouthOpen?: number;     // 0..1
  shutter?: Shutter;
  selfStamp?: boolean;
  size?: number;          // width in px (height = width * 1.15)
  slam?: boolean;         // fast shutter transition
  power?: Power;          // LED face: off (dark), boot (flicker on), on
  hat?: HatState;         // Tirolerhut: off, dropping (falls from above the frame), on
  room?: RoomState;       // office (window, wall, props, counter, sign, nameplate); default shown
  sign?: boolean;         // 'AMT FÜR GUTE LAUNE' sign above the window (default true). Without it the viewBox is
                          // cropped to the window, so he renders bigger at the same width.
  className?: string;
}

const LED: Record<Emotion, string> = {
  neutral: '#5ff3ff',    // cool cyan
  annoyed: '#ffb020',    // amber
  smug: '#ffc94a',       // warm amber: condescending, not happy
  suspicious: '#c49bff', // violet
  cracking: '#5ff3ff',   // cyan, with a suppressed twitch
  smiling: '#46ff8a',    // GREEN: only in the finale
};

// eye heights (L, R), eye y-offsets, brow tilt (deg, + = inner end down) and brow lift
const EYES: Record<Emotion, { lh: number; rh: number; ly: number; ry: number; bl: number; br: number; liftL: number; liftR: number }> = {
  neutral:    { lh: 22, rh: 22, ly: 0, ry: 0, bl: 0,   br: 0,   liftL: 0,  liftR: 0 },
  annoyed:    { lh: 11, rh: 11, ly: 4, ry: 4, bl: 16,  br: 16,  liftL: 4,  liftR: 4 },
  smug:       { lh: 10, rh: 13, ly: 5, ry: 3, bl: 0,   br: -14, liftL: 2,  liftR: -8 },
  suspicious: { lh: 6,  rh: 20, ly: 3, ry: 0, bl: 12,  br: -8,  liftL: 4,  liftR: -6 },
  cracking:   { lh: 20, rh: 18, ly: 0, ry: 1, bl: -6,  br: -6,  liftL: -3, liftR: -3 },
  smiling:    { lh: 0,  rh: 0,  ly: 0, ry: 0, bl: -10, br: -10, liftL: -8, liftR: -8 },
};

// mouth corners (L, R) and middle offset (+ = lower middle = smile)
const MOUTH: Record<Emotion, [number, number, number]> = {
  neutral: [0, 0, 0],
  annoyed: [6, 6, -7],
  smug: [6, -3, -3],       // one-sided smirk: right corner lifted, left low, slight frown arc
  suspicious: [3, 0, -2],
  cracking: [3, 3, -3],    // held-in frown; the right corner twitches up now and then
  smiling: [-11, -11, 16],
};

function mouthPath(e: Emotion, open: number, twitch: boolean) {
  const [cL, cR0, mid] = MOUTH[e];
  const cR = cR0 + (twitch ? -9 : 0);
  const x1 = 164, x2 = 236, y = 258;
  const o = Math.max(0, Math.min(1, open)) * 26;
  const avg = (cL + cR) / 2;
  // Talking: before the finale the mouth opens like an "o" (not a downward D-shape, which reads as a grin).
  const happy = e === 'smiling';
  const top = y + 2 * mid - avg - o * (happy ? 0.35 : 0.95);
  const bot = y + 2 * mid - avg + o * (happy ? 1.7 : 0.95);
  return `M${x1} ${y + cL} Q200 ${top} ${x2} ${y + cR} Q200 ${bot} ${x1} ${y + cL} Z`;
}

/** viewBox top when the sign is hidden (window frame starts at y=56). */
export const NO_SIGN_TOP = 50;
/** Rendered height / width ratio of <Grant/>. */
export const grantAspect = (sign = true) => (sign ? 1.15 : (460 - NO_SIGN_TOP) / 400);

const SHUTTER_Y: Record<Shutter, number> = { up: -310, half: -190, down: 0 };

export default function Grant({ emotion = 'neutral', mouthOpen = 0, shutter = 'up', selfStamp = false, size = 400, slam = false, power = 'on', hat = 'on', room = 'shown', sign = true, className }: GrantProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const id = (s: string) => `${uid}-${s}`;
  const [twitch, setTwitch] = useState(false);

  useEffect(() => {
    if (emotion !== 'cracking') { setTwitch(false); return; }
    let t2: ReturnType<typeof setTimeout> | undefined;
    const iv = setInterval(() => {
      setTwitch(true);
      t2 = setTimeout(() => setTwitch(false), 180);
    }, 1100);
    return () => { clearInterval(iv); if (t2) clearTimeout(t2); };
  }, [emotion]);

  const led = LED[emotion];
  const ey = EYES[emotion];
  const eyeY = 212;
  const eyeW = 30;
  const smiling = emotion === 'smiling';

  const eye = (cx: number, h: number, dy: number) =>
    h <= 0 ? null : (
      <rect x={cx - eyeW / 2} y={eyeY - h / 2 + dy} width={eyeW} height={h} rx={Math.min(7, h / 2)} className="g-led" />
    );

  const brow = (cx: number, tilt: number, lift: number, side: 'l' | 'r') => {
    const sign = side === 'l' ? 1 : -1;
    return (
      <line
        x1={cx - 17} y1={190 + lift} x2={cx + 17} y2={190 + lift}
        className="g-led-stroke"
        strokeWidth={5}
        transform={`rotate(${tilt * sign} ${cx} ${190 + lift})`}
      />
    );
  };

  const slats = [];
  for (let i = 0; i < 19; i++) {
    slats.push(<rect key={i} x={44} y={72 + i * 16} width={312} height={15} fill={`url(#${id('slat')})`} />);
    slats.push(<rect key={`l${i}`} x={44} y={72 + i * 16 + 13} width={312} height={2} fill="rgba(0,0,0,.25)" />);
  }

  const hatSvg = (
    <g className="g-hat" transform="rotate(-7 200 150)">
      <ellipse cx="200" cy="156" rx="122" ry="17" fill="#1f3b24" />
      <ellipse cx="200" cy="151" rx="120" ry="15" fill={`url(#${id('felt')})`} />
      <path d="M138 152 C140 120 150 96 160 90 Q200 76 240 90 C250 96 260 120 262 152 Z" fill={`url(#${id('felt')})`} stroke="#1f3b24" strokeWidth="2" />
      <path d="M200 84 Q197 100 200 118" stroke="#1f3b24" strokeWidth="3" fill="none" opacity="0.6" />
      <path d="M141 130 Q200 140 259 130 L261 150 Q200 160 139 150 Z" fill={`url(#${id('rauten')})`} stroke="#0b2a5b" strokeWidth="1.5" />
      {/* Gamsbart tuft */}
      <g className="g-tuft">
        {Array.from({ length: 13 }).map((_, i) => {
          const a = -70 + i * 9;
          const r = 58 + (i % 3) * 8;
          const rad = (a * Math.PI) / 180;
          const x2 = 252 + Math.cos(rad) * r * 0.55;
          const y2 = 128 + Math.sin(rad) * r;
          return <path key={i} d={`M252 132 Q${252 + (x2 - 252) * 0.3} ${118} ${x2} ${y2}`} stroke={`url(#${id('tuft')})`} strokeWidth="4.5" strokeLinecap="round" fill="none" />;
        })}
      </g>
      <ellipse cx="252" cy="134" rx="9" ry="7" fill="#d7dbe2" stroke="#7d8696" strokeWidth="2" />
    </g>
  );

  return (
    <svg
      className={`grant ${className ?? ''} emo-${emotion} power-${power} hat-${hat} room-${room}`}
      viewBox={sign ? '0 0 400 460' : `0 ${NO_SIGN_TOP} 400 ${460 - NO_SIGN_TOP}`}
      width={size}
      height={sign ? size * 1.15 : (size * (460 - NO_SIGN_TOP)) / 400}
      style={{ ['--led' as string]: led }}
      role="img"
      aria-label={`G.R.A.N.T. looking ${emotion}`}
    >
      <defs>
        <linearGradient id={id('metal')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#eef2f7" />
          <stop offset="0.55" stopColor="#b9c3d1" />
          <stop offset="1" stopColor="#7d899b" />
        </linearGradient>
        <linearGradient id={id('wall')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1d3a66" />
          <stop offset="1" stopColor="#0c1c36" />
        </linearGradient>
        <linearGradient id={id('wood')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#a8703f" />
          <stop offset="1" stopColor="#6a4122" />
        </linearGradient>
        <linearGradient id={id('brass')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f6dc8a" />
          <stop offset="0.5" stopColor="#d4a640" />
          <stop offset="1" stopColor="#a87a22" />
        </linearGradient>
        <linearGradient id={id('felt')} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#4b7d4f" />
          <stop offset="1" stopColor="#25472b" />
        </linearGradient>
        <linearGradient id={id('slat')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#d5dae2" />
          <stop offset="1" stopColor="#959eac" />
        </linearGradient>
        <linearGradient id={id('tuft')} x1="0" y1="1" x2="0.4" y2="0">
          <stop offset="0" stopColor="#3b2a1d" />
          <stop offset="0.6" stopColor="#7a6550" />
          <stop offset="1" stopColor="#f1ece2" />
        </linearGradient>
        <pattern id={id('rauten')} width="12" height="8" patternUnits="userSpaceOnUse">
          <rect width="12" height="8" fill="#fff" />
          <path d="M6 0 L12 4 L6 8 L0 4Z" fill="#1f6fd1" />
        </pattern>
        <pattern id={id('scan')} width="4" height="4" patternUnits="userSpaceOnUse">
          <rect width="4" height="2" fill="rgba(255,255,255,0.05)" />
        </pattern>
        <filter id={id('glow')} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="3" result="b" />
          <feMerge><feMergeNode in="b" /><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
        <filter id={id('grunge')}>
          <feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="2" result="n" />
          <feColorMatrix in="n" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -2.4 1.7" result="m" />
          <feComposite in="SourceGraphic" in2="m" operator="in" />
        </filter>
        <clipPath id={id('win')}><rect x="44" y="72" width="312" height="292" rx="6" /></clipPath>
        <clipPath id={id('face')}><rect x="128" y="168" width="144" height="116" rx="22" /></clipPath>
      </defs>

      {/* sign above the window */}
      {sign && <g className="g-room g-r-sign g-sign">
        <rect x="96" y="8" width="208" height="40" rx="6" fill="#0b2a5b" stroke="#cfe0ff" strokeWidth="2" />
        <rect x="100" y="12" width="200" height="6" fill={`url(#${id('rauten')})`} opacity="0.9" />
        <text x="200" y="38" textAnchor="middle" className="g-sign-text">AMT FÜR GUTE LAUNE</text>
      </g>}

      {/* window frame */}
      <g className="g-room g-r-frame">
        <rect x="28" y="56" width="344" height="324" rx="14" fill="#d9d2c1" stroke="#8f8774" strokeWidth="3" />
        <rect x="40" y="68" width="320" height="300" rx="8" fill="#6f685a" />
      </g>

      <g clipPath={`url(#${id('win')})`}>
        {/* back wall */}
        <g className="g-room g-r-wall">
          <rect x="44" y="72" width="312" height="292" fill={`url(#${id('wall')})`} />
          <rect x="44" y="72" width="312" height="292" fill={`url(#${id('rauten')})`} opacity="0.04" />
        </g>
        {/* office props: filing cabinet + wall clock + framed regulation */}
        <g className="g-room g-r-cabinet">
          <rect x="58" y="210" width="44" height="150" rx="3" fill="#2b4772" />
          {[0, 1, 2].map((i) => <rect key={i} x="64" y={220 + i * 46} width="32" height="38" rx="2" fill="#35568a" />)}
          {[0, 1, 2].map((i) => <rect key={`h${i}`} x="74" y={236 + i * 46} width="12" height="4" rx="2" fill="#9fb6d8" />)}
        </g>
        <g className="g-room g-r-clock">
          <circle cx="318" cy="112" r="20" fill="#f3efe4" stroke="#2a3a55" strokeWidth="4" />
          <line x1="318" y1="112" x2="318" y2="98" stroke="#2a3a55" strokeWidth="3" strokeLinecap="round" />
          <line x1="318" y1="112" x2="329" y2="117" stroke="#2a3a55" strokeWidth="3" strokeLinecap="round" className="g-clockhand" />
        </g>
        <g className="g-room g-r-papers">
          <rect x="296" y="150" width="44" height="56" rx="2" fill="#e8dfc8" stroke="#6b5a3a" strokeWidth="3" />
          {[0, 1, 2, 3, 4].map((i) => <rect key={`t${i}`} x="303" y={160 + i * 8} width={i % 2 ? 24 : 30} height="3" fill="#9b8a66" />)}
        </g>
      </g>

      {/* the robot: alone (unclipped) until his office is complete */}
      <g clipPath={room === 'shown' ? `url(#${id('win')})` : undefined}>
        <g className="g-bot">
          {/* shoulders / suit */}
          <rect x="92" y="316" width="216" height="90" rx="44" fill="#33415a" />
          <path d="M176 318 L200 352 L224 318 Z" fill="#f4f4f0" />
          <path d="M193 330 L207 330 L211 372 L200 384 L189 372 Z" fill={`url(#${id('rauten')})`} stroke="#0b2a5b" strokeWidth="1.5" />
          <rect x="192" y="324" width="16" height="9" rx="2" fill="#1f6fd1" />
          {/* neck */}
          <rect x="182" y="292" width="36" height="32" rx="4" fill="#8592a6" />
          <rect x="182" y="300" width="36" height="3" fill="#5f6b7e" />
          <rect x="182" y="310" width="36" height="3" fill="#5f6b7e" />
          {/* ear bolts */}
          <circle cx="108" cy="228" r="13" fill="#7d899b" stroke="#4a5568" strokeWidth="3" />
          <circle cx="292" cy="228" r="13" fill="#7d899b" stroke="#4a5568" strokeWidth="3" />
          <circle cx="108" cy="228" r="4" className="g-led g-ear-led" />
          <circle cx="292" cy="228" r="4" className="g-led g-ear-led" />
          {/* head */}
          <rect x="112" y="150" width="176" height="152" rx="34" fill={`url(#${id('metal')})`} stroke="#4a5568" strokeWidth="3" />
          <rect x="120" y="156" width="160" height="10" rx="5" fill="#fff" opacity="0.35" />
          {/* face screen */}
          <rect x="128" y="168" width="144" height="116" rx="22" fill="#06111d" stroke="#1d2c3f" strokeWidth="3" />
          <g clipPath={`url(#${id('face')})`}>
            <g filter={`url(#${id('glow')})`} className="g-face-leds">
              <g className="g-eyes">
                {smiling ? (
                  <>
                    <path d="M154 218 Q168 198 182 218" className="g-led-stroke" strokeWidth={7} fill="none" />
                    <path d="M218 218 Q232 198 246 218" className="g-led-stroke" strokeWidth={7} fill="none" />
                  </>
                ) : (
                  <>
                    {eye(168, ey.lh, ey.ly)}
                    {eye(232, ey.rh, ey.ry)}
                  </>
                )}
              </g>
              {brow(168, ey.bl, ey.liftL, 'l')}
              {brow(232, ey.br, ey.liftR, 'r')}
              <path d={mouthPath(emotion, mouthOpen, twitch)} className="g-mouth" />
            </g>
            {smiling && (
              <>
                <ellipse cx="148" cy="246" rx="11" ry="6" fill="#ff6fa3" opacity="0.55" />
                <ellipse cx="252" cy="246" rx="11" ry="6" fill="#ff6fa3" opacity="0.55" />
              </>
            )}
            <rect x="128" y="168" width="144" height="116" fill={`url(#${id('scan')})`} />
            <rect x="128" y="168" width="144" height="18" className="g-scanband" />
          </g>

          {/* Tirolerhut (hidden while it is off or falling in from above) */}
          <g className="g-hat-slot" style={{ opacity: hat === 'on' ? 1 : 0 }}>{hatSvg}</g>
        </g>
      </g>

      <g clipPath={`url(#${id('win')})`}>
        {/* self stamp */}
        {selfStamp && (
          <g className="g-selfstamp" transform="rotate(-14 200 226)">
            <g filter={`url(#${id('grunge')})`}>
              <rect x="110" y="190" width="180" height="76" rx="10" fill="rgba(31,161,82,0.14)" stroke="#1fa152" strokeWidth="8" />
              <text x="200" y="250" textAnchor="middle" className="g-stamp-text">ECHT</text>
            </g>
          </g>
        )}

        {/* roller shutter */}
        <g className={`g-shutter ${slam ? 'slam' : ''}`} style={{ transform: `translateY(${SHUTTER_Y[shutter]}px)` }}>
          <rect x="44" y="72" width="312" height="292" fill={`url(#${id('slat')})`} />
          {slats}
          <rect x="44" y="352" width="312" height="14" fill="#6c7584" />
          <rect x="185" y="356" width="30" height="6" rx="3" fill="#2a2f38" />
          {shutter === 'down' && (
            <g transform="rotate(-4 200 250)">
              <rect x="128" y="228" width="144" height="44" rx="4" fill="#fff6dc" stroke="#a33" strokeWidth="3" />
              <text x="200" y="250" textAnchor="middle" className="g-closed-text">GESCHLOSSEN</text>
              <text x="200" y="265" textAnchor="middle" className="g-closed-sub">Bitte Nummer ziehen</text>
            </g>
          )}
        </g>
        {/* top shutter housing */}
        <rect x="44" y="72" width="312" height="8" fill="#4f5866" className="g-room g-r-wall" />
      </g>

      {/* counter ledge + front */}
      <g className="g-room g-r-counter">
        <rect x="16" y="370" width="368" height="26" rx="5" fill={`url(#${id('wood')})`} />
        <rect x="16" y="370" width="368" height="5" rx="2" fill="#c08a55" opacity="0.8" />
        <rect x="28" y="396" width="344" height="62" fill="#e9e1cd" />
        <rect x="28" y="396" width="344" height="9" fill={`url(#${id('rauten')})`} />
      </g>
      {/* nameplate */}
      <g className="g-room g-r-plate">
        <rect x="128" y="412" width="144" height="38" rx="4" fill={`url(#${id('brass')})`} stroke="#7a5714" strokeWidth="2" />
        <text x="200" y="428" textAnchor="middle" className="g-plate-1">G.R.A.N.T.</text>
        <text x="200" y="443" textAnchor="middle" className="g-plate-2">Herr Oberamtsrat</text>
      </g>

      {/* falling hat: drawn on top of everything (outside the window clip) so it can drop in from above */}
      {hat === 'dropping' && <g className="g-hat-drop">{hatSvg}</g>}
    </svg>
  );
}
