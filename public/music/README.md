# Background music (optional)

The game ships with **two procedural** sad beds (Track A & B) — no files required.

## Track A vs B (lobby)

- **Track A** — melancholic pads + sparse piano plucks (default).
- **Track B** — darker, lower string-like drones.
- **Auto** — switches between A and B during a long match.

## Use your own licensed tracks

If you have **rights** to use melancholic/cinematic audio (not ripped from YouTube/Spotify):

| File | Used when |
|------|-----------|
| `public/music/sad-bg.mp3` | Track A — set `USE_CUSTOM_BGM = true` in `client/ambientMusic.ts` |
| `public/music/sad-bg2.mp3` | Track B — set `USE_CUSTOM_BGM_B = true` in `client/ambientMusic.ts` |

Then rebuild: `npm run build && npm start`

The game loops your files at a reduced level and ducks them under gunshots and scares.

Do **not** commit copyrighted audio unless your team owns the license.