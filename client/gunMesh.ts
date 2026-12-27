import * as THREE from "three";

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

export function disposeGunParts(meshes: THREE.Mesh[]) {
  for (const m of meshes) {
    m.geometry.dispose();
    if (Array.isArray(m.material)) m.material.forEach((x) => x.dispose());
    else m.material.dispose();
  }
}