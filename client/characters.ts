import * as THREE from "three";
import { GLTF, GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/addons/utils/SkeletonUtils.js";
import { ZOMBIES, ZombieKind } from "../shared/game";
import {
  ZombieActor,
  ZombieMats,
  animateZombie,
  buildZombieMesh,
  tagZombieHits,
} from "./zombieMesh";

export const MODEL_PATHS = {
  player: "/models/player.glb",
  zombie: "/models/zombie.glb",
} as const;

export interface MateActor {
  group: THREE.Group;
  legs: THREE.Mesh[];
  arms: THREE.Mesh[];
  label?: THREE.Sprite;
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
  state: "idle" | "walk" | "run" | "death";
}

let playerGltf: GLTF | null = null;
let zombieGltf: GLTF | null = null;
let loadPromise: Promise<void> | null = null;

export function preloadCharacterModels(): Promise<void> {
  if (!loadPromise) {
    const loader = new GLTFLoader();
    const tryLoad = (url: string) =>
      new Promise<GLTF | null>((resolve) => {
        loader.load(url, (g) => resolve(g), undefined, () => resolve(null));
      });
    loadPromise = Promise.all([tryLoad(MODEL_PATHS.player), tryLoad(MODEL_PATHS.zombie)]).then(([p, z]) => {
      playerGltf = p;
      zombieGltf = z;
    });
  }
  return loadPromise;
}

export function modelsLoaded() {
  return { player: !!playerGltf, zombie: !!zombieGltf };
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
  const idle = mk(pickClip(clips, ["idle", "stand"]));
  const walk = mk(pickClip(clips, ["walk", "run", "animation"])) ?? idle;
  const run = mk(pickClip(clips, ["run", "sprint", "jog"])) ?? walk;
  const death = mk(pickClip(clips, ["death", "die", "fall"]));
  idle?.play();
  return { mixer, idle, walk, run, death, state: "idle" };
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
  const greens: Record<ZombieKind, number> = {
    intern: 0x6d8a5c,
    runner: 0x8a9660,
    stalker: 0xc8c2b8,
  };
  tintSkinned(group, greens[kind], kind === "stalker" ? 0.25 : 0.55);
  if (kind === "stalker") group.scale.multiplyScalar(1.15);
}

function normalizeHumanScale(group: THREE.Group, targetHeight = 1.75) {
  const box = new THREE.Box3().setFromObject(group);
  const h = box.max.y - box.min.y;
  if (h > 0.01) group.scale.multiplyScalar(targetHeight / h);
  const box2 = new THREE.Box3().setFromObject(group);
  group.position.y -= box2.min.y;
}

function tagGlbZombieHits(group: THREE.Group, zombieId: number) {
  group.updateMatrixWorld(true);
  const headY = 1.35;
  group.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const py = new THREE.Vector3();
    o.getWorldPosition(py);
    const local = group.worldToLocal(py.clone());
    o.userData = { zombie: zombieId, head: local.y >= headY };
  });
}

export function buildMate(name: string, color: string): MateActor {
  const group = new THREE.Group();
  let legs: THREE.Mesh[] = [];
  let arms: THREE.Mesh[] = [];
  let glb: GlbAnim | undefined;

  if (playerGltf) {
    const root = cloneSkinned(playerGltf.scene) as THREE.Group;
    normalizeHumanScale(root);
    tintSkinned(root, new THREE.Color(color).getHex(), 0.35);
    root.rotation.y = Math.PI;
    group.add(root);
    glb = setupMixer(root, playerGltf);
  } else {
    const built = buildBoxMate(group, color);
    legs = built.legs;
    arms = built.arms;
  }

  const label = nameTag(name, color);
  group.add(label);
  return { group, legs, arms, label, tx: 0, tz: 0, tyaw: 0, glb };
}

/** Local player body (third-person); no name tag. */
export function buildLocalBody(color: string): MateActor {
  const a = buildMate("", color);
  a.label?.removeFromParent();
  a.label = undefined;
  return a;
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

export function buildZombieCharacter(mats: ZombieMats, kind: ZombieKind, id: number): ZombieActor {
  if (zombieGltf) {
    const group = new THREE.Group();
    const root = cloneSkinned(zombieGltf.scene) as THREE.Group;
    normalizeHumanScale(root, 1.65);
    zombieTint(root, kind);
    root.rotation.y = Math.PI;
    group.add(root);
    group.scale.multiplyScalar(ZOMBIES[kind].scale);
    const glb = setupMixer(root, zombieGltf);
    const actor: ZombieActor & { glb?: GlbAnim } = {
      group,
      legs: [],
      arms: [],
      torso: root as unknown as THREE.Mesh,
      headMeshes: [],
      id,
      kind,
      shamble: id * 0.37,
      speedWobble: 0.85 + (id % 7) * 0.04,
      tx: 0,
      tz: 0,
      tyaw: 0,
      glb,
    };
    tagGlbZombieHits(group, id);
    return actor;
  }
  const actor = buildZombieMesh(mats, kind, id);
  tagZombieHits(actor, id);
  return actor;
}

function setGlbState(glb: GlbAnim, next: GlbAnim["state"], speed = 1) {
  if (glb.state === next) return;
  const table: Record<GlbAnim["state"], THREE.AnimationAction | null> = {
    idle: glb.idle,
    walk: glb.walk,
    run: glb.run,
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
    setGlbState(a.glb, next, sprinting ? 1.15 : 1);
    a.glb.mixer.update(dt);
    return;
  }
  const swing = moving ? Math.sin(now * 0.009 + a.group.id) : 0;
  a.legs[0].rotation.x = swing * 0.55;
  a.legs[1].rotation.x = -swing * 0.55;
}

type ZombieWithGlb = ZombieActor & { glb?: GlbAnim };

export function animateZombieCharacter(a: ZombieWithGlb, moving: boolean, now: number, dt: number) {
  if (a.glb) {
    if (a.glb.state !== "death") setGlbState(a.glb, moving ? "walk" : "idle", moving ? 0.85 + (a.id % 5) * 0.03 : 1);
    a.glb.mixer.update(dt);
    if (moving) a.group.position.y = Math.max(0, Math.sin(now * 0.004 + a.shamble) * 0.03);
    return;
  }
  animateZombie(a, moving, now, dt);
}

export function playMateDeath(a: MateActor) {
  if (!a.glb?.death) return;
  setGlbState(a.glb, "death", 1);
}

export function playZombieDeath(a: ZombieWithGlb) {
  if (!a.glb?.death) return;
  setGlbState(a.glb, "death", 1);
}

export function disposeCharacterActor(a: { group: THREE.Group; label?: THREE.Sprite; glb?: GlbAnim }) {
  const g = (a as MateActor).glb;
  g?.mixer.stopAllAction();
  a.label?.material.map?.dispose();
  a.label?.material.dispose();
  a.group.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.geometry.dispose();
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
  sprite.position.y = 2.2;
  return sprite;
}