# Character models (GLB)

| File | Default | Use |
|------|---------|-----|
| `player.glb` | three.js **Soldier** | You, teammates, third-person body (`V`) |
| `zombie-blender.glb` | Procedural office zombie from `tools/blender/build_zombie.py` | All zombies (first choice) |
| `zombie.glb` | three.js **Xbot** (tinted per zombie type) | Zombie fallback if the Blender model fails |

Zombie load order: `zombie-blender.glb` → `zombie.glb` → reference-art billboard.

Licenses: `public/assets/LICENSE.txt`.

## Rebuild the Blender zombie

```bash
/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
  --python tools/blender/build_zombie.py
```

Writes `public/models/zombie-blender.glb` and `tools/blender/zombie-preview.png`. The model faces +Z in
three.js (−Y in Blender), feet at y = 0, ~1.78 m tall. Clips: `Idle` (dormant / standing), `Walk`
(alert and hunt movement), `Attack` (hunting zombie within reach of a player), `Death`. The eye
material is `ZombieEye` (emissive, brightness follows zombie state).

## Swap for CC0 (optional)

1. [Quaternius — Ultimate Animated Characters](https://quaternius.com/packs/ultimateanimatedcharacters.html) or monster packs (CC0)
2. [Kenney — Animated Characters](https://kenney.nl/assets/animated-characters-1) (CC0)

Export **GLB** with **idle / walk / run** (death optional). Overwrite these two files, keep the same names, restart the server.

If loading fails, the game falls back to blocky procedural meshes and logs once in the browser console.