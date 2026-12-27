# Character models (GLB)

Bundled defaults (Khronos glTF Sample Models):

| File | Use | License |
|------|-----|---------|
| `player.glb` | Teammates + local third-person body | [Khronos glTF Sample Models](https://github.com/KhronosGroup/glTF-Sample-Models) — see `public/assets/LICENSE.txt` |
| `zombie.glb` | Zombies (tinted per kind) | same |

Replace with **CC0** packs for a more on-theme look (same filenames):

1. **Quaternius** — [Ultimate Animated Characters](https://quaternius.com/packs/ultimateanimatedcharacters.html) or zombie/monster packs (CC0). Export GLB with walk/run/death clips.
2. **Kenney** — [Animated Characters](https://kenney.nl/assets/animated-characters-1) (CC0).
3. **Mixamo** — not CC0; only use if you accept Adobe’s terms and keep attribution off shipped builds.

Drop-in: overwrite `player.glb` and `zombie.glb` here, then refresh. If a file is missing or fails to load, the game uses blocky procedural meshes (`client/zombieMesh.ts` / box mates in `client/characters.ts`).