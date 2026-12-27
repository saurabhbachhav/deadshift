import * as THREE from "three";
import { ZOMBIES, ZombieKind } from "../shared/game";

const box = new THREE.BoxGeometry(1, 1, 1);

function part(parent: THREE.Object3D, mat: THREE.Material, size: number[], pos: number[], rot: number[] = [0, 0, 0]) {
  const mesh = new THREE.Mesh(box, mat);
  mesh.scale.set(size[0], size[1], size[2]);
  mesh.position.set(pos[0], pos[1], pos[2]);
  mesh.rotation.set(rot[0], rot[1], rot[2]);
  parent.add(mesh);
  return mesh;
}

export interface ZombieActor {
  group: THREE.Group;
  legs: THREE.Mesh[];
  arms: THREE.Mesh[];
  torso: THREE.Mesh;
  headMeshes: THREE.Mesh[];
  id: number;
  kind: ZombieKind;
  shamble: number;
  speedWobble: number;
  tx: number;
  tz: number;
  tyaw: number;
  /** Reference-art crossed planes (not GLB). */
  billboard?: boolean;
}

export interface ZombieMats {
  mat: (color: number) => THREE.MeshLambertMaterial;
  eyes: THREE.MeshBasicMaterial;
  blood: THREE.MeshLambertMaterial;
}

const LOOK: Record<ZombieKind, { shirt: number; skin: number; tie: number }> = {
  intern: { shirt: 0x3a4438, skin: 0x4a5842, tie: 0x4a1010 },
  runner: { shirt: 0x5a2818, skin: 0x5a5238, tie: 0x141414 },
  stalker: { shirt: 0x08080a, skin: 0x5a544c, tie: 0x030303 },
};

export function buildZombieMesh(mats: ZombieMats, kind: ZombieKind, id: number): ZombieActor {
  const group = new THREE.Group();
  const { shirt, skin, tie } = LOOK[kind];
  const flesh = mats.mat(skin);
  const cloth = mats.mat(shirt);
  const blood = mats.blood;

  const torso = part(group, cloth, [0.52, 0.72, 0.32], [0.02, 1.08, 0], [0.12, 0, 0]);
  part(group, blood, [0.28, 0.24, 0.03], [0.14, 1.02, 0.16]);
  part(group, mats.mat(tie), [0.07, 0.38, 0.02], [0, 1.22, 0.16]);
  part(group, mats.mat(0x1a1f24), [0.5, 0.22, 0.3], [0, 0.78, 0]);

  const headMeshes: THREE.Mesh[] = [
    part(group, flesh, [0.34, 0.38, 0.34], [0.04, 1.66, 0.02]),
    part(group, mats.mat(0x1c1510), [0.36, 0.11, 0.36], [0.04, 1.84, 0]),
    part(group, blood, [0.14, 0.05, 0.02], [0.04, 1.58, 0.2]),
    part(group, mats.eyes, [0.055, 0.035, 0.02], [-0.06, 1.7, 0.2]),
    part(group, mats.eyes, [0.055, 0.035, 0.02], [0.14, 1.7, 0.2]),
  ];
  const legs = [-0.15, 0.15].map((x) => part(group, mats.mat(0x1a2028), [0.19, 0.78, 0.24], [x, 0.39, 0.02]));
  const arms = [-0.36, 0.36].map((x) => part(group, flesh, [0.12, 0.11, 0.72], [x, 1.28, 0.38], [0.55, 0, x > 0 ? -0.15 : 0.15]));

  if (kind === "runner") {
    group.scale.set(0.94, 1.02, 0.94);
    torso.rotation.x = 0.22;
  }
  if (kind === "stalker") {
    part(group, mats.mat(0x0a0a0c), [0.64, 0.85, 0.38], [0, 0.64, 0]);
    part(group, mats.mat(0x0a0a0c), [0.66, 0.07, 0.66], [0.04, 1.88, 0.04]);
    headMeshes.push(part(group, mats.mat(0x030303), [0.38, 0.38, 0.38], [0.04, 1.66, 0.02]));
    group.scale.set(1.12, 1.42, 1.12);
  }

  group.scale.multiplyScalar(ZOMBIES[kind].scale);
  group.userData.shamble = id * 0.37;

  return {
    group,
    legs,
    arms,
    torso,
    headMeshes,
    id,
    kind,
    shamble: id * 0.37,
    speedWobble: 0.85 + (id % 7) * 0.04,
    tx: 0,
    tz: 0,
    tyaw: 0,
  };
}

export function tagZombieHits(actor: ZombieActor, zombieId: number) {
  actor.group.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.userData = { zombie: zombieId, head: actor.headMeshes.includes(o) };
  });
}

/** Shambling gait — uneven limbs and slight lurch. */
export function animateZombie(a: ZombieActor, moving: boolean, now: number, dt: number) {
  const w = a.speedWobble;
  const t = now * 0.0011 * w + a.shamble;
  const slow = moving ? Math.sin(t) : Math.sin(t * 0.4) * 0.15;
  const fast = moving ? Math.sin(t * 2.3 + 0.5) * 0.35 : 0;
  a.legs[0].rotation.x = slow * 0.65 + fast;
  a.legs[1].rotation.x = -slow * 0.65 - fast;
  a.arms[0].rotation.x = -0.35 + slow * 0.3 + Math.sin(t * 1.7) * 0.12;
  a.arms[1].rotation.x = -0.35 - slow * 0.3 - Math.sin(t * 1.9) * 0.12;
  a.torso.rotation.x = 0.1 + Math.sin(t * 0.8) * 0.04;
  a.group.rotation.z = Math.sin(t * 0.9) * (moving ? 0.06 : 0.03);
  a.group.position.y = Math.max(0, Math.sin(t * 2.1) * (moving ? 0.04 : 0.01));
  if (moving) {
    const lurch = Math.sin(t * 3.1) * 0.012;
    a.group.position.x += lurch * dt * 8;
  }
}