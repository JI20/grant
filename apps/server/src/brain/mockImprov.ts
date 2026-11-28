// Free, offline "LLM": composes short in-character German lines (+ English subtitle) from templates
// using event + state.
import { BRIBE_LABELS, type Emotion } from '@grant/shared';
import type { BrainEvent, BrainSnapshot } from '../contracts';
import type { ImprovResult } from './llm';

type Tpl = (s: BrainSnapshot, e: BrainEvent) => [de: string, en: string];

const n = (x: unknown, d = 0) => (typeof x === 'number' && Number.isFinite(x) ? x : d);
const nick = (e: BrainEvent) => {
  const v = e.detail?.nickname;
  return typeof v === 'string' && v.trim() && v.length <= 16 && !/[<>{}]/.test(v) ? v.trim() : '';
};
const label = (e: BrainEvent) => BRIBE_LABELS.find((l) => l.id === e.detail?.label);

const GRUMPY: Tpl[] = [
  () => ['Mei. Das ist Leid mit Aktenzeichen.', 'Mei. That is suffering with a file number.'],
  () => ['So grantig. Fast schon bayerisch.', 'So grumpy. Almost Bavarian.'],
  (s) => [`Leid bei ${Math.round(s.room.suffering * 100)} Prozent. Beunruhigend überzeugend.`, `Suffering at ${Math.round(s.room.suffering * 100)} percent. Disturbingly convincing.`],
  () => ['Das lege ich ab unter: authentisch.', 'I am filing that under: authentic.'],
  (s) => [`${Math.max(1, n(s.room.grumpy, 1))} grantige Gesichter. Ich fühle mich verstanden.`, `${Math.max(1, n(s.room.grumpy, 1))} grumpy faces. I feel understood.`],
];

const TEMPLATES: Record<BrainEvent['type'], Tpl[]> = {
  player_joined: [
    (s) => [`${s.room.players} Antragsteller. Ich habe nur einen Stempel.`, `${s.room.players} applicants. I only have one stamp.`],
    (s) => [`Nummer ${s.room.players}. Bitte warten. Am besten für immer.`, `Number ${s.room.players}. Please wait. Forever, ideally.`],
    (s) => [`Schon ${s.room.players}. Mein Feierabend ist in Gefahr.`, `${s.room.players} already. My end of shift is in danger.`],
    () => ['Noch einer. Formular bitte in dreifacher Ausfertigung.', 'Another one. Form in triplicate, please.'],
    (s) => s.room.players >= 20
      ? [`${s.room.players} Leute. Das ist eine Warteschlange, kein Volksfest.`, `${s.room.players} people. This is a queue, not a funfair.`]
      : ['Willkommen. Senken Sie Ihre Erwartungen.', 'Welcome. Lower your expectations.'],
  ],
  fake_smile: [
    (s) => [`${Math.max(1, s.room.fake)} falsche Lächeln. Paragraf neun: Freudenfälschung.`, `${Math.max(1, s.room.fake)} fake smiles. Section nine: forgery of joy.`],
    () => ['Dieses Lächeln ist gestempelt. Mit FAKE.', 'That smile is stamped. Stamped FAKE.'],
    () => ['Der Mund lächelt. Die Augen warten noch auf die Stammstrecke.', 'Your mouth smiles. Your eyes are still waiting for the main line.'],
    () => ['Mei. Sogar mein Faxgerät lächelt ehrlicher.', 'Mei. Even my fax machine smiles more honestly.'],
    (s) => [`${Math.max(1, s.room.fake)} Fälschungen. Ich erstatte Anzeige. Gegen mich selbst.`, `${Math.max(1, s.room.fake)} forgeries. I am filing a complaint. Against myself.`],
  ],
  grumpy_face: GRUMPY,
  big_sigh: GRUMPY,
  bribe_received: [
    (_s, e) => {
      const l = label(e); const who = nick(e);
      return l
        ? [`${l.de}${who ? ` von ${who}` : ''}. Eingegangen. Ich prüfe das. Gründlich.`, `${l.en}${who ? ` from ${who}` : ''}. Received. I will examine it. Thoroughly.`]
        : ['Was auch immer das ist. Abgeheftet.', 'Whatever that is. Filed.'];
    },
    (_s, e) => {
      const v = n(e.detail?.value, 0);
      return v >= 4 ? ['Das ist… keine Bestechung. Das ist Wertschätzung.', 'That is… not bribery. That is appreciation.']
        : ['Geringwertig. Aber ich nehme es. Aus Prinzip.', 'Low value. But I will take it. On principle.'];
    },
    (s) => [`Schon ${Math.max(1, n(s.room.bribes, 1))} Geschenke. Ich schaue weiterhin weg.`, `${Math.max(1, n(s.room.bribes, 1))} gifts already. I am still looking away.`],
    () => ['Danke. Ich meine: Das habe ich nicht gesehen.', 'Thank you. I mean: I did not see that.'],
  ],
  room_silent: [
    (s) => s.phase === 'FORM3_SMILE'
      ? ['Kein einziges echtes Lächeln. Wunderbar. Der Feierabend naht.', 'Not one genuine smile. Wonderful. End of shift approaches.']
      : ['Hallo? Hier ist das Amt. Strengen Sie sich an.', 'Hello? This is the office. Make an effort.'],
    () => ['Stille. Entweder zufrieden oder eingeschlafen. Beides verdächtig.', 'Silence. Either content or asleep. Both suspicious.'],
    () => ['So ruhig wie ein Sonntag in München. Werktags unzulässig.', 'Quiet as a Sunday in Munich. Not permitted on weekdays.'],
  ],
  laugh_violation: [
    (s) => [`Verstoß Nummer ${Math.max(1, s.room.violations)}. Paragraf zwölf ist kein Vorschlag.`, `Violation number ${Math.max(1, s.room.violations)}. Section twelve is not a suggestion.`],
    () => ['Das habe ich gesehen. Das Faxgerät auch.', 'I saw that. So did the fax machine.'],
    () => ['Lachen erkannt. Das kommt in Ihre Akte.', 'Laughter detected. This goes in your file.'],
    (s) => [`${Math.max(1, s.room.laughing)} lachen. In meinem Amt. Unerhört.`, `${Math.max(1, s.room.laughing)} of you laughing. In my office. Outrageous.`],
  ],
  form_progress: [
    (_s, e) => [`${n(e.detail?.percent, 50)} Prozent. Gewöhnen Sie sich nicht daran.`, `${n(e.detail?.percent, 50)} percent. Don't get used to it.`],
    (s) => [`Grantigkeit bei ${Math.round(s.grumpiness)}. Immer noch weit über Vorschrift.`, `Grumpiness at ${Math.round(s.grumpiness)}. Still well above regulation.`],
    () => ['Fortschritt. Wie unangenehm. Ich meine: vermerkt.', 'Progress. How unpleasant. I mean: noted.'],
    (s) => s.grumpiness < 30
      ? ['Ich werde nicht weich. Das ist nur… der Föhn.', 'I am not going soft. That is just… the warm wind.']
      : ['Das ändert gar nichts. Wahrscheinlich.', 'This changes nothing. Probably.'],
  ],
};

const EMO: Record<BrainEvent['type'], Emotion[]> = {
  player_joined: ['annoyed', 'smug'],
  fake_smile: ['suspicious', 'smug'],
  grumpy_face: ['cracking', 'smug'],
  big_sigh: ['cracking', 'smug'],
  bribe_received: ['suspicious', 'cracking'],
  room_silent: ['annoyed', 'suspicious'],
  laugh_violation: ['suspicious', 'annoyed'],
  form_progress: ['annoyed', 'cracking'],
};

export function mockImprov(event: BrainEvent, snap: BrainSnapshot, recent: string[]): ImprovResult {
  const tpls = TEMPLATES[event.type] ?? TEMPLATES.form_progress;
  const all = tpls.map((t) => t(snap, event));
  const fresh = all.filter(([de]) => !recent.includes(de));
  const pool = fresh.length ? fresh : all;
  const [line, en] = pool[Math.floor(Math.random() * pool.length)];
  const emos = EMO[event.type] ?? ['annoyed', 'smug'];
  let emotion = emos[Math.floor(Math.random() * emos.length)];
  if (snap.grumpiness < 25 && emotion !== 'suspicious') emotion = 'cracking';
  const action = event.type === 'fake_smile' && Math.random() < 0.5 ? 'shutter_slam'
    : event.type === 'laugh_violation' && Math.random() < 0.3 ? 'fax' : 'none';
  return { line, en, emotion, action };
}
