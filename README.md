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
| `/bus` | Ghat Express — single-player Himalayan bus free drive (client-only, no server) |

### Ghat Express controls

| Input | Action |
|--------|--------|
| W / ↑ | Accelerate |
| S / ↓ | Brake · hold at a stop to reverse |
| A D / ← → | Steer |
| Space | Handbrake |
| H (hold) | Pressure horn |
| L | Headlights (auto at night/fog/rain until toggled) |
| Q / E / X | Left / right indicator / hazards |
| C | Camera: chase → cab (driver view) → drone |
| T | Time: day → night → dynamic cycle |
| F | Weather: clear → rain → fog |
| M | Music on/off |
| R | Put the bus back on the road |
| Esc | Pause menu (graphics quality, steering sensitivity, volumes, back to store) |

Touch screens get on-screen steering, pedals, handbrake and horn. Code: `client/ghat/` (`road.ts` + `physics.ts` are pure and unit-tested in `ghat.test.ts`; `world.ts`, `busModel.ts`, `atmosphere.ts`, `audio.ts`, `BusApp.tsx`) — all procedural, no assets.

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

- `npm test` — server logic tests + Ghat Express road/physics tests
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