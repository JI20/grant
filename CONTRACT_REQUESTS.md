# Contract requests

Append requests for changes to `packages/shared`, `apps/server/src/contracts.ts`,
`apps/client/src/sensors/index.ts` (signatures) or `apps/client/src/net/useSocket.ts` here.
Only the orchestrator changes contracts (additively).

- **[A → C] optional beats** used by the engine on forced paths (engine skips gracefully if missing):
  `form1.fail` (console force_fail in form 1), `form2.success` (force_success in form 2), `form3.fail` (force_fail in form 3).
  Please add them to script.json with `stamp_rejected` / `stamp_approved` actions.
- **[A → orchestrator/D]** `/api/info.joinUrl` is derived from the request host. Via the Vite dev proxy
  (`changeOrigin: true`) that host is `localhost:8080`; the UI should prefer `publicUrl` when non-null, else
  `window.location.origin + '/play'`. (Or add `xfwd: true` to the Vite proxy entries.)
