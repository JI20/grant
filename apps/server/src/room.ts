// Players, sockets, broadcast. One room per process.
import type { WebSocket } from 'ws';
import type { Caps, FaceState, PlayerMetricsMsg, Role, RosterEntry, ServerMsg } from '@grant/shared';

/** v5: 16 vivid, distinct colours that read well on the dark navy big screen. */
export const PLAYER_COLORS = [
  '#ff5a5f', '#ffb020', '#ffe14d', '#7ee05a', '#2fd3a0', '#35c8ff', '#5b8cff', '#a77bff',
  '#ff6fcf', '#ff8a3d', '#c4f04a', '#4ff0e0', '#8fb4ff', '#d98cff', '#ff9eb3', '#f2f2f2',
];
const ROSTER_MAX = 60;

export interface Client {
  ws: WebSocket;
  role: Role | null;
  playerId?: string;
  lastMsgAt: number;
}

export interface PlayerRec {
  playerId: string;
  nickname: string;
  /** v5: randomly assigned colour (least-used first), stable for this playerId. */
  color: string;
  /** v5: join order for the lobby roster. */
  joinSeq: number;
  caps: Caps;
  connected: boolean;
  lastSeen: number;
  metrics: PlayerMetricsMsg | null;
  metricsAt: number;
  // aggregation bookkeeping
  lastLaughAt: number;
  lastViolationAt: number;
  prevFaceState: FaceState;
  fakeSince: number | null;
  /** form1 (voice): reached the complaint target this form (sticky). */
  sufferDone: boolean;
  /** form3: genuine-laugh hits this form + debounce/edge bookkeeping. */
  hits: number;
  lastHitAt: number;
  prevManualHigh: boolean;
  /** Latest face-mesh frame (relayed to screens, never stored beyond this). */
  mesh: { pts: number[]; state?: FaceState; grumpy?: number; t: number } | null;
  /** FORM_BRIBE: accepted bribes this form. */
  bribesThisForm: number;
}

export class Room {
  readonly clients = new Set<Client>();
  readonly players = new Map<string, PlayerRec>();
  private joinCounter = 0;
  private guestCounter = 0;

  constructor(readonly id: string) {}

  send(c: Client, msg: ServerMsg) {
    try {
      if (c.ws.readyState === c.ws.OPEN) c.ws.send(JSON.stringify(msg));
    } catch { /* socket gone */ }
  }

  broadcast(msg: ServerMsg, roles?: Role[]) {
    const data = JSON.stringify(msg);
    for (const c of this.clients) {
      if (!c.role) continue;
      if (roles && !roles.includes(c.role)) continue;
      try {
        if (c.ws.readyState === c.ws.OPEN) c.ws.send(data);
      } catch { /* ignore */ }
    }
  }

  hasRole(role: Role) {
    for (const c of this.clients) if (c.role === role && c.ws.readyState === c.ws.OPEN) return true;
    return false;
  }

  upsertPlayer(playerId: string, nickname: string | undefined, caps: Caps | undefined, now: number): PlayerRec {
    let p = this.players.get(playerId);
    if (!p) {
      p = {
        playerId,
        nickname: cleanNick(nickname) || `Fahrgast ${++this.guestCounter}`,
        color: this.pickColor(),
        joinSeq: ++this.joinCounter,
        caps: caps ?? { camera: false, mic: false, motion: false },
        connected: true, lastSeen: now, metrics: null, metricsAt: 0,
        lastLaughAt: 0, lastViolationAt: 0, prevFaceState: 'neutral', fakeSince: null,
        sufferDone: false, mesh: null, bribesThisForm: 0, hits: 0, lastHitAt: 0, prevManualHigh: false,
      };
      this.players.set(playerId, p);
    } else {
      if (nickname) p.nickname = cleanNick(nickname) || p.nickname;
      if (caps) p.caps = caps;
      if (!p.connected) p.joinSeq = ++this.joinCounter; // re-joined after leaving: bubble pops in again
      p.connected = true;
      p.lastSeen = now;
    }
    return p;
  }

  /** Marks a player disconnected unless another open socket still carries the same id. */
  dropClient(c: Client) {
    this.clients.delete(c);
    if (c.role !== 'player' || !c.playerId) return;
    for (const o of this.clients) if (o.playerId === c.playerId && o.role === 'player') return;
    const p = this.players.get(c.playerId);
    if (p) p.connected = false;
  }

  /** Send to every open socket of one player. */
  sendToPlayer(playerId: string, msg: ServerMsg) {
    for (const c of this.clients) if (c.role === 'player' && c.playerId === playerId) this.send(c, msg);
  }

  /** Least-used colour among connected players; random among the ties. */
  private pickColor(): string {
    const used = new Map<string, number>(PLAYER_COLORS.map((c) => [c, 0]));
    for (const p of this.players.values()) if (p.connected) used.set(p.color, (used.get(p.color) ?? 0) + 1);
    const min = Math.min(...used.values());
    const free = PLAYER_COLORS.filter((c) => used.get(c) === min);
    return free[Math.floor(Math.random() * free.length)];
  }

  /** v5: connected players in join order (lobby name bubbles). */
  roster(): RosterEntry[] {
    return [...this.players.values()]
      .filter((p) => p.connected)
      .sort((a, b) => a.joinSeq - b.joinSeq)
      .slice(-ROSTER_MAX) // most recent joiners (big audience: new names keep popping in)
      .map((p) => ({ id: p.playerId.slice(0, 8), nickname: p.nickname, color: p.color }));
  }

  connectedPlayers(): PlayerRec[] {
    return [...this.players.values()].filter((p) => p.connected);
  }

  resetPlayerMetrics() {
    for (const p of this.players.values()) {
      p.metrics = null; p.metricsAt = 0; p.lastLaughAt = 0; p.lastViolationAt = 0;
      p.prevFaceState = 'neutral'; p.fakeSince = null;
      p.sufferDone = false; p.bribesThisForm = 0; p.hits = 0; p.lastHitAt = 0; p.prevManualHigh = false;
    }
  }
}

function cleanNick(n: string | undefined): string {
  return [...(n ?? '').replace(/[\p{Cc}\p{Cf}<>]/gu, ' ').replace(/\s+/g, ' ').trim()].slice(0, 16).join('').trim();
}
