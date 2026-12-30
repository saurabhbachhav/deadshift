# Deadshift — how players see it vs how it works

> The home page (`/`) is now the Game Store; Deadshift is at `/deadshift`. For Ghat Express (the bus free drive at `/bus`) controls, see the README.

## What you see (no “levels”)

- **Deadshift** — a haunted office building, not an RPG level ladder.
- Each match **shuffles horror-themed room names** onto the storeys (Meeting Chamber of Doom, Server Crypt, Helix Sealed Wing, etc.). Everyone in the same room code gets the same shuffle (daily date + room code seed).
- Objectives talk about **rooms / access tokens**, not “Floor 2” or “Level 5”.
- **No difficulty picker** — the baseline is intentionally hard (more zombies, tighter ammo, faster pressure). India’s **daily twist** can make it worse (or slightly adjust ammo/medkits).

## What still exists under the hood (storeys)

The map is still a **fixed 7-storey stack** with stairs and a lift — same collision grid per index `0…6`:

| Index | Role |
|-------|------|
| 0 | Lobby / exit |
| 1–6 | One access token each (except helix also needs the drive on index 4) |
| 6 | Fuse / power relay room (top) |

`cards[]` in the protocol is still **storey indices**, not a free-roam dungeon graph. Themed “rooms” are labels + signage + HUD on top of that layout.

## Changing the theme pool or area

- Theme names: `shared/themes.ts` (`THEME_POOL`, `assignRoomThemes`).
- Helix thriller is always pinned to storey index `4` (`shared/floor5Mystery.ts` → `FLOOR5_INDEX`).
- Building outline: baked OSM in `shared/area-data.json`; config in `shared/area.ts`.

## Not implemented (would be a larger refactor)

- Truly random **connected room graph** (corridors only, no fixed stair stack).
- Picking a subset of 5–7 rooms instead of all six token storeys.
- Per-theme **unique floor plans** (today only labels and accents change; `PLANS[f]` layout is still per index).