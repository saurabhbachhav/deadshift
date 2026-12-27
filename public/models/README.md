# Character models (GLB)

| File | Default | Use |
|------|---------|-----|
| `player.glb` | three.js **Soldier** | You, teammates, third-person body (`V`) |
| `zombie-pro.glb` | **Thin Zombie** by Rosswet Mobile (CC-BY 3.0), converted by `tools/blender/convert_zombie_pro.py` | All zombies (first choice) |
| `zombie-blender.glb` | Procedural office zombie from `tools/blender/build_zombie.py` | Zombie fallback if the pro model fails |
| `zombie.glb` | three.js **Xbot** (tinted per zombie type) | Last zombie fallback |

Zombie load order: `zombie-pro.glb` → `zombie-blender.glb` → `zombie.glb`. Zombies are always a rigged,
animated 3D GLB; dormant/alert ghosts are a translucent, desaturated tint on the same model.

Licenses: `public/assets/LICENSE.txt` (`zombie-pro.glb` is CC-BY 3.0 — keep the attribution).

## Rebuild the pro zombie

Download `new_thin_zom.zip` from
[OpenGameArt — Thin Zombie](https://opengameart.org/content/thin-zombie-awake-zombie-asset), unzip it, then:

```bash
/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
  --python tools/blender/convert_zombie_pro.py -- --src /path/to/new_thin_zombie.blend
```

Writes `public/models/zombie-pro.glb` and `tools/blender/zombie-pro-preview.png`. Faces +Z in three.js,
feet at y = 0, 1.8 m tall in rest pose. Clips (24 fps, in place): `Idle`, `Walk` (dormant roaming),
`Shamble`, `Run` (hunting), `Attack`, `Attack2`, `Death`, `Death2`, `Hurt`. Materials: `ZombieProSkin`
(regraded 1024 px texture), `ZombieProEye` (emissive, brightness follows zombie state).

## Rebuild the Blender zombie

```bash
/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
  --python tools/blender/build_zombie.py
```

Writes `public/models/zombie-blender.glb` and `tools/blender/zombie-preview.png`. The model faces +Z in
three.js (−Y in Blender), feet at y = 0, 1.8 m tall in rest pose (hunched in every clip). Clips:
`Idle` (standing / alert turning), `Walk` (dormant roaming and hunt shamble), `Attack` (hunting zombie
within reach of a player), `Death`. Materials: `ZombieBody` (baked colour, roughness and normal
maps), `ZombieEye` (emissive, brightness follows zombie state), `ZombieTeeth`, `ZombieTie`,
`ZombieLanyard`, `ZombieIdCard`.

## Swap for CC0 (optional)

1. [Quaternius — Ultimate Animated Characters](https://quaternius.com/packs/ultimateanimatedcharacters.html) or monster packs (CC0)
2. [Kenney — Animated Characters](https://kenney.nl/assets/animated-characters-1) (CC0)

Export **GLB** with **idle / walk / run** (death optional). Overwrite these two files, keep the same names, restart the server.

If the player model fails to load, teammates fall back to blocky procedural meshes. If
`zombie-blender.glb` fails, zombies use `zombie.glb`; failures are logged in the browser console.