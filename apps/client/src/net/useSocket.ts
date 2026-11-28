// Orchestrator-owned. Reconnecting WebSocket + clock offset via ping/pong.
// With `?mock=1` in the URL, it talks to the in-browser mock server (src/mock/mockServer.ts) instead.
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_THRESHOLDS, ROOM_ID_DEFAULT,
  type Caps, type ClientMsg, type Role, type SayMsg, type ServerMsg, type StateMsg,
  type Thresholds, type WelcomeMsg,
} from '@grant/shared';
import { createMockSocket } from '../mock/mockServer';

/** Minimal WebSocket-like interface so the mock server can stand in for a real socket. */
export interface SocketLike {
  readyState: number; // 0 connecting, 1 open, 2 closing, 3 closed
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((ev: { data: string }) => void) | null;
  onclose: (() => void) | null;
}

export interface GameConnection {
  connected: boolean;
  welcome: WelcomeMsg | null;
  playerId: string | null;
  state: StateMsg | null;
  /** Latest say line; a new object per message (use `say?.id` as an effect dependency). */
  say: SayMsg | null;
  thresholds: Thresholds;
  send: (msg: ClientMsg) => void;
  /** Date.now() corrected to server time. */
  serverNow: () => number;
  /**
   * Subscribe to every raw server message (use for high-rate/transient ones: 'mesh', 'drawing.result',
   * 'bribe'), without re-rendering. Returns an unsubscribe function.
   */
  subscribe: (listener: (msg: ServerMsg) => void) => () => void;
}

export interface UseSocketOpts {
  role: Role;
  enabled?: boolean;   // default true; set false to delay connecting (e.g. until the Join tap)
  nickname?: string;
  caps?: Caps;
  key?: string;        // console key
  room?: string;
}

export const isMock = () =>
  typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('mock') === '1';

const PID_KEY = 'grant.playerId';

function wsUrl() {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export function useSocket(opts: UseSocketOpts): GameConnection {
  const { role, enabled = true } = opts;
  const [connected, setConnected] = useState(false);
  const [welcome, setWelcome] = useState<WelcomeMsg | null>(null);
  const [state, setState] = useState<StateMsg | null>(null);
  const [say, setSay] = useState<SayMsg | null>(null);
  const [thresholds, setThresholds] = useState<Thresholds>(DEFAULT_THRESHOLDS);
  const [playerId, setPlayerId] = useState<string | null>(() =>
    role === 'player' ? localStorage.getItem(PID_KEY) : null,
  );

  const sockRef = useRef<SocketLike | null>(null);
  const listenersRef = useRef(new Set<(msg: ServerMsg) => void>());
  const offsetRef = useRef(0);
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const pidRef = useRef(playerId);
  pidRef.current = playerId;

  const rawSend = useCallback((msg: ClientMsg) => {
    const s = sockRef.current;
    if (s && s.readyState === 1) s.send(JSON.stringify(msg));
  }, []);

  const sendJoin = useCallback(() => {
    const o = optsRef.current;
    rawSend({
      type: 'join', role: o.role, room: o.room ?? ROOM_ID_DEFAULT,
      playerId: o.role === 'player' ? pidRef.current ?? undefined : undefined,
      nickname: o.nickname, caps: o.caps, key: o.key,
    });
  }, [rawSend]);

  useEffect(() => {
    if (!enabled) return;
    let closed = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let pinger: ReturnType<typeof setInterval> | undefined;
    let backoff = 500;

    const connect = () => {
      const s: SocketLike = isMock() ? createMockSocket() : (new WebSocket(wsUrl()) as unknown as SocketLike);
      sockRef.current = s;
      s.onopen = () => {
        backoff = 500;
        setConnected(true);
        sendJoin();
        const ping = () => rawSend({ type: 'ping', t: Date.now() });
        ping();
        pinger = setInterval(ping, 5000);
      };
      s.onmessage = (ev) => {
        let msg: ServerMsg;
        try { msg = JSON.parse(ev.data); } catch { return; }
        for (const l of listenersRef.current) { try { l(msg); } catch (e) { console.error(e); } }
        switch (msg.type) {
          case 'welcome':
            setWelcome(msg);
            setThresholds(msg.thresholds);
            offsetRef.current = msg.serverTime - Date.now();
            if (msg.playerId) {
              localStorage.setItem(PID_KEY, msg.playerId);
              setPlayerId(msg.playerId);
            }
            break;
          case 'state': setState(msg); break;
          case 'say': setSay(msg); break;
          case 'thresholds': setThresholds(msg.thresholds); break;
          case 'pong': {
            const now = Date.now();
            offsetRef.current = msg.serverTime + (now - msg.t) / 2 - now;
            break;
          }
        }
      };
      s.onclose = () => {
        setConnected(false);
        if (pinger) clearInterval(pinger);
        if (closed) return;
        retry = setTimeout(connect, backoff);
        backoff = Math.min(backoff * 2, 5000);
      };
    };
    connect();
    return () => {
      closed = true;
      if (retry) clearTimeout(retry);
      if (pinger) clearInterval(pinger);
      sockRef.current?.close();
      sockRef.current = null;
    };
  }, [enabled, rawSend, sendJoin]);

  // Re-send join when identity details change while connected (server keeps the same playerId).
  useEffect(() => {
    if (connected) sendJoin();
  }, [connected, opts.nickname, opts.caps?.camera, opts.caps?.mic, sendJoin]);

  const serverNow = useCallback(() => Date.now() + offsetRef.current, []);

  const subscribe = useCallback((listener: (msg: ServerMsg) => void) => {
    listenersRef.current.add(listener);
    return () => { listenersRef.current.delete(listener); };
  }, []);

  return { connected, welcome, playerId, state, say, thresholds, send: rawSend, serverNow, subscribe };
}
