# Blender → Deadshift GLB pipeline

Full **GTA 6** fidelity is not possible in a browser co-op horror game. This doc is how to drop **your own** office-realistic characters that load as `player.glb` and `zombie.glb`.

## Target specs

| | Player | Zombie |
|---|--------|--------|
| **Poly budget** | 8k–15k tris | 8k–12k tris |
| **Texture** | 1× 1024×1024 OR 2× 512 atlases | Same |
| **Height** | 1.72 m (eye ~1.6 m) | Same |
| **Rig** | Humanoid, Mixamo-compatible | Same |

## Workflow

1. **Model** in Blender (office shirt/trousers for player; torn clothes for zombie).
2. **Rig** — Rigify or **Mixamo** auto-rig upload.
3. **Animations** (export in same GLB or embed): `idle`, `walk`, `run`, `death` (optional).
4. **Scale** — Apply scale (Ctrl+A) so 1 Blender unit = 1 metre.
5. **Origin** — Feet on ground, character faces **+Y** (game applies π yaw fix).
6. **Export GLB** — glTF 2.0, **+Y up**, include animations, draco optional (test without first).

## Drop-in paths

```
public/models/player.glb   ← teammates + third-person body
public/models/zombie.glb   ← all zombie types (tinted in code)
```

Restart `npm run build && npm start` (or redeploy Render).

## License

Only use assets you own, **CC0**, or Mixamo/Adobe terms. Record in `public/assets/LICENSE.txt`.

## Materials

- **Roughness** 0.55–0.75, **metalness** 0–0.15 for cloth.
- Zombie eyes: emissive red low intensity (engine boosts at night).
- Avoid transparency-heavy hair unless needed (mobile cost).

## QA checklist

- [ ] No T-pose stuck (animation names contain idle/walk/run).
- [ ] Feet not floating (origin at soles).
- [ ] File size under ~5 MB each for office Wi-Fi.