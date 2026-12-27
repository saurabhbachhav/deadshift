import * as THREE from "three";
import { GLTF, GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/addons/utils/SkeletonUtils.js";
import { ZOMBIES, ZombieKind, ZombieState } from "../shared/game";

/** Inner model faces +Z; gameplay yaw faces −Z at rotation 0. */
const MODEL_YAW_OFFSET = Math.PI;

export const MODEL_PATHS = {
  player: "/models/player.glb",
  zombiePro: "/models/zombie-pro.glb",
  zombieBlender: "/models/zombie-blender.glb",
  zombie: "/models/zombie.glb",
} as const;

type ZombieModel = "pro" | "blender" | "xbot";

/** Group-local height above which a hit counts as a headshot (hunched poses). */
const HEAD_Y: Record<ZombieModel, number> = { pro: 1.42, blender: 1.5, xbot: 1.45 };

/** zombie-pro clips are in place; ground speed (m/s at 1.8 m, timeScale 1) measured from foot sweep in Blender. */
const PRO_WALK_SPEED = 0.5;
const PRO_RUN_SPEED = 2.3;

export interface MateActor {
  group: THREE.Group;
  legs: THREE.Mesh[];
  arms: THREE.Mesh[];
  label?: THREE.Sprite;
  tx: number;
  tz: number;
  tyaw: number;
  glb?: GlbAnim;
  glbMode: boolean;
}

/** Rigged GLB zombie. The model is attached as soon as a zombie GLB is loaded. */
export interface ZombieActor {
  group: THREE.Group;
  id: number;
  kind: ZombieKind;
  tx: number;
  tz: number;
  tyaw: number;
  glb?: GlbAnim;
}

interface GlbAnim {
  mixer: THREE.AnimationMixer;
  idle: THREE.AnimationAction | null;
  walk: THREE.AnimationAction | null;
  run: THREE.AnimationAction | null;
  death: THREE.AnimationAction | null;
  attack?: THREE.AnimationAction | null;
  state: "idle" | "walk" | "run" | "attack" | "death";
  model?: ZombieModel;
}

let playerGltf: GLTF | null = null;
let zombieGltf: GLTF | null = null;
let zombieBlenderGltf: GLTF | null = null;
let zombieProGltf: GLTF | null = null;
let loadPromise: Promise<void> | null = null;
let loadWarned = false;

export function preloadCharacterModels(): Promise<void> {
  if (!loadPromise) {
    const loader = new GLTFLoader();
    const tryLoad = (url: string) =>
      new Promise<GLTF | null>((resolve) => {
        loader.load(
          url,
          (g) => resolve(g),
          undefined,
          () => resolve(null),
        );
      });
    loadPromise = Promise.all([
      tryLoad(MODEL_PATHS.player),
      tryLoad(MODEL_PATHS.zombiePro),
      tryLoad(MODEL_PATHS.zombieBlender),
      tryLoad(MODEL_PATHS.zombie),
    ]).then(([p, zp, zb, z]) => {
      playerGltf = p;
      zombieProGltf = zp;
      zombieBlenderGltf = zb;
      zombieGltf = z;
      if (!p && !loadWarned) {
        loadWarned = true;
        console.warn("[Deadshift] Player model load failed; using procedural meshes until GLB is available.");
      }
      if (!zp) console.warn("[Deadshift] zombie-pro.glb failed to load; falling back to the next zombie model.");
      if (!zp && !zb && !z) console.error("[Deadshift] No zombie model could be loaded.");
    });
  }
  return loadPromise;
}

function pickZombieModel(): { gltf: GLTF; model: ZombieModel } | null {
  if (zombieProGltf) return { gltf: zombieProGltf, model: "pro" };
  if (zombieBlenderGltf) return { gltf: zombieBlenderGltf, model: "blender" };
  if (zombieGltf) return { gltf: zombieGltf, model: "xbot" };
  return null;
}

export function modelsLoaded() {
  return { player: !!playerGltf, zombie: !!pickZombieModel() };
}

function pickClip(clips: THREE.AnimationClip[], hints: string[]) {
  const lower = (s: string) => s.toLowerCase();
  for (const h of hints) {
    const hit = clips.find((c) => lower(c.name).includes(lower(h)));
    if (hit) return hit;
  }
  return clips[0] ?? null;
}

function setupMixer(root: THREE.Object3D, gltf: GLTF): GlbAnim {
  const mixer = new THREE.AnimationMixer(root);
  const clips = gltf.animations;
  const mk = (clip: THREE.AnimationClip | null) => (clip ? mixer.clipAction(clip) : null);
  const idle = mk(pickClip(clips, ["idle", "stand", "tpose", "pose"]));
  const walk = mk(pickClip(clips, ["walk", "walking", "slow", "move"])) ?? idle;
  const run = mk(pickClip(clips, ["run", "sprint", "jog", "fast"])) ?? walk;
  const death = mk(pickClip(clips, ["death", "die", "dying", "fall", "collapse"]));
  idle?.play();
  return { mixer, idle, walk, run, death, state: "idle" };
}

function prepareSkinned(group: THREE.Object3D) {
  group.traverse((o) => {
    if (!(o instanceof THREE.SkinnedMesh || o instanceof THREE.Mesh)) return;
    o.castShadow = true;
    o.receiveShadow = true;
    if (o instanceof THREE.SkinnedMesh) o.frustumCulled = false;
  });
}

/** PBR touch-up for Soldier/Xbot GLBs — keeps Mixamo defaults readable at night. */
function polishHumanMaterials(group: THREE.Object3D, zombie = false) {
  group.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const name = o.name.toLowerCase();
    const mats = [o.material].flat();
    for (const m of mats) {
      if (!(m instanceof THREE.MeshStandardMaterial)) continue;
      m.roughness = THREE.MathUtils.clamp(m.roughness + (zombie ? 0.12 : 0.08), 0.52, 0.92);
      m.metalness = Math.min(m.metalness, zombie ? 0.08 : 0.14);
      if (zombie && (name.includes("eye") || name.includes("pupil") || name.includes("iris"))) {
        m.emissive = new THREE.Color(0xaa1808);
        m.emissiveIntensity = 0.38;
        m.color.multiplyScalar(0.28);
      }
    }
  });
}

function tintSkinned(group: THREE.Object3D, hex: number, strength = 0.45) {
  const tint = new THREE.Color(hex);
  group.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const mats = [o.material].flat();
    for (const m of mats) {
      if (!(m instanceof THREE.MeshStandardMaterial || m instanceof THREE.MeshLambertMaterial)) continue;
      const c = m.color.clone();
      c.lerp(tint, strength);
      m.color.copy(c);
    }
  });
}

function zombieTint(group: THREE.Object3D, kind: ZombieKind) {
  const palette: Record<ZombieKind, { color: number; strength: number; emissive: number }> = {
    intern: { color: 0x3d4a34, strength: 0.58, emissive: 0x0c140a },
    runner: { color: 0x4a3820, strength: 0.55, emissive: 0x180c06 },
    stalker: { color: 0x2a2c28, strength: 0.48, emissive: 0x060608 },
  };
  const p = palette[kind];
  tintSkinned(group, p.color, p.strength);
  polishHumanMaterials(group, true);
  group.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const mats = [o.material].flat();
    for (const m of mats) {
      if (!(m instanceof THREE.MeshStandardMaterial)) continue;
      if (m.emissiveIntensity < 0.4) {
        m.emissive = new THREE.Color(p.emissive);
        m.emissiveIntensity = kind === "stalker" ? 0.14 : 0.08;
      }
    }
  });
  if (kind === "stalker") group.scale.multiplyScalar(1.12);
  if (kind === "runner") group.scale.multiplyScalar(0.96);
}

function normalizeHumanScale(group: THREE.Group, targetHeight = 1.72) {
  const box = new THREE.Box3().setFromObject(group);
  const h = box.max.y - box.min.y;
  if (h > 0.01) group.scale.multiplyScalar(targetHeight / h);
  const box2 = new THREE.Box3().setFromObject(group);
  group.position.y -= box2.min.y;
}

function attachGlbRoot(group: THREE.Group, gltf: GLTF): { root: THREE.Group; glb: GlbAnim } {
  const root = cloneSkinned(gltf.scene) as THREE.Group;
  normalizeHumanScale(root);
  root.rotation.y = MODEL_YAW_OFFSET;
  prepareSkinned(root);
  group.add(root);
  return { root, glb: setupMixer(root, gltf) };
}

const BLENDER_KIND_TINT: Record<ZombieKind, { color: number; strength: number }> = {
  intern: { color: 0xffffff, strength: 0 },
  runner: { color: 0x8a6a48, strength: 0.25 },
  stalker: { color: 0x202022, strength: 0.55 },
};

/** Per-zombie skin/cloth tints so a crowd never looks copy-pasted. */
const VARIATION_TINTS = [0xb8c4a0, 0xd0c4a4, 0xa8b0b4, 0xc4b0a8, 0xffffff];

function isEyeMaterial(m: THREE.Material) {
  return m.name.toLowerCase().includes("eye");
}

/** Fresnel rim added to emissive so silhouettes read in dark corridors; colour is driven per state. */
function addRim(m: THREE.MeshStandardMaterial) {
  const rim = { value: new THREE.Color(0x000000) };
  m.userData.rim = rim;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uRim = rim;
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uRim;")
      .replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\ntotalEmissiveRadiance += uRim * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);",
      );
  };
  m.customProgramCacheKey = () => "deadshift-zombie-rim";
}

/** Skinned GLB zombie (pro, then Blender, then Xbot) added to `group`. Faces +Z, matching server zombie yaw. */
function attachGlbZombie(group: THREE.Group, gltf: GLTF, kind: ZombieKind, id: number, model: ZombieModel): GlbAnim {
  const root = cloneSkinned(gltf.scene) as THREE.Group;
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const mats = [o.material].flat().map((m) => m.clone());
    o.material = mats.length === 1 ? mats[0] : mats;
  });
  if (model !== "xbot") {
    const tint = BLENDER_KIND_TINT[kind];
    const vary = new THREE.Color(VARIATION_TINTS[id % VARIATION_TINTS.length]);
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      for (const m of [o.material].flat()) {
        if (!(m instanceof THREE.MeshStandardMaterial) || isEyeMaterial(m)) continue;
        if (tint.strength > 0) m.color.lerp(new THREE.Color(tint.color), tint.strength);
        m.color.multiply(vary);
      }
    });
  } else {
    normalizeHumanScale(root, 1.8);
    zombieTint(root, kind);
  }
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.castShadow = true;
    o.receiveShadow = true;
    o.frustumCulled = false;
    for (const m of [o.material].flat()) {
      if (!(m instanceof THREE.MeshStandardMaterial)) continue;
      m.userData.baseColor = m.color.clone();
      m.userData.baseEmissive = m.emissiveIntensity;
      if (!isEyeMaterial(m)) addRim(m);
    }
  });
  group.add(root);
  const jitter = 0.94 + (((id * 37) % 13) / 12) * 0.12;
  group.scale.setScalar(ZOMBIES[kind].scale * jitter);
  const headY = HEAD_Y[model];
  root.traverse((o) => {
    if (o instanceof THREE.Mesh) o.userData = { zombie: id, headY };
  });

  const mixer = new THREE.AnimationMixer(root);
  const clips = gltf.animations;
  const exact = (name: string) => clips.find((c) => c.name === name) ?? null;
  const mk = (clip: THREE.AnimationClip | null) => (clip ? mixer.clipAction(clip) : null);
  const idle = mk(exact("Idle") ?? pickClip(clips, ["idle", "stand", "pose"]));
  const walk = mk(exact("Walk") ?? pickClip(clips, ["walk", "move"])) ?? idle;
  const run = model === "pro" ? (mk(exact("Run")) ?? walk) : walk;
  const attack = model === "xbot" ? null : mk(exact("Attack"));
  const death = mk(exact("Death") ?? (model === "xbot" ? pickClip(clips, ["death", "die", "fall"]) : null));
  if (death) {
    death.setLoop(THREE.LoopOnce, 1);
    death.clampWhenFinished = true;
  }
  if (idle) {
    idle.play();
    idle.time = (id * 0.53) % idle.getClip().duration;
  }
  return { mixer, idle, walk, run, attack, death, state: "idle", model };
}

/** Headshot test for skinned zombies: hit point height in the zombie group's local space. */
export function isGlbHeadHit(obj: THREE.Object3D, worldPoint: THREE.Vector3): boolean {
  const headY = obj.userData.headY as number | undefined;
  if (headY === undefined) return false;
  let group: THREE.Object3D | null = obj.parent;
  while (group && !group.userData.zombieGroup) group = group.parent;
  if (!group) return false;
  return group.worldToLocal(worldPoint.clone()).y >= headY;
}

export function buildMate(name: string, color: string): MateActor {
  const group = new THREE.Group();
  let legs: THREE.Mesh[] = [];
  let arms: THREE.Mesh[] = [];
  let glb: GlbAnim | undefined;
  let glbMode = false;

  if (playerGltf) {
    const built = attachGlbRoot(group, playerGltf);
    glb = built.glb;
    tintSkinned(built.root, new THREE.Color(color).getHex(), 0.28);
    polishHumanMaterials(built.root, false);
    glbMode = true;
  } else {
    const built = buildBoxMate(group, color);
    legs = built.legs;
    arms = built.arms;
  }

  const label = name ? nameTag(name, color) : undefined;
  if (label) group.add(label);
  return { group, legs, arms, label, tx: 0, tz: 0, tyaw: 0, glb, glbMode };
}

/** Local player body (third-person); no name tag. */
export function buildLocalBody(color: string): MateActor {
  return buildMate("", color);
}

function buildBoxMate(group: THREE.Group, color: string) {
  const box = new THREE.BoxGeometry(1, 1, 1);
  const part = (mat: THREE.Material, size: number[], pos: number[]) => {
    const mesh = new THREE.Mesh(box, mat);
    mesh.scale.set(size[0], size[1], size[2]);
    mesh.position.set(pos[0], pos[1], pos[2]);
    group.add(mesh);
    return mesh;
  };
  const vest = new THREE.MeshLambertMaterial({ color });
  const skin = new THREE.MeshLambertMaterial({ color: 0xc68e68 });
  part(new THREE.MeshLambertMaterial({ color: 0xd9dde2 }), [0.52, 0.68, 0.28], [0, 1.1, 0]);
  part(vest, [0.56, 0.5, 0.33], [0, 1.14, 0]);
  part(skin, [0.32, 0.35, 0.32], [0, 1.65, 0]);
  part(new THREE.MeshLambertMaterial({ color: 0x211a15 }), [0.34, 0.12, 0.34], [0, 1.82, -0.01]);
  const legs = [-0.14, 0.14].map((x) => part(new THREE.MeshLambertMaterial({ color: 0x2a3342 }), [0.2, 0.76, 0.22], [x, 0.38, 0]));
  const arms = [-0.2, 0.26].map((x) => part(skin, [0.12, 0.12, 0.5], [x, 1.26, 0.3]));
  part(new THREE.MeshLambertMaterial({ color: 0x20242b }), [0.07, 0.1, 0.5], [0.12, 1.3, 0.62]);
  return { legs, arms };
}

const GHOST_TINT = new THREE.Color(0x9fb2bc);
const STATE_LOOK: Record<ZombieState, { opacity: number; ghost: number; rim: number; eyes: number }> = {
  dormant: { opacity: 0.62, ghost: 0.55, rim: 0x2e4c58, eyes: 0.25 },
  alert: { opacity: 0.86, ghost: 0.22, rim: 0x4a1410, eyes: 0.6 },
  hunt: { opacity: 1, ghost: 0, rim: 0x3a0c08, eyes: 1 },
};

/** Dormant/alert zombies are a translucent, desaturated version of the same 3D model. */
export function applyZombieVisualState(group: THREE.Group, state: ZombieState) {
  group.visible = true;
  group.userData.wantState = state;
  if (group.userData.visState === state) return;
  const look = STATE_LOOK[state];
  let applied = false;
  group.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o.userData.zombie === undefined) return;
    for (const m of [o.material].flat()) {
      if (!(m instanceof THREE.MeshStandardMaterial)) continue;
      applied = true;
      const transparent = look.opacity < 1;
      if (m.transparent !== transparent) m.needsUpdate = true;
      m.transparent = transparent;
      m.opacity = look.opacity;
      if (isEyeMaterial(m)) {
        m.emissiveIntensity = (m.userData.baseEmissive ?? 1) * look.eyes;
        continue;
      }
      if (m.userData.baseColor) m.color.copy(m.userData.baseColor).lerp(GHOST_TINT, look.ghost);
      m.userData.rim?.value.setHex(look.rim);
    }
  });
  if (applied) group.userData.visState = state;
}

export function buildZombieCharacter(kind: ZombieKind, id: number): ZombieActor {
  const group = new THREE.Group();
  group.userData.zombieGroup = true;
  group.userData.glbShared = true;
  const actor: ZombieActor = { group, id, kind, tx: 0, tz: 0, tyaw: 0 };
  const attach = () => {
    const picked = pickZombieModel();
    if (!picked || actor.glb || group.userData.disposed) return;
    actor.glb = attachGlbZombie(group, picked.gltf, kind, id, picked.model);
    if (group.userData.wantState) applyZombieVisualState(group, group.userData.wantState);
  };
  if (pickZombieModel()) attach();
  else void preloadCharacterModels().then(attach);
  return actor;
}

function setGlbState(glb: GlbAnim, next: GlbAnim["state"], speed = 1) {
  if (glb.state === next) return;
  const table: Record<GlbAnim["state"], THREE.AnimationAction | null> = {
    idle: glb.idle,
    walk: glb.walk,
    run: glb.run,
    attack: glb.attack ?? null,
    death: glb.death,
  };
  const prev = table[glb.state];
  const action = table[next];
  prev?.fadeOut(0.15);
  if (action) {
    action.reset().setEffectiveTimeScale(speed).setEffectiveWeight(1).fadeIn(0.15).play();
  }
  glb.state = next;
}

export function animateMate(a: MateActor, moving: boolean, sprinting: boolean, dt: number, now: number) {
  if (a.glb) {
    if (a.glb.state === "death") {
      a.glb.mixer.update(dt);
      return;
    }
    const next: GlbAnim["state"] = !moving ? "idle" : sprinting ? "run" : "walk";
    setGlbState(a.glb, next, sprinting ? 1.12 : 1);
    a.glb.mixer.update(dt);
    return;
  }
  const swing = moving ? Math.sin(now * 0.009 + a.group.id) : 0;
  if (a.legs[0]) a.legs[0].rotation.x = swing * 0.55;
  if (a.legs[1]) a.legs[1].rotation.x = -swing * 0.55;
}

/** Same reach the server uses before a hunting zombie hurts a player. */
export function zombieReach(kind: ZombieKind) {
  return 1.1 + ZOMBIES[kind].scale * 0.3;
}

/** dormant: idle, or a slow shamble while roaming; alert: idle while turning; hunt: walk/attack. */
export function animateZombieCharacter(
  a: ZombieActor,
  moving: boolean,
  dt: number,
  state: ZombieState = "hunt",
  inReach = false,
) {
  if (!a.glb) return;
  if (a.glb.state !== "death") {
    const stats = ZOMBIES[a.kind];
    const pro = a.glb.model === "pro";
    const attacking = state === "hunt" && inReach && !!a.glb.attack;
    const walking = state !== "alert" && moving;
    const running = walking && state === "hunt" && pro;
    const next: GlbAnim["state"] = attacking ? "attack" : running ? "run" : walking ? "walk" : "idle";
    const vary = 0.9 + (a.id % 5) * 0.04;
    let speed = 1;
    if (attacking) speed = (a.glb.attack!.getClip().duration * 1000) / stats.every;
    else if (running) speed = THREE.MathUtils.clamp(stats.speed / (PRO_RUN_SPEED * stats.scale), 0.7, 2.2) * vary;
    else if (walking && pro) {
      // Only dormant zombies walk here; 0.28 is the server's dormant roam factor.
      speed = THREE.MathUtils.clamp((stats.speed * 0.28) / (PRO_WALK_SPEED * stats.scale), 0.6, 2) * vary;
    } else if (walking) {
      speed = (state === "hunt" ? THREE.MathUtils.clamp(stats.speed / 1.3, 0.6, 2.4) : 0.6) * vary;
    }
    setGlbState(a.glb, next, speed);
  }
  a.glb.mixer.update(dt);
  a.group.position.y = 0;
}

export function playMateDeath(a: MateActor) {
  if (!a.glb?.death) return;
  setGlbState(a.glb, "death", 1);
}

export function playZombieDeath(a: ZombieActor) {
  if (!a.glb?.death) return;
  setGlbState(a.glb, "death", 1);
}

export function disposeCharacterActor(a: { group: THREE.Group; label?: THREE.Sprite; glb?: GlbAnim }) {
  a.group.userData.disposed = true;
  a.glb?.mixer.stopAllAction();
  a.label?.material.map?.dispose();
  a.label?.material.dispose();
  const sharedGeometry = !!a.group.userData.glbShared;
  a.group.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      if (!sharedGeometry) o.geometry.dispose();
      const mats = [o.material].flat();
      for (const m of mats) m.dispose();
    }
  });
}

function nameTag(name: string, color: string) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 64;
  const g = c.getContext("2d")!;
  g.font = "bold 34px sans-serif";
  g.textAlign = "center";
  g.lineWidth = 7;
  g.strokeStyle = "#000";
  g.fillStyle = color;
  g.strokeText(name, 128, 44, 250);
  g.fillText(name, 128, 44, 250);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: false, fog: false }));
  sprite.scale.set(1.5, 0.375, 1);
  sprite.position.y = 2.05;
  return sprite;
}