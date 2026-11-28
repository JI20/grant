// STUB (orchestrator) — agent C replaces this file, keeping the `createBrain` export signature.
import type { SayMsg } from '@grant/shared';
import type { Brain, CreateBrain } from '../contracts';

export const createBrain: CreateBrain = async () => {
  let n = 0;
  const brain: Brain = {
    async scripted(beatId) {
      const text = `[${beatId}]`;
      const msg: SayMsg = {
        type: 'say', id: `${beatId}#${++n}`, kind: 'scripted', text,
        emotion: 'neutral', actions: [], durationMs: 1500,
      };
      return msg;
    },
    async react() { return null; },
    listBeats() { return []; },
  };
  return brain;
};
