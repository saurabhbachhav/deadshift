import * as THREE from "three";
import type { RoadNet } from "../roads/network";
import { rawHeight } from "../world/layout";
import { nalaAt } from "./registry";

export interface Culvert {
  road: number;
  i: number;
  /** Nala bed height beside each side of the embankment (left, right). */
  bed: [number, number];
}

/** Pipe culverts wherever a road crosses a dry nala on fill. */
export function findCulverts(net: RoadNet): Culvert[] {
  const out: Culvert[] = [];
  for (const r of net.roads) {
    let last = -99;
    for (let i = 1; i < r.n - 1; i++) {
      if (r.struct[i] || i - last < 12) continue;
      const n = nalaAt(r.x[i], r.z[i]);
      if (!n || n.d > n.hw * 0.6) continue;
      const prev = nalaAt(r.x[i - 1], r.z[i - 1]);
      const next = nalaAt(r.x[i + 1], r.z[i + 1]);
      if ((prev && prev.d < n.d) || (next && next.d < n.d)) continue;
      const bed = [1, -1].map((side) => {
        const p = r.point(i, side * (r.flat + 3));
        return rawHeight(p.x, p.z);
      }) as [number, number];
      if (r.y[i] - Math.min(...bed) < 1.2) continue;
      out.push({ road: r.id, i, bed });
      last = i;
    }
  }
  return out;
}

/** Concrete headwalls with two pipe mouths on each side of the embankment. */
export function culvertView(net: RoadNet, culverts: Culvert[]): { group: THREE.Group; dispose(): void } {
  const group = new THREE.Group();
  const wallGeo = new THREE.BoxGeometry(5.2, 1, 0.5);
  wallGeo.translate(0, 0.5, 0);
  const mouthGeo = new THREE.CircleGeometry(0.55, 18);
  const pipeGeo = new THREE.CylinderGeometry(0.62, 0.62, 0.3, 18, 1, true);
  pipeGeo.rotateX(Math.PI / 2);
  const concrete = new THREE.MeshStandardMaterial({ color: 0xb9b1a0, roughness: 0.95 });
  const dark = new THREE.MeshBasicMaterial({ color: 0x15120f });
  for (const c of culverts) {
    const r = net.roads[c.road];
    for (const [k, side] of [1, -1].entries()) {
      const bed = c.bed[k];
      const top = r.y[c.i] - 0.15;
      const height = top - (bed - 0.4);
      if (height < 0.8) continue;
      const p = r.point(c.i, side * (r.flat + 1.2));
      const face = new THREE.Group();
      face.position.set(p.x, bed - 0.4, p.z);
      // Local +z faces away from the road, out over the nala.
      face.rotation.y = r.h[c.i] + (side > 0 ? Math.PI / 2 : -Math.PI / 2);
      const wall = new THREE.Mesh(wallGeo, concrete);
      wall.scale.y = height;
      wall.castShadow = wall.receiveShadow = true;
      face.add(wall);
      for (const off of [-1.25, 1.25]) {
        const ring = new THREE.Mesh(pipeGeo, concrete);
        ring.position.set(off, 1.0, 0.35);
        const mouth = new THREE.Mesh(mouthGeo, dark);
        mouth.position.set(off, 1.0, 0.27);
        face.add(ring, mouth);
      }
      face.updateMatrixWorld(true);
      group.add(face);
    }
  }
  return {
    group,
    dispose() {
      for (const d of [wallGeo, mouthGeo, pipeGeo, concrete, dark]) d.dispose();
    },
  };
}
