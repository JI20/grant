// Players, sockets, broadcast. One room per process.
import type { WebSocket } from 'ws';
import type { Caps, FaceState, PlayerMetricsMsg, Role, ServerMsg } from '@grant/shared';

export interface Client {
  ws: WebSocket;
  role: Role | null;
  playerId?: string;
  lastMsgAt: number;
}

export interface PlayerRec {
  playerId: string;
  nickname: string;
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
        nickname: cleanNick(nickname) || `Fahrgast ${this.players.size + 1}`,
        caps: caps ?? { camera: false, mic: false, motion: false },
        connected: true, lastSeen: now, metrics: null, metricsAt: 0,
        lastLaughAt: 0, lastViolationAt: 0, prevFaceState: 'neutral', fakeSince: null,
        sufferDone: false, mesh: null, bribesThisForm: 0, hits: 0, lastHitAt: 0, prevManualHigh: false,
      };
      this.players.set(playerId, p);
    } else {
      if (nickname) p.nickname = cleanNick(nickname) || p.nickname;
      if (caps) p.caps = caps;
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
  return (n ?? '').replace(/[<>\n\r\t]/g, '').trim().slice(0, 24);
}
