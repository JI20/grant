# Running & deploying G.R.A.N.T. (free options only)

Phones only allow camera/mic on **HTTPS**, so the join URL must be public HTTPS. Everything below costs nothing.

## Local dev

```bash
pnpm dev                     # server :8080 + Vite :5173 (proxies /ws /tts /clips /api)
pnpm bots --n 30 --url ws://localhost:8080/ws          # fake phones (testing only)
pnpm exec tsx tools/bots/drive.ts auto                 # walks LOBBY → ARRIVAL, logs every line
pnpm exec tsx tools/bots/drive.ts next                 # single console commands: next, start_delay 7,
                                                       # force_success, force_fail, say form1.offer,
                                                       # set_threshold eyesDelta=0.1, back_to_lobby, reset
```

Pages: `/screen` (projector), `/play` (phones), `/console?key=grant` (operator), `/sensortest`.
`TIME_SCALE=0.2 pnpm --filter @grant/server dev` runs the whole show 5× faster for testing.

## Option 1 — Cloudflare quick tunnel (recommended, free, no account)

```bash
brew install cloudflared
pnpm build && pnpm start                         # built client served by the server on :8080
cloudflared tunnel --url http://localhost:8080   # prints https://<random>.trycloudflare.com
```

During development you can tunnel Vite instead: `cloudflared tunnel --url http://localhost:5173`.
The QR code on `/screen` uses `PUBLIC_URL` if set (put it in `.env`), otherwise the host the screen was opened with,
so open `/screen` **through the tunnel URL** (or set `PUBLIC_URL=https://<random>.trycloudflare.com`).

## Option 2 — localhost.run (free, no install)

```bash
pnpm build && pnpm start
ssh -R 80:localhost:8080 nokey@localhost.run     # prints https://<random>.lhr.life
```

## Option 3 — Render free web service

1. Push the repo to GitHub.
2. Render → New → Blueprint → pick the repo (uses `render.yaml`, plan `free`, Docker).
3. Set `CONSOLE_KEY` and `PUBLIC_URL` (= the `https://grant-xxxx.onrender.com` URL) in the dashboard.

Notes: free instances sleep after inactivity — open `/healthz` a minute before the demo. There is no macOS `say`
in the container, so live TTS is off (`TTS_PROVIDER=none`); the pre-rendered clips in `apps/server/public/clips`
are still served, and lines without a clip fall back to subtitles / browser speech on the screen.

## Docker (any host)

```bash
docker build -t grant .
docker run -p 8080:8080 -e CONSOLE_KEY=secret -e PUBLIC_URL=https://… grant
```

## Bribe AI (CLIP) model

The bribery form judges drawings with CLIP (`Xenova/clip-vit-base-patch32`, q8) **on the server**, free and offline
once cached. First start downloads ~160 MB into `apps/server/cache/models` (gitignored); after that no network is
needed. The server logs `[vision] CLIP ready … in ~500 ms` at startup. If the model can't load (no cache, no
internet), the show still runs: every bribe counts as "unknown" with value 1 and nothing appears in the gallery.
**Before the demo: start the server once with internet** so the cache is warm. On Render/Docker the cache is not
persisted, so the first start there downloads it again.

Rates to expect (20 bots): drawing judged in ~50 ms, mesh relay to screens 4 Hz ≈ 4 KB per face per second.

## Environment

| var | default | meaning |
|---|---|---|
| `PORT` | 8080 | HTTP + WebSocket port |
| `PUBLIC_URL` | (derived from request) | base URL for the join QR code |
| `ROOM_ID` | S8 | room id |
| `CONSOLE_KEY` | `grant` | `/console?key=…` |
| `SUFFERING_TARGET` | 3.0 | suffering points per phone that count as "fully suffering" (also live via console `set_threshold sufferingTarget`) |
| `TIME_SCALE` | 1 | multiplies all budgets/timeouts (testing) |

## Rehearsal checklist

- [ ] Server log shows `[vision] CLIP ready` (bribe drawings get recognised).

- [ ] `/healthz` OK on the public URL; `/screen` opened through the public URL, "open the office" clicked (unlocks audio)
- [ ] Console on a teammate's phone: `/console?key=…`
- [ ] 2–3 real phones joined via QR on venue Wi-Fi **and** mobile data
- [ ] One full run with `next`/`force_*` only, one run with real faces/sighs
- [ ] `back_to_lobby` between runs (keeps players, clears stamps)
