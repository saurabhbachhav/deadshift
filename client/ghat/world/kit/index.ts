import * as THREE from "three";
import { mulberry32 } from "../../core/noise";
import { getAtlas } from "./atlas";
import { ATLAS, Builder } from "./builder";
import { BUILDERS, KIND_INDEX, type BuildingKind } from "./buildings";

export { FOOTPRINTS, type BuildingKind } from "./buildings";
export { createBarrier } from "./barrier";

export interface Placement {
  kind: BuildingKind;
  x: number;
  z: number;
  /** Ground height at (x, z). */
  y: number;
  /** Rotation about +y. With rot = 0 the front (+z local) faces world +z. */
  rot: number;
  /** Variant seed: colours, roof type, sign text, details. */
  seed: number;
}

export interface KitBatch {
  group: THREE.Group;
  /** 0 = day .. 1 = night: windows, signs and tube lights glow at night. */
  setNight(n: number): void;
  dispose(): void;
}

const NIGHT_EMISSIVE = 1.6;

function createMaterials(): THREE.MeshStandardMaterial[] {
  const atlas = getAtlas();
  return [
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0 }),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15 }),
    new THREE.MeshStandardMaterial({
      map: atlas?.map ?? null,
      emissiveMap: atlas?.glow ?? null,
      emissive: atlas ? 0xffffff : 0x000000,
      emissiveIntensity: 0,
      roughness: 0.6,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  ];
}

/** Builds many placements into a handful of merged meshes (by material). */
export function buildKitBatch(placements: Placement[], opts: { shadows: boolean }): KitBatch {
  const builder = new Builder();
  const base = new THREE.Matrix4();
  const rotation = new THREE.Quaternion();
  const position = new THREE.Vector3();
  const unitScale = new THREE.Vector3(1, 1, 1);
  const up = new THREE.Vector3(0, 1, 0);
  for (const placement of placements) {
    base.compose(position.set(placement.x, placement.y, placement.z), rotation.setFromAxisAngle(up, placement.rot), unitScale);
    builder.begin(base, mulberry32(placement.seed ^ Math.imul(KIND_INDEX[placement.kind] + 1, 0x9e3779b1)));
    BUILDERS[placement.kind](builder);
  }

  const materials = createMaterials();
  const group = new THREE.Group();
  group.name = "kitBatch";
  const meshes: THREE.Mesh[] = [];
  builder.layers.forEach((layer, i) => {
    if (!layer.triangleCount) return;
    const mesh = new THREE.Mesh(layer.toGeometry(), materials[i]);
    mesh.castShadow = opts.shadows && i !== ATLAS;
    mesh.receiveShadow = opts.shadows;
    mesh.matrixAutoUpdate = false;
    meshes.push(mesh);
    group.add(mesh);
  });

  const atlasMaterial = materials[ATLAS];
  return {
    group,
    setNight(n: number) {
      if (atlasMaterial.emissiveMap) atlasMaterial.emissiveIntensity = THREE.MathUtils.clamp(n, 0, 1) * NIGHT_EMISSIVE;
    },
    dispose() {
      meshes.forEach((mesh) => mesh.geometry.dispose());
      materials.forEach((material) => material.dispose());
      group.clear();
    },
  };
}
