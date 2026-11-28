// packages/shared/src/messages.ts
export type Role = 'player' | 'screen' | 'console';
export type Phase =
  | 'LOBBY' | 'INTRO' | 'FORM1_SUFFERING' | 'FORM2_NO_LAUGH'
  | 'FORM3_SMILE' | 'FINALE' | 'ARRIVAL';
export type Step = 'INSTRUCT' | 'ACTIVE' | 'RESULT' | null;  // null outside forms
export type SubStep = 'A' | 'B' | null;                      // rounds/steps inside a form
export type FormId = 'form1' | 'form2' | 'form3';
export type StampResult = 'approved' | 'rejected';
export type Emotion = 'neutral' | 'annoyed' | 'smug' | 'suspicious' | 'cracking' | 'smiling';
export type Action = 'shutter_slam' | 'stamp_rejected' | 'stamp_approved' | 'fax' | 'self_stamp' | 'gong';
export type FaceState = 'neutral' | 'laughing' | 'ECHT' | 'FAKE';

export interface Caps { camera: boolean; mic: boolean; motion: boolean }

export interface Thresholds {
  smileOn: number;        // smile score that counts as smiling (default 0.5)
  smileLaugh: number;     // smile score that counts as laughing (default 0.6)
  eyesDelta: number;      // eye squint above neutral for a genuine smile (default 0.12)
  echtHoldMs: number;     // default 400
  fakeHoldMs: number;     // default 800
  laughHoldMs: number;    // default 300
  micMargin: number;      // level above background that counts as sighing (default 0.08)
  laughBurst: number;     // level jump above background for a laugh burst (default 0.15)
}

export interface DelayInfo { line: string; destination: string; delayMin: number; arrivalEta: string }

export interface RoomStats {
  players: number;        // joined
  active: number;         // sent anything in the last 2 s
  echt: number;           // currently ECHT (form3)
  fake: number;           // currently FAKE (form3)
  laughing: number;       // currently laughing (form2)
  violations: number;     // total laugh violations this form (form2)
  suffering: number;      // 0..1 normalised room suffering (form1), 1 = target reached
}

// ---------- client -> server ----------
export interface JoinMsg {
  type: 'join'; role: Role; room: string;
  playerId?: string;      // present on reconnect
  nickname?: string; caps?: Caps;
  key?: string;           // console only, must equal CONSOLE_KEY
}
export interface PlayerMetricsMsg {
  type: 'player.metrics'; playerId: string; t: number;
  form: FormId | null; subStep: SubStep;
  smile?: number;         // 0..1
  eyes?: number;          // eye squint minus neutral baseline
  state?: FaceState;
  level?: number;         // 0..1 mic level above background
  sufferingPoints?: number; // cumulative for the current round
  laugh?: boolean;        // laugh detected since last message (camera or mic)
  manual?: number;        // fallback input (tap/slider) 0..1 when no camera/mic
}
export interface HeartbeatMsg { type: 'heartbeat'; playerId: string; t: number }
export interface SayDoneMsg { type: 'say.done'; id: string }
export type CmdName =
  | 'start_delay' | 'next' | 'force_success' | 'force_fail' | 'say'
  | 'improv_on' | 'improv_off' | 'set_threshold' | 'back_to_lobby' | 'reset';
export interface CmdMsg { type: 'cmd'; name: CmdName; args?: Record<string, unknown> }
export interface PingMsg { type: 'ping'; t: number }

export type ClientMsg = JoinMsg | PlayerMetricsMsg | HeartbeatMsg | SayDoneMsg | CmdMsg | PingMsg;

// ---------- server -> client ----------
export interface WelcomeMsg {
  type: 'welcome'; role: Role; playerId?: string; serverTime: number; thresholds: Thresholds;
}
export interface StateMsg {
  type: 'state'; serverTime: number;
  phase: Phase; step: Step; subStep: SubStep;
  grumpiness: number;     // 0..100
  progress: number;       // 0..1 within the current form
  timeLeftMs: number | null;
  speaking: boolean;      // G.R.A.N.T. is talking -> phones pause mic scoring
  room: RoomStats;
  stamps: Partial<Record<FormId, StampResult>>;
  delay: DelayInfo | null;
  improv: boolean;
  offer: string | null;   // current counter-offer text, if any
}
export interface SayMsg {
  type: 'say'; id: string; kind: 'scripted' | 'improv' | 'canned';
  text: string;
  audio?: string;         // URL; ONLY the screen plays it
  emotion: Emotion; actions: Action[];
  durationMs: number;     // estimate; server ends 'speaking' at durationMs+1000 if no say.done
}
export interface PongMsg { type: 'pong'; t: number; serverTime: number }
export interface ThresholdsMsg { type: 'thresholds'; thresholds: Thresholds }

export type ServerMsg = WelcomeMsg | StateMsg | SayMsg | PongMsg | ThresholdsMsg;
