import * as THREE from "three";
import { ZOMBIES, ZombieKind } from "../shared/game";
import type { ZombieActor } from "./zombieMesh";

export const ZOMBIE_TEXTURE_URL = "/textures/zombie-office-ghost.jpg";

const HEIGHT = 1.8;
const WIDTH = HEIGHT * 0.55;

let sharedTexture: THREE.Texture | null = null;
let loadPromise: Promise<THREE.Texture> | null = null;

const KIND: Record<ZombieKind, { scale: number; tint: number; emissive: number }> = {
  intern: { scale: 1, tint: 0xffffff, emissive: 0xaa1808 },
  runner: { scale: 0.88, tint: 0xd8c8b0, emissive: 0xcc2208 },
  stalker: { scale: 1.22, tint: 0x909090, emissive: 0xff3311 },
};

export function preloadZombieBillboardTexture(): Promise<void> {
  if (sharedTexture) return Promise.resolve();
  if (!loadPromise) {
    loadPromise = new Promise((resolve, reject) => {
      new THREE.TextureLoader().load(
        ZOMBIE_TEXTURE_URL,
        (tex) => {
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = 4;
          sharedTexture = tex;
          resolve(tex);
        },
        undefined,
        reject,
      );
    });
  }
  return loadPromise.then(() => {});
}

function makeMaterial(kind: ZombieKind): THREE.MeshStandardMaterial {
  const k = KIND[kind];
  if (!sharedTexture) {
    return new THREE.MeshStandardMaterial({ color: 0x4a5842, transparent: true, roughness: 0.92 });
  }
  return new THREE.MeshStandardMaterial({
    map: sharedTexture,
    color: new THREE.Color(k.tint),
    transparent: true,
    opacity: 1,
    roughness: 0.88,
    metalness: 0,
    emissive: new THREE.Color(k.emissive),
    emissiveIntensity: 0,
    alphaTest: 0.08,
    side: THREE.DoubleSide,
    depthWrite: true,
  });
}

/** Two crossed quads — reads well from any horizontal viewing angle. */
export function buildZombieBillboard(kind: ZombieKind, id: number): ZombieActor {
  const group = new THREE.Group();
  group.frustumCulled = false;
  const mat = makeMaterial(kind);
  const geo = new THREE.PlaneGeometry(WIDTH, HEIGHT);
  geo.translate(0, HEIGHT / 2, 0);
  for (const rotY of [0, Math.PI / 2]) {
    const plane = new THREE.Mesh(geo.clone(), mat);
    plane.rotation.y = rotY;
    plane.castShadow = true;
    group.add(plane);
  }
  const base = ZOMBIES[kind].scale * KIND[kind].scale;
  group.scale.setScalar(base);
  group.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.userData = { zombie: id, billboardPlane: true };
  });

  const placeholder = group.children[0] as THREE.Mesh;
  return {
    group,
    legs: [],
    arms: [],
    torso: placeholder,
    headMeshes: [placeholder],
    id,
    kind,
    shamble: id * 0.37,
    speedWobble: 0.85 + (id % 7) * 0.04,
    tx: 0,
    tz: 0,
    tyaw: 0,
    billboard: true,
  };
}

export function applyBillboardVisualState(group: THREE.Group, kind: ZombieKind, state: "dormant" | "alert" | "hunt") {
  const ghost = state === "dormant";
  const alert = state === "alert";
  const hunt = state === "hunt";
  const k = KIND[kind];
  group.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !o.material) return;
    const m = o.material as THREE.MeshStandardMaterial;
    if (!m.map) return;
    m.transparent = true;
    m.opacity = ghost ? 0.48 : alert ? 0.72 : 1;
    m.depthWrite = !ghost;
    m.emissiveIntensity = hunt ? 0.55 : alert ? 0.22 : 0.06;
    m.emissive.set(k.emissive);
    m.color.set(k.tint);
    m.needsUpdate = true;
  });
}

export function faceBillboardToCamera(group: THREE.Group, camX: number, camZ: number) {
  group.rotation.y = Math.atan2(camX - group.position.x, camZ - group.position.z);
}

export function bobBillboard(group: THREE.Group, moving: boolean, now: number, shamble: number) {
  const t = now * 0.0012 + shamble;
  group.position.y = moving ? Math.max(0, Math.sin(t * 2.1) * 0.035) : Math.sin(t * 0.5) * 0.012;
}

/** Head hit zone for crossed-plane zombies (world point → group space). */
export function isBillboardHeadHit(plane: THREE.Object3D, worldPoint: THREE.Vector3): boolean {
  if (!plane.userData.billboardPlane) return false;
  const group = plane.parent;
  if (!group) return false;
  const local = worldPoint.clone();
  group.worldToLocal(local);
  return local.y >= HEIGHT * 0.72;
}