// STUB (orchestrator) — agent D replaces this with a full in-browser state driver.
// Must keep exporting `createMockSocket(): SocketLike`.
import { DEFAULT_THRESHOLDS, type ClientMsg, type ServerMsg } from '@grant/shared';
import type { SocketLike } from '../net/useSocket';

export function createMockSocket(): SocketLike {
  const s: SocketLike = {
    readyState: 0,
    onopen: null, onmessage: null, onclose: null,
    send(data: string) {
      const msg = JSON.parse(data) as ClientMsg;
      const reply = (m: ServerMsg) => setTimeout(() => s.onmessage?.({ data: JSON.stringify(m) }), 0);
      if (msg.type === 'join') {
        reply({ type: 'welcome', role: msg.role, playerId: 'mock-player', serverTime: Date.now(), thresholds: DEFAULT_THRESHOLDS });
      } else if (msg.type === 'ping') {
        reply({ type: 'pong', t: msg.t, serverTime: Date.now() });
      }
    },
    close() { s.readyState = 3; s.onclose?.(); },
  };
  setTimeout(() => { s.readyState = 1; s.onopen?.(); }, 0);
  return s;
}
