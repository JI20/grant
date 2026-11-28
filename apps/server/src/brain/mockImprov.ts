// Free, offline "LLM": composes short in-character lines from templates using event + state.
import type { Emotion } from '@grant/shared';
import type { BrainEvent, BrainSnapshot } from '../contracts';
import type { ImprovResult } from './llm';

type Tpl = (s: BrainSnapshot, e: BrainEvent) => string;

const n = (x: unknown, d = 0) => (typeof x === 'number' && Number.isFinite(x) ? x : d);

const TEMPLATES: Record<BrainEvent['type'], Tpl[]> = {
  player_joined: [
    (s) => `${s.room.players} applicants. I only have one stamp.`,
    (s) => `Number ${s.room.players}. Please wait. Forever, ideally.`,
    (s) => `${s.room.players} of you now. My Feierabend is in danger.`,
    () => `Another one. Formular in triplicate, please.`,
    (s) => s.room.players >= 20 ? `${s.room.players} people. This is a queue, not a Volksfest.` : `Welcome. Lower your expectations.`,
  ],
  fake_smile: [
    (s) => `${Math.max(1, s.room.fake)} fake smiles. Paragraph nine: forgery of joy.`,
    () => `That smile is stamped. Stamped FAKE.`,
    () => `Your mouth smiles. Your eyes are still on the Stammstrecke.`,
    () => `Mei. Even my fax machine smiles more honestly.`,
    (s) => `Fake count: ${Math.max(1, s.room.fake)}. I am filing a complaint. With myself.`,
  ],
  big_sigh: [
    () => `Mei. That sigh had real paperwork in it.`,
    () => `Now that is suffering. Almost Bavarian.`,
    (s) => `Suffering at ${Math.round(s.room.suffering * 100)} percent. Disturbingly convincing.`,
    () => `That one I will file under: authentic.`,
  ],
  room_silent: [
    () => `Silence. Either you are content, or you fell asleep. Both are suspicious.`,
    () => `I cannot stamp silence. Suffer louder.`,
    (s) => s.phase === 'FORM3_SMILE' ? `Not one genuine smile. Wonderful. Feierabend approaches.` : `Hello? This is the Amt. Make an effort.`,
    () => `Quiet as a Sunday in Munich. Unacceptable on a weekday.`,
  ],
  laugh_violation: [
    (s) => `Violation number ${Math.max(1, s.room.violations)}. Paragraph twelve is not a suggestion.`,
    () => `I saw that. The fax machine saw that.`,
    () => `Laughter detected. This will go on your permanent Akte.`,
    (s) => `${Math.max(1, s.room.laughing)} of you laughing. In my office. Shameful.`,
  ],
  form_progress: [
    (s, e) => `${n(e.detail?.percent, 50)} percent. Do not get used to it.`,
    (s) => `Grumpiness at ${Math.round(s.grumpiness)}. Still well above regulation.`,
    () => `Progress. How unpleasant. I mean: noted.`,
    (s) => s.grumpiness < 30 ? `I am not softening. This is just… the Föhn.` : `This changes nothing. Probably.`,
  ],
};

const EMO: Record<BrainEvent['type'], Emotion[]> = {
  player_joined: ['annoyed', 'smug'],
  fake_smile: ['suspicious', 'smug'],
  big_sigh: ['cracking', 'smug'],
  room_silent: ['annoyed', 'suspicious'],
  laugh_violation: ['suspicious', 'annoyed'],
  form_progress: ['annoyed', 'cracking'],
};

export function mockImprov(event: BrainEvent, snap: BrainSnapshot, recent: string[]): ImprovResult {
  const tpls = TEMPLATES[event.type] ?? TEMPLATES.form_progress;
  const candidates = tpls.map((t) => t(snap, event)).filter((l) => !recent.includes(l));
  const pool = candidates.length ? candidates : tpls.map((t) => t(snap, event));
  const line = pool[Math.floor(Math.random() * pool.length)];
  let emotion = EMO[event.type][Math.floor(Math.random() * 2)];
  if (snap.grumpiness < 25 && emotion !== 'suspicious') emotion = 'cracking';
  const action = event.type === 'fake_smile' && Math.random() < 0.5 ? 'shutter_slam'
    : event.type === 'laugh_violation' && Math.random() < 0.3 ? 'fax' : 'none';
  return { line, emotion, action };
}
