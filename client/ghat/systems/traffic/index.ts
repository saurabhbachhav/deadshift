import * as THREE from "three";
import { vehicleParts } from "./models";
import type { TrafficSim, VehicleKind } from "./sim";

export { TrafficSim, VEHICLE_KINDS, type Contact, type SlowZone, type Vehicle, type VehicleKind } from "./sim";

const KINDS: VehicleKind[] = ["car", "truck", "auto", "jeep"];
const MAX_PER_KIND = 48;

interface KindMeshes {
  paint: THREE.InstancedMesh;
  trim: THREE.InstancedMesh;
  lamps: THREE.InstancedMesh;
}

const dummy = new THREE.Object3D();
const col = new THREE.Color();

/** Draws the traffic sim with three instanced meshes per vehicle kind. */
export class TrafficView {
  readonly group = new THREE.Group();
  private meshes = new Map<VehicleKind, KindMeshes>();
  private paintMat = new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.25 });
  private trimMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.15 });
  private lampMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });

  constructor(shadows: boolean) {
    for (const k of KINDS) {
      const parts = vehicleParts(k);
      const make = (g: THREE.BufferGeometry, m: THREE.Material) => {
        const im = new THREE.InstancedMesh(g, m, MAX_PER_KIND);
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        im.count = 0;
        im.frustumCulled = false;
        this.group.add(im);
        return im;
      };
      const km = { paint: make(parts.paint, this.paintMat), trim: make(parts.trim, this.trimMat), lamps: make(parts.lamps, this.lampMat) };
      km.paint.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PER_KIND * 3), 3);
      km.lamps.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PER_KIND * 3), 3);
      this.meshes.set(k, km);
    }
    this.setShadows(shadows);
  }

  setShadows(on: boolean) {
    for (const m of this.meshes.values()) {
      m.paint.castShadow = on;
      m.trim.castShadow = on;
    }
  }

  update(sim: TrafficSim, night: number) {
    const counts = new Map<VehicleKind, number>(KINDS.map((k) => [k, 0]));
    for (const v of sim.vehicles) {
      const m = this.meshes.get(v.kind)!;
      const n = counts.get(v.kind)!;
      if (n >= MAX_PER_KIND) continue;
      dummy.position.set(v.x, v.y, v.z);
      dummy.rotation.set(-v.pitch, v.yaw, 0, "YXZ");
      dummy.updateMatrix();
      m.paint.setMatrixAt(n, dummy.matrix);
      m.trim.setMatrixAt(n, dummy.matrix);
      m.lamps.setMatrixAt(n, dummy.matrix);
      m.paint.setColorAt(n, col.setHex(v.paint));
      const glow = 0.55 + night * 2.2 + (v.braking ? 1.2 : 0);
      m.lamps.setColorAt(n, col.setRGB(glow, glow, glow));
      counts.set(v.kind, n + 1);
    }
    for (const [k, m] of this.meshes) {
      const n = counts.get(k)!;
      for (const im of [m.paint, m.trim, m.lamps]) {
        im.count = n;
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
      }
    }
  }

  dispose() {
    for (const m of this.meshes.values()) {
      for (const im of [m.paint, m.trim, m.lamps]) {
        im.geometry.dispose();
        im.dispose();
      }
    }
    this.paintMat.dispose();
    this.trimMat.dispose();
    this.lampMat.dispose();
  }
}
