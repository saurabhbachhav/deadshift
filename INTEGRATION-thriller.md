# Thriller layer — integration guide

Self-contained modules (no edits required to use them in UI copy only):

| File | Purpose |
|------|---------|
| `shared/thriller.ts` | `storyPhase`, `hudObjective`, `hudWhisper`, `resultsCopy`, `canRestorePower`, lobby briefing |
| `shared/floor5Mystery.ts` | Floor 5 lore, `HELIX_ARTIFACT_KIND`, clues, `beatsToFire`, `fuseDeniedMessage` |
| `client/storyBeats.ts` | `StoryBeats` class — subtitles + scare hooks from snapshots |

## Story (player-facing)

HQ sealed **Helix Analytics** on **floor 5**. Night analyst **Priya** is still trapped. The squad must:

1. Collect all keycards (existing `CARDS` flow).
2. **Find the encrypted Helix drive on floor 5** (new pickup).
3. Only then restore power at the fuse box (`canRestorePower`).
4. Lift down and escape together — fantasy: **you saved Priya and the building**.

The **Caretaker** stalker (`stalker` zombie) is ex-Helix security; bias spawns toward `FLOOR5_INDEX` when story tension is high.

---

## Server (`server/room.ts`)

### State fields (add to `Room`)

```ts
hasFloor5Artifact = false;
floor5Entered = false;
clueFound = new Set<ClueId>();
storyFired = new Set<StoryBeatId>();
```

Reset in `start()` alongside `cards` / `power`.

### MacGuffin item

1. In `shared/game.ts`: extend `ItemKind` with `"drive"` (or import `HELIX_ARTIFACT_KIND` from `floor5Mystery`).
2. In `stock()`: on `f === FLOOR5_INDEX`, lay one `drive` item at a validated `SPOTS[f]` cell (not on the keycard cell).
3. In `use()` when `item.kind === "drive"`: set `hasFloor5Artifact = true`, broadcast optional `{ t: "story", beat: "artifact_pickup" }`, fire `ambush` on floor 5.

### Floor 5 visit

In `move()` or `travel()`: if `p.f === FLOOR5_INDEX` and `p.status === "up"`, set `floor5Entered = true`.

### Fuse box gate

Replace fuse condition:

```ts
// before
if (this.power || this.cards.size < CARDS) return;

// after
import { canRestorePower, fuseDeniedMessage } from "../shared/thriller"; // or floor5Mystery
if (!canRestorePower({ cards: [...this.cards], hasFloor5Artifact: this.hasFloor5Artifact, power: this.power })) {
  if (this.cards.size >= CARDS && !this.hasFloor5Artifact) {
    p.send({ t: "error", message: "The fuse box needs the Helix drive from floor five first." });
  }
  return;
}
```

Use `fuseDeniedMessage()` only if you prefer the longer in-world line (trim for API safety rules — current message above is preferred).

### Snapshot (`sendSnapshot`)

Extend `Snapshot` in `shared/game.ts`:

```ts
storyPhase: StoryPhase;
hasFloor5Artifact: boolean;
floor5Entered: boolean;
clueFound: ClueId[];
```

Compute with `storyPhase({ phase, result, timer, cards, power, hasFloor5Artifact, floor5Entered, players })`.

Optional: each tick, merge `cluesUnlocked` / `beatsToFire` server-side and `broadcast({ t: "story", clue?, beat? })` so all clients stay in sync.

### Stalker

In `pressure()` when spawning stalker: if `floor5Entered && !hasFloor5Artifact`, prefer `hiddenSpot(FLOOR5_INDEX)` before random floor.

### Player-facing errors

Already plain in fuse hint. Never expose `HELIX_ARTIFACT_ID` in exceptions.

---

## Client HUD (`client/ui.tsx`)

1. Import `hudObjective`, `hudWhisper`, `resultsCopy`, `LOBBY_BRIEFING` from `shared/thriller`.
2. Lobby: add `<ul>` from `LOBBY_BRIEFING` under "The job" (or replace bullet 2 with drive + Priya).
3. In-game objective: prefer `hudObjective(thrillerState)` when `snap.storyPhase` is wired; until then pass `hasFloor5Artifact` from snap.
4. Subtitle strip: show `hudWhisper(state)` or lines from `StoryBeats`.
5. Results (`Over` screen): `resultsCopy(state)` for headline + detail.

### `findUse` / prompt (`shared/game.ts` + `ui.tsx`)

For `item.kind === "drive"`: prompt `"Take the Helix drive"`.

---

## Client engine (`client/App.tsx` or `engine.ts`)

```ts
const story = useRef(new StoryBeats());
// on snap:
story.current.ingestSnapshot(snap, {
  onSubtitle: (text, speaker, ms) => setStoryLine({ text, speaker, until: Date.now() + (ms ?? 4000) }),
  onSpeak: (text, speaker) => speakStoryLine(text, speaker),
  onScare: (kind) => engineRef.current?.storyScare(kind),
}, { hasFloor5Artifact: snap.hasFloor5Artifact });
```

On match start / leave: `story.current.reset()`.

Wire `client/voice.ts` for `onSpeak` (new `speakStoryLine` with calmer PA voice vs zombie voice).

Wire `client/scares.ts` for `whisper` → short blackout, `stalker` → existing stalker scare.

---

## World dressing (`client/world.ts`) — optional

On floor `FLOOR5_INDEX` only:

- Replace or augment company signage with **Helix Analytics** seal on east wing props.
- Red "SEALED" decals near one corridor (material colour only — no new colliders).

Use `HELIX_WING.brand` from `floor5Mystery.ts`.

---

## Types / tests

- Update `server/room.test.ts`: fuse requires drive when cards full; taking drive sets flag.
- Run `npm run typecheck` after extending `Snapshot` and `ItemKind`.

---

## Google / real building note

Building outline may be real (OSM); **floor 5 interior is fictional**. Do not claim Helix or Priya map to real tenants.