# Deadshift

**Co-op office horror — 10 minutes to escape.**

Browser-based squad horror for 1–6 players on the same Wi‑Fi. No install: create a room, share the link, survive randomized themed zones, find the Helix drive, restore power, and escape together.

Built with **Next.js**, **Three.js**, and a small **WebSocket** game server (long-lived Node process — not Vercel serverless as-is).

## Quick start

```bash
npm install
npm run build
npm start
```

Open [http://localhost:3000](http://localhost:3000). Create a room and use **Copy link** so colleagues on your LAN can join.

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

- `npm test` — server logic tests
- `npm run typecheck` — TypeScript
- `npm run map` — refresh baked OpenStreetMap area data (optional)

## Custom background music

Drop a licensed track at `public/music/sad-bg.mp3` and set `USE_CUSTOM_BGM = true` in `client/ambientMusic.ts`. See `public/music/README.md`.

## Docs

- `GAMEPLAY.md` — player-facing “rooms” vs internal building model
- `INTEGRATION-thriller.md` — thriller/story wiring notes

## License

Private / team use unless you add a LICENSE file.