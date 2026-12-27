import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { WeaponId } from "../shared/game";

/** Low-poly stapler-pistol: premium FPS silhouette, reused for floor pickups. */
export interface StaplerGunParts {
  root: THREE.Group;
  slide: THREE.Group;
  mag: THREE.Group;
  muzzle: THREE.Object3D;
  meshes: THREE.Mesh[];
}

const box = new THREE.BoxGeometry(1, 1, 1);

function mesh(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  scale: [number, number, number],
  pos: [number, number, number],
  rot?: [number, number, number],
) {
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(...scale);
  m.position.set(...pos);
  if (rot) m.rotation.set(...rot);
  m.castShadow = false;
  m.receiveShadow = false;
  parent.add(m);
  return m;
}

function vmMat(color: number, emissive = 0x000000, metal = 0.2) {
  return new THREE.MeshStandardMaterial({
    color,
    emissive,
    emissiveIntensity: emissive ? 0.85 : 0,
    metalness: metal,
    roughness: metal > 0.35 ? 0.45 : 0.72,
    fog: false,
  });
}

/** Viewmodel + pickup builder. World copies use full brightness; viewmodel mats are dimmer in ViewModel. */
export function buildStaplerPistol(dimForTorch = false): StaplerGunParts {
  const root = new THREE.Group();
  const meshes: THREE.Mesh[] = [];
  const b = box;
  const dim = dimForTorch ? 0.22 : 1;
  const mul = (c: number) => new THREE.Color(c).multiplyScalar(dim);
  const frame = vmMat(mul(0x1a1d22).getHex(), 0x0a0c10, 0.15);
  const polymer = vmMat(mul(0x252830).getHex(), 0x050608, 0.1);
  const steel = vmMat(mul(0x8a9199).getHex(), 0x222830, 0.75);
  const steelDark = vmMat(mul(0x4d545c).getHex(), 0x101418, 0.82);
  const accent = vmMat(mul(0xd63a2f).getHex(), 0x5c120c, 0.25);
  const accentGlow = vmMat(mul(0xff5a4a).getHex(), 0x8c1810, 0.2);
  const rubber = vmMat(mul(0x14161a).getHex(), 0x020304, 0.05);

  const add = (
    parent: THREE.Object3D,
    mat: THREE.Material,
    s: [number, number, number],
    p: [number, number, number],
    r?: [number, number, number],
  ) => {
    meshes.push(mesh(parent, b, mat, s, p, r));
  };

  // —— Grip & frame ——
  add(root, polymer, [0.052, 0.19, 0.09], [0.018, -0.11, -0.02], [0.12, 0, 0]);
  add(root, frame, [0.048, 0.07, 0.14], [0.016, -0.035, -0.08]);
  add(root, rubber, [0.044, 0.022, 0.075], [0.02, -0.19, -0.03]);

  // Accent staple rail on grip
  add(root, accentGlow, [0.008, 0.12, 0.032], [0.048, -0.08, -0.04]);

  const slide = new THREE.Group();
  slide.position.set(0, 0.018, -0.1);
  root.add(slide);

  add(slide, steelDark, [0.042, 0.055, 0.22], [0, 0.02, -0.12]);
  add(slide, steel, [0.044, 0.042, 0.2], [0, 0.028, -0.11]);
  add(slide, accent, [0.046, 0.012, 0.16], [0, 0.05, -0.1]);
  add(slide, accentGlow, [0.004, 0.008, 0.14], [0.022, 0.054, -0.1]);

  // Barrel & muzzle brake
  add(slide, steel, [0.022, 0.022, 0.14], [0, 0.022, -0.32]);
  add(slide, steelDark, [0.026, 0.026, 0.02], [0, 0.022, -0.4]);

  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.022, -0.42);
  slide.add(muzzle);

  // Iron sights
  add(slide, steel, [0.006, 0.028, 0.01], [0, 0.058, -0.34]);
  add(slide, steelDark, [0.02, 0.012, 0.008], [0, 0.052, -0.2]);

  add(root, frame, [0.05, 0.03, 0.06], [0.015, -0.02, -0.18]);
  add(root, polymer, [0.018, 0.035, 0.04], [0.012, -0.06, -0.14], [0.25, 0, 0]);

  const mag = new THREE.Group();
  mag.position.set(0.01, -0.055, -0.06);
  root.add(mag);
  add(mag, steelDark, [0.034, 0.11, 0.055], [0, -0.045, 0]);
  add(mag, accent, [0.036, 0.006, 0.05], [0, -0.1, 0.002]);

  // Arms (office sleeves + hands)
  const skin = vmMat(mul(0xc68e68).getHex(), 0x201610, 0.05);
  const sleeve = vmMat(mul(0xd9dde2).getHex(), 0x0a0c0e, 0.08);
  add(root, skin, [0.08, 0.09, 0.1], [0.01, -0.08, 0.04]);
  add(root, sleeve, [0.11, 0.11, 0.34], [0.035, -0.12, 0.22], [0.3, 0.05, 0]);
  add(root, skin, [0.06, 0.055, 0.08], [0.015, -0.055, -0.02]);

  return { root, slide, mag, muzzle, meshes };
}

/** Compact mesh for world pickups (right side up). */
export function buildPickupStapler(into: THREE.Group, rotation = 0) {
  const { root } = buildStaplerPistol(false);
  root.rotation.set(0, rotation, Math.PI / 2);
  root.scale.setScalar(1.45);
  root.position.y = 0.09;
  into.add(root);
  return root;
}

// ---- AK-style rifle viewmodel (procedural, metres, barrel along -Z) ----

export type RifleLook = "ak" | "smg" | "shotgun";

export function rifleLookFor(weapon: WeaponId): RifleLook {
  return weapon === "smg" ? "smg" : weapon === "shotgun" ? "shotgun" : "ak";
}

/** Red-dot centre in rifle space; ADS puts this on the camera axis. */
const SIGHT_SCALE = 0.85;
export const RIFLE_SIGHT = new THREE.Vector3(0, 0.077 + 0.037 * SIGHT_SCALE, -0.02 - 0.029 * SIGHT_SCALE);

export interface RifleParts {
  root: THREE.Group;
  mag: THREE.Group;
  bolt: THREE.Group;
  muzzle: THREE.Object3D;
  dot: THREE.MeshBasicMaterial;
  meshes: THREE.Mesh[];
}

const LOOKS: Record<RifleLook, { barrel: number; bore: number; stock: number; mag: "curved" | "straight" | "tube" }> = {
  ak: { barrel: 0.44, bore: 0.0105, stock: 1, mag: "curved" },
  smg: { barrel: 0.2, bore: 0.0105, stock: 0.72, mag: "straight" },
  shotgun: { barrel: 0.5, bore: 0.017, stock: 1, mag: "tube" },
};

function pbr(color: number, metalness: number, roughness: number, glow = 0.03) {
  return new THREE.MeshStandardMaterial({
    color,
    metalness,
    roughness,
    // A faint self-light keeps the silhouette readable in the night levels.
    emissive: new THREE.Color(color).multiplyScalar(glow),
    fog: false,
  });
}

const UP = new THREE.Vector3(0, 1, 0);

export function buildRifle(look: RifleLook = "ak", withHands = true): RifleParts {
  const cfg = LOOKS[look];
  const root = new THREE.Group();
  const meshes: THREE.Mesh[] = [];
  const steel = pbr(0x24262a, 0.85, 0.34);
  const steelDark = pbr(0x111215, 0.8, 0.42);
  const polymer = pbr(0x141518, 0.05, 0.6);
  const grip = pbr(0x141517, 0.02, 0.8);
  const glove = pbr(0x111214, 0, 0.86);
  const pad = pbr(0x26282c, 0.05, 0.7);
  const sleeve = pbr(0x25272a, 0, 0.95);
  const glass = new THREE.MeshStandardMaterial({
    color: 0x4c8f88, metalness: 0.9, roughness: 0.06, transparent: true, opacity: 0.16, depthWrite: false, fog: false,
  });
  const dot = new THREE.MeshBasicMaterial({ color: 0xff2418, toneMapped: false, fog: false });

  const put = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material,
    pos: [number, number, number], rot?: [number, number, number]) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...pos);
    if (rot) m.rotation.set(...rot);
    parent.add(m);
    meshes.push(m);
    return m;
  };
  const block = (parent: THREE.Object3D, mat: THREE.Material, size: [number, number, number],
    pos: [number, number, number], rot?: [number, number, number], bevel = 0.004) =>
    put(parent, new RoundedBoxGeometry(size[0], size[1], size[2], 2, Math.min(bevel, ...size.map((s) => s / 2.2))), mat, pos, rot);
  /** Cylinder along Z (barrels, tubes). */
  const tube = (parent: THREE.Object3D, mat: THREE.Material, r: number, len: number,
    pos: [number, number, number], segs = 16) =>
    put(parent, new THREE.CylinderGeometry(r, r, len, segs), mat, pos, [Math.PI / 2, 0, 0]);
  /** Tapered limb from a to b (radius ra at a, rb at b); capsule ends when round. */
  const limb = (parent: THREE.Object3D, mat: THREE.Material, a: [number, number, number],
    b: [number, number, number], ra: number, rb = ra, round = true) => {
    const va = new THREE.Vector3(...a);
    const vb = new THREE.Vector3(...b);
    const dir = vb.clone().sub(va);
    const len = dir.length();
    const geo = round && ra === rb
      ? new THREE.CapsuleGeometry(ra, Math.max(0.001, len), 4, 10)
      : new THREE.CylinderGeometry(rb, ra, len, 14);
    const m = put(parent, geo, mat, [0, 0, 0]);
    m.position.copy(va).add(vb).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(UP, dir.normalize());
    return m;
  };

  // —— Receiver, dust cover, rail ——
  block(root, steelDark, [0.052, 0.07, 0.32], [0, 0, -0.04]);
  put(root, new THREE.CylinderGeometry(0.026, 0.026, 0.3, 18, 1, false, -Math.PI / 2, Math.PI), steel, [0, 0.034, -0.045], [Math.PI / 2, 0, 0]);
  block(root, steelDark, [0.026, 0.012, 0.17], [0, 0.066, -0.03], undefined, 0.002);
  for (let i = 0; i < 9; i++) block(root, steel, [0.03, 0.006, 0.008], [0, 0.074, 0.045 - i * 0.018], undefined, 0.001);
  for (const z of [0.07, -0.02, -0.15]) {
    for (const x of [-0.027, 0.027]) put(root, new THREE.CylinderGeometry(0.0035, 0.0035, 0.003, 8), steel, [x, -0.02, z], [0, 0, Math.PI / 2]);
  }
  block(root, steel, [0.004, 0.032, 0.13], [-0.0275, 0.004, 0.02], undefined, 0.0015); // side rail plate
  block(root, steelDark, [0.054, 0.012, 0.3], [0, -0.03, -0.04], undefined, 0.003); // lower receiver lip
  // Selector lever on the right
  block(root, steel, [0.004, 0.018, 0.11], [0.028, 0.012, 0.03], [0.06, 0, 0], 0.0015);

  // —— Red-dot box sight ——
  const sight = new THREE.Group();
  sight.position.set(0, 0.077, -0.02);
  sight.scale.setScalar(SIGHT_SCALE);
  root.add(sight);
  block(sight, steelDark, [0.036, 0.014, 0.064], [0, 0.007, 0]);
  block(sight, polymer, [0.008, 0.048, 0.072], [-0.0225, 0.037, 0], undefined, 0.003);
  block(sight, polymer, [0.008, 0.048, 0.072], [0.0225, 0.037, 0], undefined, 0.003);
  block(sight, polymer, [0.053, 0.008, 0.072], [0, 0.0575, 0], undefined, 0.003);
  block(sight, polymer, [0.053, 0.009, 0.072], [0, 0.0175, 0], undefined, 0.002);
  const hood = new THREE.Shape();
  hood.moveTo(-0.03, 0.01); hood.lineTo(0.03, 0.01); hood.lineTo(0.03, 0.064); hood.lineTo(-0.03, 0.064);
  const opening = new THREE.Path();
  opening.moveTo(-0.019, 0.021); opening.lineTo(-0.019, 0.053); opening.lineTo(0.019, 0.053); opening.lineTo(0.019, 0.021);
  hood.holes.push(opening);
  put(sight, new THREE.ExtrudeGeometry(hood, { depth: 0.008, bevelEnabled: false }), steelDark, [0, 0, -0.044]);
  block(sight, steelDark, [0.012, 0.016, 0.02], [0.031, 0.04, 0.008], undefined, 0.002); // brightness turret
  tube(sight, steel, 0.006, 0.014, [0, 0.066, 0.006], 10);
  put(sight, new THREE.PlaneGeometry(0.038, 0.034), glass, [0, 0.037, -0.03]);
  put(sight, new THREE.CircleGeometry(0.0017, 16), dot, [0, 0.037, -0.029]).renderOrder = 2;

  // —— Barrel group: gas tube, handguard, barrel, muzzle device ——
  const front = -0.2;
  const barrelEnd = front - cfg.barrel;
  tube(root, steelDark, cfg.bore, cfg.barrel, [0, 0, front - cfg.barrel / 2]);
  if (look === "shotgun") {
    tube(root, steelDark, 0.014, cfg.barrel * 0.8, [0, -0.032, front - cfg.barrel * 0.4]); // magazine tube
    block(root, polymer, [0.05, 0.045, 0.16], [0, -0.026, -0.33], undefined, 0.012); // pump
    for (let i = 0; i < 6; i++) block(root, grip, [0.054, 0.004, 0.01], [0, -0.026, -0.27 - i * 0.024], undefined, 0.001);
  } else {
    const hg = Math.min(0.2, cfg.barrel * 0.55);
    tube(root, steel, 0.011, hg + 0.04, [0, 0.032, front - (hg + 0.04) / 2]);
    block(root, polymer, [0.044, 0.026, hg - 0.02], [0, 0.035, front - hg / 2 - 0.01], undefined, 0.01);
    block(root, polymer, [0.058, 0.05, hg], [0, -0.008, front - hg / 2], undefined, 0.012);
    for (let i = 0; i < 3; i++) {
      for (const x of [-0.0295, 0.0295]) block(root, grip, [0.002, 0.006, hg * 0.7], [x, -0.012 + i * 0.012, front - hg / 2], undefined, 0.001);
    }
    block(root, steel, [0.062, 0.064, 0.012], [0, 0.006, front - hg - 0.006], undefined, 0.003); // retainer
    block(root, steelDark, [0.03, 0.032, 0.024], [0, 0.026, front - hg - 0.03], undefined, 0.003); // gas block
  }
  if (look !== "smg") {
    block(root, steelDark, [0.026, 0.05, 0.026], [0, 0.018, barrelEnd + 0.06], undefined, 0.003); // front sight block
    block(root, steel, [0.004, 0.022, 0.004], [0, 0.05, barrelEnd + 0.06], undefined, 0.001);
  }
  const brakeLen = look === "shotgun" ? 0.03 : 0.07;
  const brakeR = cfg.bore + 0.0055;
  tube(root, steel, brakeR, brakeLen, [0, 0, barrelEnd - brakeLen / 2]);
  if (look !== "shotgun") {
    for (let i = 0; i < 3; i++) block(root, grip, [0.008, 0.004, 0.012], [0, brakeR - 0.0015, barrelEnd - 0.014 - i * 0.02], undefined, 0.001);
  }
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0, barrelEnd - brakeLen - 0.004);
  root.add(muzzle);

  // —— Trigger group & pistol grip ——
  block(root, steel, [0.006, 0.005, 0.07], [0, -0.068, -0.055], undefined, 0.002);
  block(root, steel, [0.006, 0.03, 0.005], [0, -0.054, -0.09], undefined, 0.002);
  block(root, steelDark, [0.005, 0.026, 0.007], [0, -0.05, -0.062], [0.25, 0, 0], 0.002);
  block(root, grip, [0.034, 0.115, 0.05], [0, -0.09, -0.002], [-0.32, 0, 0], 0.01);

  // —— Magazine (animated for reload) ——
  const mag = new THREE.Group();
  mag.position.set(0, -0.035, -0.135);
  root.add(mag);
  if (cfg.mag === "curved" || cfg.mag === "straight") {
    const curve = cfg.mag === "curved" ? 0.11 : 0.02;
    const segs = cfg.mag === "curved" ? 6 : 5;
    let y = 0;
    let z = 0;
    for (let i = 0; i < segs; i++) {
      const a = curve * (i + 0.5);
      const h = 0.034;
      y -= Math.cos(a) * h / 2;
      z -= Math.sin(a) * h / 2;
      block(mag, i % 2 ? steelDark : polymer, [0.03, h + 0.004, 0.072 - i * 0.002], [0, y, z], [a, 0, 0], 0.004);
      block(mag, steel, [0.032, 0.004, 0.05], [0, y, z], [a, 0, 0], 0.001); // rib
      y -= Math.cos(a) * h / 2;
      z -= Math.sin(a) * h / 2;
    }
    block(mag, steelDark, [0.036, 0.01, 0.078], [0, y - 0.003, z], [curve * segs, 0, 0], 0.003);
  }
  block(root, steelDark, [0.02, 0.012, 0.012], [0, -0.042, -0.092], undefined, 0.002); // mag catch

  // —— Charging handle (animated for reload) ——
  const bolt = new THREE.Group();
  bolt.position.set(0.028, 0.02, 0.02);
  root.add(bolt);
  block(bolt, steel, [0.008, 0.012, 0.03], [0, 0, 0], undefined, 0.002);
  put(bolt, new THREE.SphereGeometry(0.009, 12, 10), steel, [0.012, 0, 0.006]);

  // —— Stock (first person: it sits in the shoulder, out of frame) ——
  const s = cfg.stock;
  if (!withHands) {
    block(root, polymer, [0.042, 0.036, 0.3 * s], [0, -0.004, 0.12 + 0.15 * s], [0.07, 0, 0], 0.01);
    block(root, polymer, [0.04, 0.06, 0.22 * s], [0, -0.045, 0.12 + 0.2 * s], [0.07, 0, 0], 0.012);
    block(root, grip, [0.046, 0.115, 0.022], [0, -0.04, 0.12 + 0.31 * s], [0.07, 0, 0], 0.006);
  }

  // —— Gloved hands & sleeves ——
  if (withHands) {
    // Right hand around the pistol grip, index finger along the trigger guard.
    block(root, glove, [0.036, 0.09, 0.07], [0.03, -0.09, 0.012], [-0.32, 0.15, 0], 0.014);
    block(root, pad, [0.01, 0.05, 0.052], [0.05, -0.082, 0.006], [-0.32, 0.15, 0], 0.004);
    for (let i = 0; i < 3; i++) {
      const y = -0.083 - i * 0.022;
      const z = -0.038 + i * 0.008;
      limb(root, glove, [0.028, y, z + 0.006], [-0.006, y - 0.002, z - 0.008], 0.0105);
      limb(root, glove, [-0.006, y - 0.002, z - 0.008], [-0.024, y - 0.004, z + 0.014], 0.0095);
    }
    limb(root, glove, [0.03, -0.046, -0.018], [0.012, -0.052, -0.07], 0.0095);
    limb(root, glove, [0.012, -0.052, -0.07], [0.004, -0.06, -0.088], 0.0085);
    limb(root, glove, [-0.006, -0.05, 0.03], [-0.03, -0.022, -0.02], 0.01); // thumb over the left side
    limb(root, glove, [0.04, -0.12, 0.05], [0.07, -0.17, 0.12], 0.036, 0.04, false); // cuff
    limb(root, sleeve, [0.065, -0.162, 0.108], [0.17, -0.34, 0.42], 0.045, 0.062, false);
    block(root, pad, [0.03, 0.018, 0.05], [0.07, -0.168, 0.12], [0.5, 0.4, -0.3], 0.004); // velcro strap

    // Left hand cupping the handguard from below-left, thumb up the left side.
    const hz = look === "smg" ? -0.27 : look === "shotgun" ? -0.33 : -0.31;
    block(root, glove, [0.034, 0.07, 0.088], [-0.044, -0.036, hz], [0, 0, -0.55], 0.014);
    block(root, pad, [0.01, 0.04, 0.06], [-0.062, -0.042, hz], [0, 0, -0.55], 0.004);
    for (let i = 0; i < 4; i++) {
      const z = hz + 0.03 - i * 0.02;
      limb(root, glove, [-0.03, -0.05, z], [0.018, -0.04, z - 0.003], 0.0095);
      limb(root, glove, [0.018, -0.04, z - 0.003], [0.034, -0.012, z - 0.004], 0.0088);
    }
    limb(root, glove, [-0.05, -0.012, hz + 0.035], [-0.034, 0.01, hz - 0.03], 0.0105);
    limb(root, glove, [-0.06, -0.07, hz + 0.05], [-0.095, -0.11, hz + 0.12], 0.034, 0.038, false);
    limb(root, sleeve, [-0.09, -0.105, hz + 0.11], [-0.25, -0.33, hz + 0.5], 0.042, 0.06, false);
  }

  for (const m of meshes) {
    m.castShadow = false;
    m.receiveShadow = false;
  }
  return { root, mag, bolt, muzzle, dot, meshes };
}

/** Rifle on a third-person body (body faces +Z). Returns the muzzle for tracers. */
export function attachBodyRifle(body: THREE.Group, look: RifleLook = "ak") {
  const parts = buildRifle(look, false);
  parts.root.rotation.y = Math.PI;
  parts.root.position.set(-0.2, 1.24, 0.28);
  parts.root.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = true; });
  parts.root.name = "bodyRifle";
  body.add(parts.root);
  return parts;
}

export function disposeGunParts(meshes: THREE.Mesh[]) {
  for (const m of meshes) {
    m.geometry.dispose();
    if (Array.isArray(m.material)) m.material.forEach((x) => x.dispose());
    else m.material.dispose();
  }
}