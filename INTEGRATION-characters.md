# GLB characters + third-person — integration (worker C)

## Files

| File | Role |
|------|------|
| `client/characters.ts` | GLTFLoader preload, `MateActor` / GLB zombies, box fallback for mates, `AnimationMixer` walk/run/death |
| `public/models/player.glb`, `zombie.glb` | Default Khronos rigs (replace with CC0 — see `public/models/README.md`) |
| `client/engine.ts` | Hooks below |

## Engine hooks (already wired)

```text
void preloadCharacterModels();                    // constructor
buildMate → buildMateModel + shadow
buildZombie → buildZombieCharacter + shadow
animateMate / animateZombieCharacter              // animate()
buildLocalBody + thirdPerson (KeyV)               // TPP body + camera offset in placeCamera()
viewModel visible when !thirdPerson || aiming     // ADS returns to FPS arms
play("door"|"card"|"pickup")                      // receive() — unchanged; sfx.ts layered + optional files
```

## Merge notes for parallel workers

- **Postprocess (`GfxPost`)**: render path unchanged; characters are regular scene meshes.
- Zombies are GLB-only (`buildZombieCharacter`); no box or billboard zombie paths exist.
- Zombie hit tests: GLB meshes carry `userData.headY`; `isGlbHeadHit` compares the hit height in zombie space.