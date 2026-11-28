# G.R.A.N.T. — Amt für Gute Laune 🤖🎩

> hackaTUM 2026 · City of Munich challenge

When the S-Bahn is delayed, **G.R.A.N.T.** ("Herr Oberamtsrat"), a grumpy robot civil servant in a
Bavarian hat, takes over the platform. Everyone waiting joins on their phone via QR code and has to beat
him together by completing three bureaucratic forms: a collective *"Ja mei…"* sigh, a no-laughing
ordinance, and a mandatory *genuine* smile. His grumpiness bar drops with every form. At 0% he admits
there never was a replacement train, but you've made some new friends.

Everything runs **free and offline**. There's no paid API: the voice is macOS `say` (British "Daniel" voice),
the brain is a scripted spine plus mock improv, and face and mic sensing run on-device with MediaPipe and
Web Audio. Only numeric scores ever leave a phone.

## Quick start

```bash
pnpm install
pnpm dev            # server :8080 + Vite :5173 (proxies /ws, /tts, /clips, /api)
```

| Page | URL | Who |
|---|---|---|
| Big screen (projector) | http://localhost:5173/screen | laptop, click once to unlock audio |
| Phones | http://localhost:5173/play | everyone (needs HTTPS on real phones, see below) |
| Operator console | http://localhost:5173/console?key=grant | teammate's phone |
| Sensor tuning | http://localhost:5173/sensortest | dev tool |
| UI without server | add `?mock=1` to any page | design work |

### Phones need HTTPS (free tunnel)

```bash
cloudflared tunnel --url http://localhost:5173
```

Then open `https://<random>.trycloudflare.com/screen`. The QR code automatically points at the tunnel host.
Alternative without installing anything: `ssh -R 80:localhost:5173 nokey@localhost.run`.

### Fake audience for testing

```bash
pnpm bots --n 30 --url ws://localhost:8080/ws
```

### Voice clips (free, macOS)

```bash
pnpm clips                 # renders all scripted + canned lines with `say` → apps/server/public/clips/*.m4a
pnpm grant:try fake_smile  # try one improvised reaction
```

## Demo run (≈3.5 min)

1. Laptop on projector: open `/screen` and click *open the office*.
2. Audience scans the QR, taps **Join**, then looks neutral for 2 s.
3. Console: **Start delay**. From here timers carry the show, and **Next** / **Force success** / **Force fail** override anything.
4. LOBBY → INTRO → Form 1 (sigh) → Form 2 (don't laugh) → Form 3 (genuine smile) → FINALE → ARRIVAL.

## Repo layout

```
packages/shared   message contracts + constants (frozen)
apps/server       Fastify + ws: room, story engine, brain (script + improv), voice (TTS)
apps/client       Vite + React: /play /screen /console /sensortest, <Grant/> avatar, sensors
tools/bots        fake phones + CLI driver
tools/clips       clip renderer + persona CLI
```

Config lives in `.env` (copy `.env.example`). The defaults are all free (`LLM_PROVIDER=mock`, `TTS_PROVIDER=say`).
