# Background music (optional)

All music is **procedural** (Web Audio, written for this game) — no files are required and none are shipped.

## What plays when

| State | Fun mood | Horror mood |
|-------|----------|-------------|
| Lobby / results | Chill lo-fi loop (80 BPM, Fmaj7–Dm7–Gm7–C7, swung hats, soft keys) | Same chill loop |
| Mission | Upbeat action loop (138 BPM, C–G–Am–F, four-on-the-floor, driving bass, arpeggio lead) | Original sad bed — Track A / B / Auto |
| Win | Short "ta-da" fanfare, then the lobby loop fades back in | Same |
| Loss | Soft "wah-wah-wah-waaah" sting, then the lobby loop | Same |

States crossfade over ~1.5 s. The host's **Room music Off** and each player's **♪ My music** mute silence all of it.

### Horror Track A vs B

- **Track A** — melancholic pads + sparse piano plucks (default).
- **Track B** — darker, lower string-like drones.
- **Auto** — switches between A and B during a long match.

## Use your own licensed tracks

Only use audio you have the **rights** to (not ripped from YouTube/Spotify). Drop any of these into `public/music/`:

| File | Replaces |
|------|----------|
| `lobby.mp3` | Chill lobby loop (looped) |
| `mission.mp3` | Fun-mode mission loop (looped) |
| `win.mp3` | Win fanfare (played once) |
| `lose.mp3` | Loss sting (played once) |
| `sad-bg.mp3` | Horror Track A — also set `USE_CUSTOM_BGM = true` in `client/ambientMusic.ts` |
| `sad-bg2.mp3` | Horror Track B — also set `USE_CUSTOM_BGM_B = true` in `client/ambientMusic.ts` |

`lobby` / `mission` / `win` / `lose` are picked up automatically: the client checks whether the file exists and
falls back to the synth when it doesn't. Then rebuild: `npm run build && npm start`.

Music ducks under gunshots. Do **not** commit copyrighted audio unless your team owns the license.
