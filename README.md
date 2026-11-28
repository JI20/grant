# G.R.A.N.T. — Amt für Gute Laune 🤖🎩

> hackaTUM 2026 · City of Munich challenge

When the S-Bahn is delayed, **G.R.A.N.T.** ("Herr Oberamtsrat"), a grumpy robot civil servant in a
Bavarian hat, takes over the platform. Everyone waiting joins on their phone via QR code and has to beat
him together by completing four bureaucratic forms (all in German, with English subtitles on the big screen):

1. **Leidensnachweis**: pull your grumpiest face (live face mesh + blendshapes measure the frown)
2. **Bestechung**: draw him a bribe on your phone (Brezn, Maß, Dackel, …), judged live by a CLIP model running on the phone
3. **§12 Lachverbot**: don't laugh at his jokes, then look your neighbour in the eye (designed to fail)
4. **Lächelpflicht**: smile *genuinely*; the phone tells real (Duchenne) smiles from fake ones

His grumpiness bar drops with every form. At 0% he admits there never was a replacement train, but you've
made some new friends.

Everything runs **free and offline**. There's no paid API: the voice is macOS `say` ("Markus (Enhanced)"),
the brain is a scripted spine plus mock improv, face sensing runs on the phone (MediaPipe FaceLandmarker),
and bribe drawings are judged zero-shot by MobileCLIP-S0 **on each phone** (transformers.js, WebGPU/WASM; ~23 MB from
the Hugging Face CDN on first use, then cached), so the server needs no ML. Phones never send camera images or audio: only scores,
~130 face-contour points for the big screen's mesh wall, and the bribe drawings people choose to submit.

## Quick start

```bash
pnpm install
pnpm dev            # server :8080 + Vite :5173 (proxies /ws, /tts, /clips, /api)
```

| Page | URL | Who |
|---|---|---|
| Big screen (projector) | http://localhost:5173/screen | laptop, click once to unlock audio; key **E** toggles English subtitles |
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
4. LOBBY → INTRO → Form 1 (grumpy face) → Form 2 (bribe drawing) → Form 3 (no laughing) → Form 4 (genuine smile) → FINALE → ARRIVAL (~3–3.5 min). Press **Lobby** in the console after every run.

## Repo layout

```
packages/shared   message contracts + constants (frozen)
apps/server       Fastify + ws: room, story engine, brain (script + improv), voice (TTS)
apps/client       Vite + React: /play /screen /console /sensortest, <Grant/> avatar, sensors
tools/bots        fake phones + CLI driver
tools/clips       clip renderer + persona CLI
```

Config lives in `.env` (copy `.env.example`). The defaults are all free (`LLM_PROVIDER=mock`, `TTS_PROVIDER=say`).
