import * as THREE from "three";
import type { RoadNet } from "../roads/network";
import { box, mergeAll, tint } from "../vehicle/model/common";
import type { Depot } from "./depots";
import type { SlowZone } from "./traffic/sim";
import { vehicleParts } from "./traffic/models";

export const CHECK_LIMIT_KMH = 25;
export const RUSH_FINE = 500;
export const UNFIT_FINE = 300;
export const UNFIT_DAMAGE = 0.7;

export interface Checkpost {
  depot: Depot;
  /** Signed distance along the road at the last update (NaN until first seen). */
  last: number;
  cool: number;
}

export interface Verdict {
  fine: number;
  message: string;
}

/** Decide what the constable does as the bus rolls past. */
export function judge(kmh: number, damage: number): Verdict {
  if (kmh > CHECK_LIMIT_KMH) return { fine: RUSH_FINE, message: `Fined ₹${RUSH_FINE} — you rushed the police checkpost at ${Math.round(kmh)} km/h` };
  if (damage > UNFIT_DAMAGE) return { fine: UNFIT_FINE, message: `Fined ₹${UNFIT_FINE} — the bus isn't roadworthy, get it to a garage` };
  return { fine: 0, message: "Checkpost cleared — drive safe" };
}

export class Police {
  readonly posts: Checkpost[];

  constructor(depots: readonly Depot[]) {
    this.posts = depots.filter((d) => d.kind === "checkpost").map((depot) => ({ depot, last: NaN, cool: 0 }));
  }

  zones(): SlowZone[] {
    return this.posts.map((p) => ({ road: p.depot.road, i: p.depot.i, radius: 35, speed: 4 }));
  }

  /** Verdicts for any checkpost the bus crossed this frame. */
  update(dt: number, x: number, z: number, kmh: number, damage: number): Verdict[] {
    const out: Verdict[] = [];
    for (const p of this.posts) {
      p.cool -= dt;
      const d = p.depot;
      const dx = x - d.x;
      const dz = z - d.z;
      const along = dx * Math.sin(d.h) + dz * Math.cos(d.h);
      const lateral = Math.abs(dx * Math.cos(d.h) - dz * Math.sin(d.h));
      if (lateral > 12 || Math.abs(along) > 30) {
        p.last = NaN;
        continue;
      }
      if (!Number.isNaN(p.last) && Math.sign(p.last) !== Math.sign(along) && p.cool <= 0) {
        out.push(judge(kmh, damage));
        p.cool = 20;
      }
      p.last = along;
    }
    return out;
  }
}

function signTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 160;
  const g = c.getContext("2d")!;
  g.fillStyle = "#f4f1e6";
  g.fillRect(0, 0, 256, 160);
  g.strokeStyle = "#b3201c";
  g.lineWidth = 10;
  g.strokeRect(5, 5, 246, 150);
  g.fillStyle = "#1c2f6b";
  g.textAlign = "center";
  g.font = "bold 30px 'Arial Black', Arial, sans-serif";
  g.fillText("POLICE", 128, 46);
  g.fillText("CHECK POST", 128, 82);
  g.fillStyle = "#b3201c";
  g.font = "bold 34px 'Arial Black', Arial, sans-serif";
  g.fillText(`SLOW ${CHECK_LIMIT_KMH}`, 128, 130);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Barricades, warning boards, a parked jeep and a constable at each checkpost. */
export class PoliceView {
  readonly group = new THREE.Group();
  private bars: THREE.MeshBasicMaterial[] = [];
  private time = 0;
  private disposables: { dispose(): void }[] = [];

  constructor(police: Police, net: RoadNet, shadows: boolean) {
    const geos: THREE.BufferGeometry[] = [];
    const boards: THREE.BufferGeometry[] = [];
    const red: THREE.BufferGeometry[] = [];
    const blue: THREE.BufferGeometry[] = [];
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const place = (g: THREE.BufferGeometry, x: number, y: number, z: number, yaw: number) => {
      m4.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(1, 1, 1));
      return g.applyMatrix4(m4);
    };
    for (const post of police.posts) {
      const d = post.depot;
      const r = net.roads[d.road];
      const sd = d.side;
      // Red-and-white barricades on both shoulders, staggered and angled in.
      for (const [di, side] of [[-4, 1], [4, -1], [-1, -1], [2, 1]] as const) {
        const p = r.point(d.i + di, side * (r.spec.hw + 0.5));
        const parts = [tint(box(2.0, 0.08, 0.08, 0, 1.05, 0), 0xd8d8d8), tint(box(0.08, 1.1, 0.08, 0.95, 0.55, 0), 0x777777), tint(box(0.08, 1.1, 0.08, -0.95, 0.55, 0), 0x777777)];
        for (let k = 0; k < 5; k++) parts.push(tint(box(0.38, 0.5, 0.05, -0.8 + k * 0.4, 0.72, 0), k % 2 ? 0xf3f3f0 : 0xc7221d));
        const g = mergeAll(parts);
        geos.push(place(g, p.x, p.y, p.z, p.h + side * 0.35));
      }
      // Warning boards ahead of the post, facing the oncoming traffic in each direction.
      for (const [di, side, face] of [[-22, 1, 0], [22, -1, Math.PI]] as const) {
        const p = r.point(d.i + di, side * (r.flat + 0.8));
        geos.push(place(tint(box(0.08, 1.6, 0.08, 0, 0.8, 0), 0x6d6d6d), p.x, p.y, p.z, p.h));
        boards.push(place(new THREE.PlaneGeometry(1.4, 0.88).translate(0, 2.0, 0.05).rotateY(Math.PI), p.x, p.y, p.z, p.h + face));
      }
      // Police jeep parked off the shoulder on the chowki side.
      {
        const p = r.point(d.i + 7, sd * (r.flat + 2.2));
        const parts = vehicleParts("jeep");
        const body = mergeAll([parts.paint, parts.trim, tint(box(1.78, 0.16, 3.0, 0, 1.0, 0.2), 0x23409a)]);
        geos.push(place(body, p.x, p.y, p.z, p.h));
        parts.lamps.dispose();
        red.push(place(box(0.5, 0.14, 0.3, 0.3, 2.1, -0.4), p.x, p.y, p.z, p.h));
        blue.push(place(box(0.5, 0.14, 0.3, -0.3, 2.1, -0.4), p.x, p.y, p.z, p.h));
      }
      // Constable in khaki, standing at the edge of the lane.
      {
        const p = r.point(d.i + 1, sd * (r.spec.hw + 1.1));
        const man = mergeAll([
          tint(box(0.16, 0.85, 0.16, 0.12, 0.43, 0), 0x6e5f3c),
          tint(box(0.16, 0.85, 0.16, -0.12, 0.43, 0), 0x6e5f3c),
          tint(box(0.5, 0.7, 0.28, 0, 1.2, 0), 0xa38f5c),
          tint(box(0.12, 0.62, 0.12, 0.32, 1.25, 0.05), 0xa38f5c),
          tint(box(0.12, 0.62, 0.12, -0.32, 1.25, 0.05), 0xa38f5c),
          tint(new THREE.SphereGeometry(0.15, 10, 8).translate(0, 1.72, 0), 0x6b4a32),
          tint(new THREE.CylinderGeometry(0.17, 0.17, 0.1, 10).translate(0, 1.86, 0), 0x2a3d7a),
          tint(box(0.04, 1.1, 0.04, 0.36, 0.9, 0.25), 0x5a3a1c),
        ]);
        geos.push(place(man, p.x, p.y, p.z, p.h + (sd > 0 ? -Math.PI / 2 : Math.PI / 2)));
      }
    }
    if (geos.length) {
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, metalness: 0.1 });
      const mesh = new THREE.Mesh(mergeAll(geos), mat);
      mesh.castShadow = shadows;
      this.group.add(mesh);
      this.disposables.push(mesh.geometry, mat);
      const tex = signTexture();
      const boardMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 });
      const bm = new THREE.Mesh(mergeAll(boards.map((b) => tint(b, 0xffffff))), boardMat);
      this.group.add(bm);
      this.disposables.push(bm.geometry, boardMat, tex);
      for (const [list, color] of [[red, 0xff2020], [blue, 0x2050ff]] as const) {
        const m = new THREE.MeshBasicMaterial({ color, toneMapped: false });
        const lm = new THREE.Mesh(mergeAll(list.map((g) => tint(g, 0xffffff))), m);
        this.group.add(lm);
        this.bars.push(m);
        this.disposables.push(lm.geometry, m);
      }
    }
  }

  update(dt: number) {
    this.time += dt;
    const phase = Math.floor(this.time * 3) % 2;
    this.bars.forEach((m, k) => m.color.setScalar(0).setRGB(k === 0 ? (phase ? 3 : 0.3) : 0, 0, k === 1 ? (phase ? 0.3 : 3) : 0));
  }

  dispose() {
    for (const d of this.disposables) d.dispose();
  }
}
