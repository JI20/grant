// G.R.A.N.T.'s brain: scripted spine (pre-rendered clips) + improvised / canned reactions.
import type { SayMsg } from '@grant/shared';
import type { Brain, BrainEvent, BrainSnapshot, CreateBrain, ScriptLine } from '../contracts';
import { clipFor, loadManifest, renderLive } from '../voice/clips';
import { getTtsConfig } from '../voice/tts';
import { ScriptBook, loadScript } from './script';
import { ImprovGate, improvise } from './improv';
import { getLlmProvider } from './llm';

export { PERSONA_PROMPT } from './persona';

let counter = 0;
const sayId = (base: string) => `${base}~${(++counter).toString(36)}`;

export const createBrain: CreateBrain = async () => {
  const book = new ScriptBook(loadScript());
  loadManifest(true);
  const tts = await getTtsConfig();
  console.log(`[brain] ${book.lines.length} lines / ${book.beats().length} beats · llm=${getLlmProvider()} · tts=${tts.provider}${tts.voice ? ` (${tts.voice}${tts.voiceDe ? ` + ${tts.voiceDe}` : ''})` : ''}`);

  const gate = new ImprovGate();
  const recent: string[] = [];
  const remember = (text: string) => { recent.push(text); if (recent.length > 5) recent.shift(); };

  async function lineToSay(line: ScriptLine, kind: SayMsg['kind']): Promise<SayMsg> {
    const audio = clipFor(line.id, line.text) ?? (await renderLive(line.text));
    remember(line.text);
    return {
      type: 'say', id: sayId(line.id), kind, text: line.text,
      ...(line.en ? { textEn: line.en } : {}),
      ...(audio.audio ? { audio: audio.audio } : {}),
      emotion: line.emotion, actions: line.actions, durationMs: audio.durationMs,
    };
  }

  async function canned(event: BrainEvent): Promise<SayMsg | null> {
    const line = book.pick(`canned.${event.type}`);
    if (!line) return null;
    gate.markSpoken('canned');
    return lineToSay(line, 'canned');
  }

  const brain: Brain = {
    async scripted(beatId) {
      try {
        const line = book.pick(beatId);
        if (!line) { console.warn(`[brain] unknown beat ${beatId}`); return null; }
        return await lineToSay(line, 'scripted');
      } catch (err) {
        console.warn('[brain] scripted failed:', (err as Error).message);
        return null;
      }
    },

    async react(event: BrainEvent, snap: BrainSnapshot) {
      try {
        if (gate.skipReason(snap)) return null;
        if (!snap.improv) return await canned(event);
        // Reserve the slot immediately so concurrent events don't pile up while we wait on the LLM.
        gate.markSpoken('improv');
        const v = await improvise(event, snap, recent);
        if (!v) return await canned(event);
        const audio = await renderLive(v.line);
        remember(v.line);
        return {
          type: 'say', id: sayId(`improv.${event.type}`), kind: 'improv', text: v.line,
          ...(v.en ? { textEn: v.en } : {}),
          ...(audio.audio ? { audio: audio.audio } : {}),
          emotion: v.emotion, actions: v.actions, durationMs: audio.durationMs,
        };
      } catch (err) {
        console.warn('[brain] react failed:', (err as Error).message);
        return null;
      }
    },

    listBeats() {
      return book.beats();
    },
  };
  return brain;
};
