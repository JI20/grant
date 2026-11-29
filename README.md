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

## Pitch run-book

**One command.** Stop `pnpm dev` first, then run:

```bash
pnpm stage
```

It builds the app, starts the production server on :8080 and opens a free Cloudflare tunnel. Then it prints the links
for the deck, the big screen, the console and the phone join page.

**Judge demo (14 bots + the two presenters)**
1. Projector: open the **Deck** link and press **F**. Slides: Bahnsteig (minutes flip to 60) → title → G.R.A.N.T. → **Live** → tech.
2. Teammate phone: open the **Console** link and check that the phase is **Lobby**.
3. On the **Live** slide press **Enter**: the big screen opens. Click *Schalter öffnen*.
4. Console: **🤖 14 Demo-Bots**. Names pop up one by one; both presenters scan the QR too.
5. Console: **▶ Verspätung starten**. Lachverbot → Leidensnachweis (complain out loud) → Bestechung (draw) →
   Lächelpflicht (laugh together, the grumpiness bar) → finale. Takes about 3:45. **⏭ Weiter** / **✓ Genehmigen** cover any hiccup.
6. Browser back returns to the deck; arrow right goes to the tech slide. Afterwards: **Bots stoppen**, **↺ Lobby**.

**Audience demo (if we win):** same flow without the bots. Everyone scans the QR.
- The lobby shows the 24 newest names plus a "+N weitere" counter.
- The face wall shows a random, rotating subset of 24 faces.
- The laugh target scales with the room size.
- Tested with 150 simulated phones: about 6 % server CPU and 160 MB RAM, about 3 KB/s per phone.
- The face model and the drawing model load from public CDNs when phones come through the tunnel, so the server only sends small messages.
- If too few people join, or the tunnel struggles: **🤖 14 Demo-Bots** is the fallback.
- Limit: a Cloudflare *quick* tunnel allows roughly 200 simultaneous connections. Beyond that, deploy to Render (docs/DEPLOY.md).

## Repo layout

```
packages/shared   message contracts + constants (frozen)
apps/server       Fastify + ws: room, story engine, brain (script + improv), voice (TTS)
apps/client       Vite + React: /play /screen /console /sensortest, <Grant/> avatar, sensors
tools/bots        fake phones + CLI driver
tools/clips       clip renderer + persona CLI
```

Config lives in `.env` (copy `.env.example`). The defaults are all free (`LLM_PROVIDER=mock`, `TTS_PROVIDER=say`).
