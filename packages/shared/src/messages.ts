// packages/shared/src/messages.ts
export type Role = 'player' | 'screen' | 'console';
// Show order (v4): LOBBY → INTRO → FORM2_NO_LAUGH (Formular 1) → FORM1_SUFFERING (Formular 2: complain out
// loud, mic) → FORM_BRIBE (3: draw a bribe) → FORM3_SMILE (4: laugh together, only here the grumpiness bar)
// → FINALE → ARRIVAL.  See FORM_ORDER / FORM_PHASE.
export type Phase =
  | 'LOBBY' | 'INTRO' | 'FORM1_SUFFERING' | 'FORM_BRIBE' | 'FORM2_NO_LAUGH'
  | 'FORM3_SMILE' | 'FINALE' | 'ARRIVAL';
export type Step = 'INSTRUCT' | 'ACTIVE' | 'RESULT' | null;  // null outside forms
export type SubStep = 'A' | 'B' | null;                      // rounds/steps inside a form
export type FormId = 'form1' | 'bribe' | 'form2' | 'form3';
export type StampResult = 'approved' | 'rejected';
export type Emotion = 'neutral' | 'annoyed' | 'smug' | 'suspicious' | 'cracking' | 'smiling';
export type Action = 'shutter_slam' | 'stamp_rejected' | 'stamp_approved' | 'fax' | 'self_stamp' | 'gong';
export type FaceState = 'neutral' | 'laughing' | 'ECHT' | 'FAKE' | 'grumpy';
/** Ids from BRIBE_LABELS (constants.ts) or 'unknown'. */
export type BribeLabelId = string;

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
  grumpyOn: number;       // grumpy-face score that counts as grumpy (form1, default 0.35)
}

export interface DelayInfo { line: string; destination: string; delayMin: number; arrivalEta: string }

export interface RoomStats {
  players: number;        // joined
  active: number;         // sent anything in the last 2 s
  echt: number;           // currently ECHT (form3)
  fake: number;           // currently FAKE (form3)
  laughing: number;       // currently laughing (form2)
  violations: number;     // total laugh violations this form (form2)
  suffering: number;      // 0..1 normalised room suffering (form1 = grumpiest face), 1 = target reached
  // ---- v2 additions (optional so older senders still type-check)
  grumpy?: number;        // number of players currently pulling a grumpy face (form1)
  bribes?: number;        // accepted bribe drawings (FORM_BRIBE)
  bribeValue?: number;    // 0..1 normalised bribe progress (FORM_BRIBE)
  meshes?: number;        // players currently streaming a face mesh
  hits?: number;          // v4 form3: genuine-laugh hits so far (ECHT onsets across phones)
  hitsTarget?: number;    // v4 form3: hits needed (active players x SMILE_HITS_PER_PLAYER)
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
  grumpy?: number;        // 0..1 grumpy-face score (frown + lowered brows), form1
}
/**
 * Face-mesh wireframe for the big screen's mesh wall (MESH_HZ). Numbers only, never images.
 * pts = [x0, y0, x1, y1, …] quantised 0..255, in the order of MESH_INDICES (apps/client/src/net/mesh.ts).
 */
export interface PlayerMeshMsg {
  type: 'player.mesh'; playerId: string; t: number;
  pts: number[]; state?: FaceState; grumpy?: number;
}
/**
 * Bribe drawing (FORM_BRIBE). png = data URL of a DRAWING_SIZE² white-background PNG.
 * final=false: live "what do you see?" guess (server answers best-effort, latest-only per player).
 * final=true: submit the bribe (server answers + may show it on the big screen if recognised).
 */
export interface PlayerDrawingMsg {
  type: 'player.drawing'; playerId: string; t: number;
  drawingId: string; png: string; final: boolean;
  // v3: the PHONE judges the drawing on-device (the server has no ML). Present on final submits.
  label?: BribeLabelId;                       // best BRIBE_LABELS id or 'unknown'
  confidence?: number;                        // 0..1
  top?: { label: BribeLabelId; p: number }[]; // top-3
  judgedBy?: 'device' | 'none';               // 'none' = model unavailable on this phone
}
export interface HeartbeatMsg { type: 'heartbeat'; playerId: string; t: number }
export interface SayDoneMsg { type: 'say.done'; id: string }
export type CmdName =
  | 'start_delay' | 'next' | 'force_success' | 'force_fail' | 'say'
  | 'improv_on' | 'improv_off' | 'set_threshold' | 'back_to_lobby' | 'reset'
  | 'bots_start' | 'bots_stop';   // v6: demo bots (fallback / judge demo), args { n?: number }
export interface CmdMsg { type: 'cmd'; name: CmdName; args?: Record<string, unknown> }
export interface PingMsg { type: 'ping'; t: number }

export type ClientMsg =
  | JoinMsg | PlayerMetricsMsg | PlayerMeshMsg | PlayerDrawingMsg | HeartbeatMsg | SayDoneMsg | CmdMsg | PingMsg;

// ---------- server -> client ----------
export interface WelcomeMsg {
  type: 'welcome'; role: Role; playerId?: string; serverTime: number; thresholds: Thresholds;
  color?: string;          // v5: the player's randomly assigned colour (hex), shown on phone + screen
  nickname?: string;       // v5: the name the server uses (assigned if the player left it empty)
}
/** v5: connected players for the lobby name bubbles (join order). */
export interface RosterEntry { id: string; nickname: string; color: string }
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
  roster?: RosterEntry[]; // v5: most recent connected players (max 60), ONLY sent to screens/console
  demoBots?: number;      // v6: demo bots currently running (0 = none)
}
export interface SayMsg {
  type: 'say'; id: string; kind: 'scripted' | 'improv' | 'canned';
  text: string;           // German (spoken)
  textEn?: string;        // English subtitle for the big screen
  audio?: string;         // URL; ONLY the screen plays it
  emotion: Emotion; actions: Action[];
  durationMs: number;     // estimate; server ends 'speaking' at durationMs+1000 if no say.done
}
export interface PongMsg { type: 'pong'; t: number; serverTime: number }
export interface ThresholdsMsg { type: 'thresholds'; thresholds: Thresholds }

/** Screens only, MESH_HZ: latest wireframe of every player streaming a mesh. */
export interface MeshFace {
  id: string; nickname?: string; pts: number[]; state?: FaceState; grumpy?: number;
  color?: string;   // v5: player's colour (screens show colours instead of names during challenges)
  // v4: also sent for players without a mesh (pts = []) so the screen can show per-phone tiles
  level?: number;   // latest mic level above background 0..1 (voice form)
  done?: boolean;   // this phone's complaint target reached (voice form)
  hits?: number;    // genuine-laugh hits by this phone (smile form)
}
export interface MeshMsg { type: 'mesh'; faces: MeshFace[] }

/** To the drawing player: CLIP verdict on their drawing. */
export interface DrawingResultMsg {
  type: 'drawing.result'; drawingId: string; final: boolean;
  label: BribeLabelId;        // best BRIBE_LABELS id, or 'unknown'
  confidence: number;         // 0..1
  value: number;              // bribe value awarded (0 if not final / not accepted)
  accepted?: boolean;         // final only: counted as a bribe
  top: { label: BribeLabelId; p: number }[]; // top-3
  comment?: string;           // short German G.R.A.N.T. remark for the phone
}

/** Screens only: an accepted bribe for the big-screen gallery (kept in memory only). */
export interface BribeMsg {
  type: 'bribe'; id: string; nickname?: string; png: string;
  label: BribeLabelId; confidence: number; value: number;
}

export type ServerMsg =
  | WelcomeMsg | StateMsg | SayMsg | PongMsg | ThresholdsMsg | MeshMsg | DrawingResultMsg | BribeMsg;
