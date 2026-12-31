import * as THREE from "three";
import type { RoadNet } from "../roads/network";
import { box, mergeAll, tint } from "../vehicle/model/common";
import type { Depot } from "./depots";

const MAX = 72;
const SHOW_RANGE = 320;
const QUEUE_CAP = 30;
const PER_ROW = 6;
const WALK_S = 7;

/** Shirts, saris and kurtas: the per-instance tint of the clothes mesh. */
const CLOTHES = [0xc0392b, 0xe67e22, 0xf1c40f, 0x2e86c1, 0x16a085, 0x8e44ad, 0xecf0f1, 0x7f8c8d, 0xd35400, 0x27ae60, 0xf5b7b1, 0x1f3a93];

/** Local +z faces forward, feet at y = 0. */
function personParts() {
  const clothes = mergeAll([
    tint(box(0.44, 0.62, 0.26, 0, 1.1, 0), 0xffffff),
    tint(box(0.11, 0.56, 0.12, 0.29, 1.08, 0), 0xffffff),
    tint(box(0.11, 0.56, 0.12, -0.29, 1.08, 0), 0xffffff),
    tint(box(0.4, 0.3, 0.24, 0, 0.66, 0), 0xffffff),
  ]);
  const head = new THREE.SphereGeometry(0.12, 8, 6).translate(0, 1.56, 0);
  const hair = new THREE.SphereGeometry(0.125, 8, 4, 0, Math.PI * 2, 0, Math.PI * 0.5).translate(0, 1.58, -0.01);
  const fixed = mergeAll([
    tint(box(0.15, 0.52, 0.16, 0.1, 0.26, 0), 0x2b2b33),
    tint(box(0.15, 0.52, 0.16, -0.1, 0.26, 0), 0x2b2b33),
    tint(head, 0x8d5a3b),
    tint(hair, 0x15110f),
  ]);
  return { clothes, fixed };
}

interface Walker {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  t: number;
  colour: number;
}

/** People waiting at bus stands: a queue at the next stop of the current trip, a few idlers elsewhere, and riders walking off after alighting. */
export class PassengerView {
  readonly group = new THREE.Group();
  private clothes: THREE.InstancedMesh;
  private fixed: THREE.InstancedMesh;
  private stands: Depot[];
  private walkers: Walker[] = [];
  private time = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3(1, 1, 1);
  private v = new THREE.Vector3();
  private c = new THREE.Color();
  private up = new THREE.Vector3(0, 1, 0);

  constructor(private net: RoadNet, depots: Depot[], shadows: boolean) {
    const parts = personParts();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
    this.clothes = new THREE.InstancedMesh(parts.clothes, mat, MAX);
    this.fixed = new THREE.InstancedMesh(parts.fixed, mat, MAX);
    for (const im of [this.clothes, this.fixed]) {
      im.count = 0;
      im.frustumCulled = false;
      im.castShadow = shadows;
      this.group.add(im);
    }
    this.stands = depots.filter((d) => d.kind === "stand");
  }

  setShadows(on: boolean) {
    this.clothes.castShadow = on;
    this.fixed.castShadow = on;
  }

  /** n riders step off the left-hand door and walk away from the road. */
  alight(n: number, x: number, y: number, z: number, yaw: number) {
    const lx = Math.cos(yaw);
    const lz = -Math.sin(yaw);
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    for (let k = 0; k < n && this.walkers.length < 20; k++) {
      const spread = (Math.random() - 0.5) * 1.2;
      const along = (Math.random() - 0.5) * 0.8;
      this.walkers.push({
        x: x + fx * (3.6 + along) + lx * 1.9,
        y,
        z: z + fz * (3.6 + along) + lz * 1.9,
        vx: (lx + fx * spread) * 1.2,
        vz: (lz + fz * spread) * 1.2,
        t: -k * 0.35,
        colour: CLOTHES[(this.walkers.length * 7 + k * 3) % CLOTHES.length],
      });
    }
  }

  update(dt: number, cam: THREE.Vector3, next: Depot | null, crowd: number) {
    this.time += dt;
    let n = 0;
    for (const d of this.stands) {
      if (Math.hypot(d.x - cam.x, d.z - cam.z) > SHOW_RANGE) continue;
      const seed = (d.i * 31 + d.road * 17) % 97;
      const count = d === next ? Math.min(QUEUE_CAP, crowd) : 2 + (seed % 3);
      n = this.queue(d, count, seed, n);
    }
    for (let k = this.walkers.length - 1; k >= 0; k--) {
      const w = this.walkers[k];
      w.t += dt;
      if (w.t > WALK_S) {
        this.walkers.splice(k, 1);
        continue;
      }
      if (w.t < 0 || n >= MAX) continue;
      const bob = Math.abs(Math.sin(w.t * 7)) * 0.05;
      this.place(n++, w.x + w.vx * w.t, w.y + bob, w.z + w.vz * w.t, Math.atan2(w.vx, w.vz), w.colour);
    }
    this.clothes.count = n;
    this.fixed.count = n;
    this.clothes.instanceMatrix.needsUpdate = true;
    this.fixed.instanceMatrix.needsUpdate = true;
    if (this.clothes.instanceColor) this.clothes.instanceColor.needsUpdate = true;
  }

  /** A loose queue on the kerb beside the stop, facing the road. */
  private queue(d: Depot, count: number, seed: number, n: number): number {
    const r = this.net.roads[d.road];
    const h = r.h[d.i];
    const fx = Math.sin(h);
    const fz = Math.cos(h);
    const face = Math.atan2(-d.side * Math.cos(h), d.side * Math.sin(h));
    for (let k = 0; k < count && n < MAX; k++) {
      const row = Math.floor(k / PER_ROW);
      const col = k % PER_ROW;
      const p = r.point(d.i, d.side * (r.flat - 0.5 + row * 0.75));
      const along = (col - (PER_ROW - 1) / 2) * 0.85 + (((seed + k * 13) % 7) / 7 - 0.5) * 0.3;
      const sway = Math.sin(this.time * 0.7 + k * 1.7 + seed) * 0.25;
      this.place(n++, p.x + fx * along, p.y, p.z + fz * along, face + sway, CLOTHES[(seed + k * 5) % CLOTHES.length]);
    }
    return n;
  }

  private place(n: number, x: number, y: number, z: number, yaw: number, colour: number) {
    this.q.setFromAxisAngle(this.up, yaw);
    this.m.compose(this.v.set(x, y, z), this.q, this.s);
    this.clothes.setMatrixAt(n, this.m);
    this.fixed.setMatrixAt(n, this.m);
    this.clothes.setColorAt(n, this.c.setHex(colour));
  }

  dispose() {
    this.clothes.geometry.dispose();
    this.fixed.geometry.dispose();
    (this.clothes.material as THREE.Material).dispose();
  }
}
