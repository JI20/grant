// pnpm grant:try <event> [--improv=off] [--grumpiness 60] [--players 12]
// Prints the brain's JSON reaction to an event and writes tmp/<id>.<ext> so you can listen to it.
//   events: player_joined | fake_smile | grumpy_face | bribe_received | room_silent | laugh_violation | form_progress
//   (bribe_received takes --label pretzel)
//   also:   pnpm grant:try beat bribe.react.pretzel   (render a scripted beat)
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import type { BrainEventType, BrainSnapshot } from '../../apps/server/src/contracts';
import { createBrain } from '../../apps/server/src/brain';
import { CLIPS_DIR, liveFile } from '../../apps/server/src/voice/clips';

const root = resolve(import.meta.dirname, '../..');
try { process.loadEnvFile(resolve(root, '.env')); } catch { /* no .env */ }

const argv = process.argv.slice(2);
const flag = (name: string, d: string) => {
  const i = argv.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (i < 0) return d;
  return argv[i].includes('=') ? argv[i].split('=')[1] : argv[i + 1] ?? d;
};

const EVENTS: BrainEventType[] = ['player_joined', 'fake_smile', 'grumpy_face', 'bribe_received', 'big_sigh', 'room_silent', 'laugh_violation', 'form_progress'];
const brain = await createBrain();

let msg;
if (argv[0] === 'beat') {
  msg = await brain.scripted(argv[1] ?? 'intro.hello');
} else {
  const ev = (argv[0] ?? 'fake_smile') as BrainEventType;
  if (!EVENTS.includes(ev)) {
    console.error(`unknown event "${ev}". One of: ${EVENTS.join(', ')} — or: beat <beatId>`);
    process.exit(1);
  }
  const players = Number(flag('players', '12'));
  const snap: BrainSnapshot = {
    phase: ev === 'laugh_violation' ? 'FORM2_NO_LAUGH' : ev === 'big_sigh' || ev === 'grumpy_face' ? 'FORM1_SUFFERING' : ev === 'bribe_received' ? 'FORM_BRIBE' : 'FORM3_SMILE',
    step: 'ACTIVE', subStep: 'A',
    grumpiness: Number(flag('grumpiness', '60')),
    room: { players, active: players, echt: 4, fake: 3, laughing: 2, violations: 5, suffering: 0.6, grumpy: 5, bribes: 3, bribeValue: 0.4 },
    speaking: false,
    improv: flag('improv', 'on') !== 'off',
    scriptedDueInMs: null,
  };
  msg = await brain.react({ type: ev, detail: { players, percent: 50, label: flag('label', 'pretzel'), value: 4, nickname: flag('nick', 'Sepp') } }, snap);
}

console.log(JSON.stringify(msg, null, 2));
if (msg?.audio) {
  mkdirSync(resolve(root, 'tmp'), { recursive: true });
  let src: string | null = null;
  let ext = 'm4a';
  if (msg.audio.startsWith('/clips/')) { src = resolve(CLIPS_DIR, msg.audio.slice(7)); ext = src.split('.').pop() ?? ext; }
  else if (msg.audio.startsWith('/tts/')) { const f = liveFile(msg.audio.slice(5)); if (f) { src = f.file; ext = f.ext; } }
  if (src && existsSync(src)) {
    const out = resolve(root, 'tmp', `${msg.id.replace(/[^\w.-]/g, '_')}.${ext}`);
    copyFileSync(src, out);
    console.log(`audio -> ${out}   (play: afplay "${out}")`);
  }
} else if (msg) {
  console.log('(no audio: subtitles only)');
}
