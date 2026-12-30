import * as THREE from "three";
import { Builder, VCOL } from "./builder";

const RED = 0xc8102e;
const WHITE = 0xf0eee8;
const YELLOW = 0xf2c200;
const DARK = 0x1e1c1b;
const CONCRETE = 0xa8a49c;
const HINGE_HEIGHT = 1.0;

/** A red-and-white striped boom barrier; pivot at its hinge, boom along local +x, raise by rotating `boom.rotation.z`. */
export function createBarrier(): { group: THREE.Group; boom: THREE.Object3D; dispose(): void } {
  const base = new Builder();
  base.block(VCOL, CONCRETE, -0.35, 0.35, -0.6, 0.1, -0.35, 0.35);
  base.block(VCOL, YELLOW, -0.15, 0.15, 0.1, HINGE_HEIGHT + 0.15, -0.3, -0.12);
  base.block(VCOL, DARK, -0.16, 0.16, 0.1, 0.4, -0.31, -0.11);
  base.block(VCOL, CONCRETE, 5.45, 5.75, -0.4, 0.1, -0.15, 0.15);
  base.block(VCOL, WHITE, 5.53, 5.67, 0.1, HINGE_HEIGHT - 0.06, -0.07, 0.07);
  for (const z of [-0.09, 0.09]) base.block(VCOL, RED, 5.53, 5.67, HINGE_HEIGHT - 0.06, HINGE_HEIGHT + 0.08, z - 0.02, z + 0.02);

  const arm = new Builder();
  arm.rod(VCOL, 0x9aa0a4, [0, 0, -0.14], [0, 0, 0.12], 0.05, 8);
  arm.block(VCOL, DARK, -0.9, -0.3, -0.14, 0.14, -0.1, 0.1);
  for (let i = 0; i < 11; i++) arm.block(VCOL, i % 2 ? WHITE : RED, 0.15 + i * 0.5, 0.65 + i * 0.5, -0.05, 0.05, -0.05, 0.05);

  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0 });
  const baseMesh = new THREE.Mesh(base.layers[VCOL].toGeometry(), material);
  const boom = new THREE.Mesh(arm.layers[VCOL].toGeometry(), material);
  boom.position.set(0, HINGE_HEIGHT, 0);
  for (const mesh of [baseMesh, boom]) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
  }
  const group = new THREE.Group();
  group.name = "boomBarrier";
  group.add(baseMesh, boom);
  return {
    group,
    boom,
    dispose() {
      baseMesh.geometry.dispose();
      boom.geometry.dispose();
      material.dispose();
    },
  };
}
