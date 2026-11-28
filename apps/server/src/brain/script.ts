// Script loader: beat ids -> variant lines, random pick without immediate repeats.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Action, Emotion } from '@grant/shared';
import type { ScriptLine } from '../contracts';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const SCRIPT_PATH = resolve(__dirname, '../../script/script.json');

export const EMOTIONS: Emotion[] = ['neutral', 'annoyed', 'smug', 'suspicious', 'cracking', 'smiling'];
export const ACTIONS: Action[] = ['shutter_slam', 'stamp_rejected', 'stamp_approved', 'fax', 'self_stamp', 'gong'];

export function loadScript(path = SCRIPT_PATH): ScriptLine[] {
  const raw = JSON.parse(readFileSync(path, 'utf8')) as Partial<ScriptLine>[];
  const lines: ScriptLine[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    if (!r || typeof r.beat !== 'string' || typeof r.id !== 'string' || typeof r.text !== 'string') continue;
    if (seen.has(r.id)) { console.warn(`[brain] duplicate script id ${r.id}`); continue; }
    seen.add(r.id);
    lines.push({
      beat: r.beat,
      id: r.id,
      text: r.text,
      ...(typeof r.en === 'string' && r.en.trim() ? { en: r.en.trim() } : {}),
      emotion: EMOTIONS.includes(r.emotion as Emotion) ? (r.emotion as Emotion) : 'neutral',
      actions: (r.actions ?? []).filter((a): a is Action => ACTIONS.includes(a as Action)),
    });
  }
  return lines;
}

export class ScriptBook {
  readonly lines: ScriptLine[];
  private byBeat = new Map<string, ScriptLine[]>();
  private unused = new Map<string, ScriptLine[]>();
  private lastId = new Map<string, string>();

  constructor(lines: ScriptLine[]) {
    this.lines = lines;
    for (const l of lines) {
      const arr = this.byBeat.get(l.beat) ?? [];
      arr.push(l);
      this.byBeat.set(l.beat, arr);
    }
  }

  beats(): string[] { return [...this.byBeat.keys()]; }
  has(beat: string): boolean { return this.byBeat.has(beat); }

  /** Shuffle-bag pick: every variant is used once before any repeats; never the same twice in a row. */
  pick(beat: string): ScriptLine | null {
    const all = this.byBeat.get(beat);
    if (!all?.length) return null;
    let bag = this.unused.get(beat);
    if (!bag?.length) {
      bag = [...all];
      if (bag.length > 1) bag = bag.filter((l) => l.id !== this.lastId.get(beat));
    }
    const i = Math.floor(Math.random() * bag.length);
    const line = bag[i];
    bag.splice(i, 1);
    this.unused.set(beat, bag);
    this.lastId.set(beat, line.id);
    return line;
  }
}
