# Deadshift

**Co-op office horror — 10 minutes to escape.**

Browser-based squad horror for 1–6 players on the same Wi‑Fi. No install: create a room, share the link, survive randomized themed zones, find the Helix drive, restore power, and escape together.

Built with **Next.js**, **Three.js**, and a small **WebSocket** game server (long-lived Node process — not Vercel serverless as-is).

**Source:** [github.com/saurabhbachhav/deadshift](https://github.com/saurabhbachhav/deadshift)

**Deploy online (colleagues over the internet):** see **[DEPLOY.md](./DEPLOY.md)** — use **Render** (`render.yaml`) or Docker/Fly. **Do not use Vercel** for the full multiplayer game; Vercel “repo not found” is usually a GitHub account/linking issue, and even with a linked repo, serverless cannot host `/ws`.

## Quick start

```bash
npm install
npm run build
npm start
```

Open [http://localhost:3000](http://localhost:3000) for the **Game Store**, then pick a game. Deadshift lives at `/deadshift`: create a room and use **Copy link** so colleagues on your LAN can join. Old `/?room=CODE` links redirect to `/deadshift?room=CODE`.

## Game Store

| Route | Game |
|-------|------|
| `/` | Game Store launcher |
| `/deadshift` | Deadshift — co-op office zombie FPS (1–6 players, WebSocket rooms) |
| `/bus` | Ghat Express — open-world MSRTC bus drive through the Western Ghats in monsoon (client-only, no server). **MSRTC Lal Pari–inspired procedural diesel audio** — see `client/ghat/ENGINE-AUDIO.md`. |

### Ghat Express controls

| Input | Action |
|--------|--------|
| W / ↑ | Accelerate |
| S / ↓ | Brake · hold at a stop to reverse (automatic) |
| A D / ← → | Steer |
| Space | Handbrake |
| H (hold) | Horn |
| L | Headlights (on automatically at night) |
| Q / E / X | Left / right indicator / hazards |
| T | Automatic ↔ manual gearbox |
| Shift / Ctrl | Gear up / down (manual) |
| C | Camera: chase → driver's seat → bumper → free orbit |
| Mouse drag · wheel | Look around · zoom |
| F / N | Weather (clear → rain → mist) / time (day → night → cycle) |
| R | Put the bus back on the nearest road |
| M | Full map |
| Esc | Pause: quality presets, draw distance, shadows, render scale, volumes, gearbox, controls |

A gamepad works too (triggers for pedals, left stick to steer, A handbrake, bumpers for gears).

Code lives in `client/ghat/`, all procedural with no downloaded assets:

- `world/` — macro layout of the 8 × 8 km map (Konkan coast, basalt escarpment, Deccan plateau, places) and deterministic tree/rock scatter.
- `roads/` — the road graph (contour-following hairpin ghats, highways, village roads, kaccha tracks), grade-limited heights, parapets, km stones, and the road meshes.
- `terrain/` — height sampling with roads carved in, and chunked LOD terrain built in Web Workers.
- `vehicle/` — rigid-body bus physics (raycast suspension, slip tyres, torque curve, auto/manual gearbox) and the detailed bus model with cockpit.
- `physics/` — parapet, tree and rock colliders.
- `game/`, `env/`, `audio/`, `ui/` — orchestration, cameras, input, sky and weather, synthesised sound, HUD and menus.

`ghat.test.ts` checks road grades and junctions, terrain carving, and the bus physics (rest, acceleration, braking, steering, hill hold, reverse, and a scripted drive on the real ghat road).

Development:

```bash
npm run dev
```

## Controls

| Input | Action |
|--------|--------|
| WASD | Move |
| Shift | Run |
| Mouse | Look and shoot |
| **Right-click (hold)** | Aim down sights |
| E | Pick up, doors, lift, revive, fuse |
| R | Reload |
| Esc | Release mouse |

Headphones recommended.

## Scripts

- `npm test` — server logic tests + Ghat Express road, terrain and physics tests (`npm run test:ghat` for just the latter)
- `npm run typecheck` — TypeScript
- `npm run map` — refresh baked OpenStreetMap area data (optional)

## Custom background music

Drop a licensed track at `public/music/sad-bg.mp3` and set `USE_CUSTOM_BGM = true` in `client/ambientMusic.ts`. See `public/music/README.md`.

## Docs

- `DEPLOY.md` — GitHub, Vercel limitations, Render/Fly/LAN
- `GAMEPLAY.md` — player-facing “rooms” vs internal building model
- `INTEGRATION-thriller.md` — thriller/story wiring notes

## License

Private / team use unless you add a LICENSE file.