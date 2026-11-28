import { isMock } from '../net/useSocket';

export interface ServerInfo { room: string; joinUrl: string; publicUrl: string }

export async function fetchInfo(): Promise<ServerInfo> {
  const fallback = { room: 'S8', joinUrl: `${location.origin}/play`, publicUrl: location.origin };
  if (isMock()) return { ...fallback, joinUrl: `${location.origin}/play?mock=1` };
  try {
    const r = await fetch('/api/info');
    if (r.ok) {
      const j = (await r.json()) as { room?: string; joinUrl?: string; publicUrl?: string | null };
      // Behind the Vite proxy the server only sees localhost:8080, so prefer the page origin
      // unless an explicit PUBLIC_URL is configured.
      return {
        room: j.room ?? fallback.room,
        joinUrl: j.publicUrl ? (j.joinUrl ?? `${j.publicUrl}/play`) : fallback.joinUrl,
        publicUrl: j.publicUrl ?? fallback.publicUrl,
      };
    }
  } catch { /* fall through */ }
  return fallback;
}

export const FALLBACK_BEATS = [
  'intro.announce', 'intro.hello', 'intro.colleagues', 'intro.authority', 'intro.obliged',
  'form1.instruct', 'form1.go', 'form1.round1_result', 'form1.go2', 'form1.success', 'form1.offer',
  'form2.instruct', 'form2.joke1', 'form2.joke2', 'form2.joke3', 'form2.stepB', 'form2.fail', 'form2.aside', 'form2.offer',
  'form3.instruct', 'form3.go', 'form3.offer', 'form3.success',
  'finale.detector', 'finale.malfunction', 'finale.confession', 'finale.friends', 'finale.delete',
  'arrival.train',
  'canned.fake_smile', 'canned.big_sigh', 'canned.room_silent', 'canned.laugh_violation', 'canned.player_joined', 'canned.form_progress',
];

export async function fetchBeats(): Promise<string[]> {
  if (isMock()) return FALLBACK_BEATS;
  try {
    const r = await fetch('/api/beats');
    if (r.ok) {
      const j = await r.json();
      if (Array.isArray(j) && j.length) return j as string[];
      if (j && Array.isArray(j.beats) && j.beats.length) return j.beats as string[];
    }
  } catch { /* fall through */ }
  return FALLBACK_BEATS;
}

/** Parse DelayInfo.arrivalEta (ISO, epoch ms, or "HH:MM"). */
export function parseEta(eta: string | undefined | null): number | null {
  if (!eta) return null;
  if (/^\d{10,}$/.test(eta)) return Number(eta);
  const p = Date.parse(eta);
  if (!Number.isNaN(p)) return p;
  const m = /^(\d{1,2}):(\d{2})/.exec(eta);
  if (m) {
    const d = new Date();
    d.setHours(Number(m[1]), Number(m[2]), 0, 0);
    return d.getTime();
  }
  return null;
}

export function mmss(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export const FORM_OF_PHASE = {
  FORM1_SUFFERING: 'form1',
  FORM2_NO_LAUGH: 'form2',
  FORM3_SMILE: 'form3',
} as const;
