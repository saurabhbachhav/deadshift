import * as THREE from "three";
import { mulberry32 } from "../../core/noise";
import { newHit, type RoadNet } from "../../roads/network";
import { escarpmentT, WORLD_HALF } from "../../world/layout";
import { getRivers, riverAt } from "../../world/rivers";
import { puff, rippleNormals, streaks } from "./textures";

/** Water steeper than this (drop per metre) is drawn as white water. */
const STEEP = 0.3;
const MIST_PER_EMITTER = 48;
const MIST_RANGE = 1600;

export interface WaterGround {
  height(x: number, z: number): number;
}

/** A plunge whose roar and mist the rest of the game can use. */
export interface FallSpot {
  x: number;
  y: number;
  z: number;
  /** 0..1 by drop height. */
  size: number;
  /** Width of the water at the base. */
  width: number;
  /** Flow heading at the base. */
  h: number;
}

class Strip {
  readonly pos: number[] = [];
  readonly uv: number[] = [];
  readonly idx: number[] = [];

  /** Quad between two cross-sections (left/right points at each end). */
  quad(l0: number[], r0: number[], l1: number[], r1: number[], v0: number, v1: number, u: number) {
    const b = this.pos.length / 3;
    this.pos.push(...l0, ...r0, ...l1, ...r1);
    this.uv.push(0, v0, u, v0, 0, v1, u, v1);
    // Upward-facing winding for a strip running along +v with l on the left.
    this.idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
  }

  build(): THREE.BufferGeometry | null {
    if (!this.idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

/** Rivers, their falls and cascades, mist at the plunge pools and monsoon streams down the escarpment. */
export class WaterView {
  readonly group = new THREE.Group();
  readonly falls: FallSpot[] = [];
  private calm: THREE.MeshStandardMaterial;
  private white: THREE.MeshStandardMaterial;
  private mistMat: THREE.PointsMaterial;
  private mist: THREE.Points;
  private mistPos: Float32Array;
  private mistVel: Float32Array;
  private mistAge: Float32Array;
  private textures: THREE.Texture[] = [];
  private rng = mulberry32(404);

  constructor(ground: WaterGround, net: RoadNet) {
    this.group.name = "water";
    const ripples = rippleNormals();
    const streak = streaks();
    const puffTex = puff();
    this.textures.push(ripples, streak, puffTex);
    // Monsoon rivers run brown-green with silt.
    this.calm = new THREE.MeshStandardMaterial({
      color: 0x5a4a30,
      roughness: 0.22,
      metalness: 0,
      envMapIntensity: 0.35,
      normalMap: ripples,
      normalScale: new THREE.Vector2(0.18, 0.18),
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    this.white = new THREE.MeshStandardMaterial({
      color: 0xeef3f1,
      roughness: 0.55,
      metalness: 0,
      alphaMap: streak,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const calm = new Strip();
    const white = new Strip();
    for (const r of getRivers()) this.addRiver(r, calm, white);
    this.addStreams(ground, net, white);
    for (const [strip, mat, order] of [[calm, this.calm, 0], [white, this.white, 1]] as const) {
      const g = strip.build();
      if (!g) continue;
      const m = new THREE.Mesh(g, mat);
      m.renderOrder = order;
      m.receiveShadow = false;
      m.matrixAutoUpdate = false;
      this.group.add(m);
    }

    const n = this.falls.length * MIST_PER_EMITTER;
    this.mistPos = new Float32Array(n * 3);
    this.mistVel = new Float32Array(n * 3);
    this.mistAge = new Float32Array(n);
    for (let k = 0; k < n; k++) this.respawn(k, Math.random() * 5);
    const mg = new THREE.BufferGeometry();
    mg.setAttribute("position", new THREE.BufferAttribute(this.mistPos, 3));
    this.mistMat = new THREE.PointsMaterial({
      map: puffTex,
      color: 0xf4f7f8,
      size: 22,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    this.mist = new THREE.Points(mg, this.mistMat);
    this.mist.frustumCulled = false;
    this.group.add(this.mist);
  }

  private addRiver(r: ReturnType<typeof getRivers>[number], calm: Strip, white: Strip) {
    const left = (i: number) => {
      const a = Math.max(0, i - 1);
      const b = Math.min(r.n - 1, i + 1);
      const h = Math.atan2(r.x[b] - r.x[a], r.z[b] - r.z[a]);
      return [Math.cos(h), -Math.sin(h)];
    };
    let vCalm = 0;
    let vWhite = 0;
    let runDrop = 0;
    for (let i = 0; i < r.n - 1; i++) {
      if (r.y[i] < 0.4 && r.y[i + 1] < 0.4) continue;
      const len = Math.hypot(r.x[i + 1] - r.x[i], r.z[i + 1] - r.z[i]);
      const drop = r.y[i] - r.y[i + 1];
      const steep = drop / len > STEEP;
      const sec = (j: number, extra: number) => {
        const [lx, lz] = left(j);
        const half = r.w[j] / 2 + extra;
        return [
          [r.x[j] + lx * half, r.y[j], r.z[j] + lz * half],
          [r.x[j] - lx * half, r.y[j], r.z[j] - lz * half],
        ];
      };
      if (steep) {
        // White water sits a little proud so it reads over the carved channel.
        const [l0, r0] = sec(i, -1);
        const [l1, r1] = sec(i + 1, -1);
        l0[1] += 0.3;
        r0[1] += 0.3;
        l1[1] += 0.3;
        r1[1] += 0.3;
        const s = Math.hypot(len, drop);
        white.quad(l0, r0, l1, r1, vWhite / 14, (vWhite + s) / 14, r.w[i] / 6);
        vWhite += s;
        runDrop += drop;
      } else {
        const [l0, r0] = sec(i, 1.5);
        const [l1, r1] = sec(i + 1, 1.5);
        calm.quad(l0, r0, l1, r1, vCalm / 36, (vCalm + len) / 36, (r.w[i] + 3) / 36);
        vCalm += len;
        if (runDrop > 25) this.addFall(r.x[i], r.y[i], r.z[i], runDrop, r.w[i], Math.atan2(r.x[i + 1] - r.x[i], r.z[i + 1] - r.z[i]));
        runDrop = 0;
      }
    }
  }

  private addFall(x: number, y: number, z: number, drop: number, width: number, h: number) {
    this.falls.push({ x, y, z, size: Math.min(1, drop / 150), width, h });
  }

  /** Thin seasonal streams pouring down the steepest escarpment faces, traced downhill over the land. */
  private addStreams(ground: WaterGround, net: RoadNet, white: Strip) {
    const rng = mulberry32(2024);
    const hit = newHit();
    const seeds: [number, number][] = [];
    const slope = (x: number, z: number) => {
      const e = 4;
      const gx = (ground.height(x + e, z) - ground.height(x - e, z)) / (2 * e);
      const gz = (ground.height(x, z + e) - ground.height(x, z - e)) / (2 * e);
      return [gx, gz, Math.hypot(gx, gz)];
    };
    for (let x = -WORLD_HALF + 200; x < WORLD_HALF - 200; x += 70) {
      for (let z = -WORLD_HALF + 200; z < WORLD_HALF - 200; z += 70) {
        const sx = x + (rng() - 0.5) * 60;
        const sz = z + (rng() - 0.5) * 60;
        const t = escarpmentT(sx, sz);
        if (t < 0.25 || t > 0.8 || rng() > 0.6) continue;
        if (slope(sx, sz)[2] < 0.9) continue;
        if (seeds.some(([qx, qz]) => Math.hypot(qx - sx, qz - sz) < 200)) continue;
        seeds.push([sx, sz]);
      }
    }
    for (const seed of seeds) {
      // Climb to the top of the cliff band so the stream pours over its edge.
      let [x, z] = seed;
      for (let k = 0; k < 30; k++) {
        const [gx, gz, s] = slope(x, z);
        if (s < 0.5) break;
        x += (gx / s) * 3;
        z += (gz / s) * 3;
      }
      const pts: [number, number, number][] = [];
      let dx = 0;
      let dz = 0;
      let flat = 0;
      for (let k = 0; k < 160; k++) {
        const y = ground.height(x, z);
        pts.push([x, y, z]);
        const [gx, gz, s] = slope(x, z);
        // Runs on across a terrace to the next band, but dies out on open ground.
        flat = s < 0.3 ? flat + 1 : 0;
        if (flat > 12 || s < 0.04) break;
        const road = net.nearest(x, z, 30, hit);
        if (road && road.dist < road.road.flat + 3) break;
        if (riverAt(x, z) && riverAt(x, z)!.d < riverAt(x, z)!.halfW + 4) break;
        // Downhill, with a little memory so the stream doesn't zigzag.
        dx = dx * 0.4 - (gx / s) * 0.6;
        dz = dz * 0.4 - (gz / s) * 0.6;
        const l = Math.hypot(dx, dz) || 1;
        x += (dx / l) * 3;
        z += (dz / l) * 3;
      }
      if (pts.length < 6 || pts[0][1] - pts[pts.length - 1][1] < 30) continue;
      const w = 2.5 + rng() * 4;
      let v = 0;
      for (let k = 0; k < pts.length - 1; k++) {
        const [ax, ay, az] = pts[k];
        const [bx, by, bz] = pts[k + 1];
        const h = Math.atan2(bx - ax, bz - az);
        const lx = Math.cos(h) * w * 0.5;
        const lz = -Math.sin(h) * w * 0.5;
        const s = Math.hypot(bx - ax, by - ay, bz - az);
        white.quad([ax + lx, ay + 0.35, az + lz], [ax - lx, ay + 0.35, az - lz], [bx + lx, by + 0.35, bz + lz], [bx - lx, by + 0.35, bz - lz], v / 10, (v + s) / 10, w / 4);
        v += s;
      }
      const [ex, ey, ez] = pts[pts.length - 1];
      if (pts[0][1] - ey > 80) this.addFall(ex, ey, ez, (pts[0][1] - ey) * 0.4, w * 3, 0);
    }
  }

  private respawn(k: number, age = 0) {
    const f = this.falls[Math.floor(k / MIST_PER_EMITTER)];
    const r = this.rng;
    const spread = f.width * 0.6;
    const o = k * 3;
    this.mistPos[o] = f.x + (r() - 0.5) * spread;
    this.mistPos[o + 1] = f.y + r() * 2;
    this.mistPos[o + 2] = f.z + (r() - 0.5) * spread;
    const out = (1 + r() * 2.5) * f.size;
    this.mistVel[o] = Math.sin(f.h) * out + (r() - 0.5) * 1.5;
    this.mistVel[o + 1] = (1.2 + r() * 3) * (0.4 + f.size);
    this.mistVel[o + 2] = Math.cos(f.h) * out + (r() - 0.5) * 1.5;
    this.mistAge[k] = age;
  }

  update(dt: number, cam: THREE.Vector3, night: number) {
    const ripples = this.calm.normalMap!;
    ripples.offset.y -= dt * 0.03;
    ripples.offset.x = Math.sin(performance.now() * 0.00013) * 0.02;
    this.white.alphaMap!.offset.y += dt * 1.3;
    this.mistMat.opacity = 0.28 * (1 - night * 0.6);
    for (let f = 0; f < this.falls.length; f++) {
      const s = this.falls[f];
      if (Math.hypot(s.x - cam.x, s.z - cam.z) > MIST_RANGE) continue;
      for (let k = f * MIST_PER_EMITTER; k < (f + 1) * MIST_PER_EMITTER; k++) {
        this.mistAge[k] += dt;
        if (this.mistAge[k] > 5) {
          this.respawn(k);
          continue;
        }
        const o = k * 3;
        this.mistPos[o] += this.mistVel[o] * dt;
        this.mistPos[o + 1] += this.mistVel[o + 1] * dt;
        this.mistPos[o + 2] += this.mistVel[o + 2] * dt;
      }
    }
    this.mist.geometry.attributes.position.needsUpdate = true;
  }

  /** The nearest plunges to (x, z), for audio. */
  nearestFalls(x: number, z: number, count: number, out: FallSpot[]): FallSpot[] {
    out.length = 0;
    for (const f of this.falls) out.push(f);
    out.sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
    out.length = Math.min(out.length, count);
    return out;
  }

  dispose() {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Points) o.geometry.dispose();
    });
    this.calm.dispose();
    this.white.dispose();
    this.mistMat.dispose();
    for (const t of this.textures) t.dispose();
    this.group.clear();
  }
}
