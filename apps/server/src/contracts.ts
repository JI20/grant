// Orchestrator-owned contract between the engine (agent A) and the brain/voice (agent C).
// Change only additively, via CONTRACT_REQUESTS.md.
import type { FastifyInstance } from 'fastify';
import type { Action, Emotion, Phase, RoomStats, SayMsg, Step, SubStep } from '@grant/shared';

/** One line in apps/server/script/script.json */
export interface ScriptLine {
  beat: string;          // e.g. "form1.round1_result" (several lines may share a beat = variants)
  id: string;            // unique, e.g. "form1.round1_result.1" -> clip /clips/<id>.m4a (or .mp3)
  text: string;          // German (spoken + main subtitle)
  en?: string;           // English subtitle (-> SayMsg.textEn)
  emotion: Emotion;
  actions: Action[];
}

export type BrainEventType =
  | 'player_joined' | 'fake_smile' | 'big_sigh' | 'room_silent' | 'laugh_violation' | 'form_progress'
  // v2: big_sigh is unused; grumpy_face = room grumpiness crosses 50 % / 80 % (form1); bribe_received = an accepted bribe
  | 'grumpy_face' | 'bribe_received';

export interface BrainEvent {
  type: BrainEventType;
  detail?: Record<string, unknown>; // e.g. { players: 10 } or { percent: 50 } or { label: 'pretzel', value: 4, nickname }
}

export interface BrainSnapshot {
  phase: Phase; step: Step; subStep: SubStep;
  grumpiness: number;
  room: RoomStats;
  speaking: boolean;
  improv: boolean;               // console toggle; when false the brain must only use canned lines
  scriptedDueInMs: number | null; // ms until the engine plans its next scripted beat (null = unknown)
}

export interface Brain {
  /** Ready-to-send scripted line for a beat id (random variant, avoids repeats). null if beat unknown. */
  scripted(beatId: string): Promise<SayMsg | null>;
  /**
   * Reaction to a room event. The brain applies its own skip rules (speaking, cooldown,
   * scripted beat due within 3 s) and the improv -> canned fallback. Must resolve within
   * ~IMPROV_TIMEOUT_MS + TTS time and never throw. null = stay silent.
   */
  react(event: BrainEvent, snap: BrainSnapshot): Promise<SayMsg | null>;
  /** All beat ids (for the console beat list). */
  listBeats(): string[];
}

/** Implemented by agent C in apps/server/src/brain/index.ts */
export type CreateBrain = () => Promise<Brain>;

/** Implemented by agent C in apps/server/src/voice/index.ts: registers GET /tts/:id (and anything else voice needs). */
export type RegisterVoiceRoutes = (app: FastifyInstance) => Promise<void> | void;
