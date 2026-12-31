# Optional SFX samples

Gameplay audio is **procedural** by default (`client/audio/sfx.ts`). You can add CC0 samples here. To use one, add the file and register its path in `FILE_SAMPLES` in `client/audio/sfx.ts` (nothing is registered by default, so no requests are made); registered samples play instead of the synth:

| File | `play()` name |
|------|----------------|
| `card.webm` | keycard pickup |
| `door.webm` | door / floor travel |
| `pickup.webm` | generic pickup |

**Freesound:** search with license filter **CC0**, convert to WebM/OGG, and list sources in `public/assets/LICENSE.txt`.

Supported formats depend on the browser (WebM Opus is a safe default).