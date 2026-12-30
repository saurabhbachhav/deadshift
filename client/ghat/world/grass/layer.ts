import * as THREE from "three";
import type { GrassGround } from "./index";
import type { LayerUniforms } from "./material";

export interface LayerConfig {
  /** Tile edge, metres. */
  tile: number;
  /** Distance where blades reach zero size. */
  radius: number;
  /** Distance where fading starts. */
  fadeStart: number;
  /** Clump candidates per m² at density 1. */
  perM2: number;
  /** Clump height multiplier, metres. */
  height: number;
  width: number;
  seed: number;
}

const SAMPLE_STEP = 1.8;
const KEY_BIAS = 32768;

function hash(n: number): number {
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export class GrassLayer {
  readonly mesh: THREE.Mesh;
  /** Instances per tile slot (unused ones have zero scale). */
  readonly cap: number;
  readonly maxTiles: number;
  private readonly cfg: LayerConfig;
  private readonly geo: THREE.InstancedBufferGeometry;
  private readonly offAttr: THREE.InstancedBufferAttribute;
  private readonly propAttr: THREE.InstancedBufferAttribute;
  private readonly off: Float32Array;
  private readonly prop: Float32Array;
  /** Build order: (di, dj) offsets sorted by distance. */
  private readonly offsets: Int16Array;
  private readonly evictDist: number;
  private readonly slotKey: Float64Array;
  private readonly keyToSlot = new Map<number, number>();
  private active = 0;
  private cx = Number.NaN;
  private cz = Number.NaN;
  private cursor = 0;
  private readonly grid: number;
  private readonly gy: Float32Array;
  private readonly gd: Float32Array;
  private readonly gl: Float32Array;

  constructor(
    private readonly ground: GrassGround,
    cfg: LayerConfig,
    clump: THREE.BufferGeometry,
    uniforms: LayerUniforms,
    material: THREE.Material,
    depth: THREE.Material,
  ) {
    this.cfg = cfg;
    const T = cfg.tile;
    const side = Math.max(1, Math.ceil(Math.sqrt(T * T * cfg.perM2)));
    this.cap = side * side;
    this.grid = Math.max(1, Math.ceil(T / SAMPLE_STEP));
    const g1 = this.grid + 1;
    this.gy = new Float32Array(g1 * g1);
    this.gd = new Float32Array(g1 * g1);
    this.gl = new Float32Array(g1 * g1);

    const build = cfg.radius + T * 0.71;
    this.evictDist = build + T * 0.5;
    const reach = Math.ceil(this.evictDist / T) + 1;
    const list: [number, number, number][] = [];
    let pool = 0;
    for (let i = -reach; i <= reach; i++) {
      for (let j = -reach; j <= reach; j++) {
        const d = this.tileDist(i, j);
        if (d <= this.evictDist) pool++;
        if (d <= build) list.push([i, j, Math.hypot(i, j)]);
      }
    }
    list.sort((a, b) => a[2] - b[2]);
    this.offsets = new Int16Array(list.length * 2);
    list.forEach(([i, j], k) => {
      this.offsets[k * 2] = i;
      this.offsets[k * 2 + 1] = j;
    });
    this.maxTiles = pool;
    this.slotKey = new Float64Array(pool);

    const n = pool * this.cap;
    this.off = new Float32Array(n * 4);
    this.prop = new Float32Array(n * 4);
    this.geo = new THREE.InstancedBufferGeometry();
    this.geo.setIndex(clump.getIndex()!.clone());
    for (const name of ["position", "normal", "aT"]) this.geo.setAttribute(name, clump.getAttribute(name).clone());
    this.offAttr = new THREE.InstancedBufferAttribute(this.off, 4).setUsage(THREE.DynamicDrawUsage);
    this.propAttr = new THREE.InstancedBufferAttribute(this.prop, 4).setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute("aOff", this.offAttr);
    this.geo.setAttribute("aProp", this.propAttr);
    this.geo.instanceCount = 0;

    uniforms.uFade.value.set(cfg.fadeStart, cfg.radius);
    uniforms.uWidth.value = cfg.width;
    this.mesh = new THREE.Mesh(this.geo, material);
    this.mesh.customDepthMaterial = depth;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.receiveShadow = true;
    this.mesh.visible = false;
  }

  /** Instances submitted to the GPU (including zero-scale padding). */
  get instanceCount(): number {
    return this.geo.instanceCount;
  }

  get tiles(): number {
    return this.active;
  }

  get pending(): boolean {
    return this.cursor < this.offsets.length / 2;
  }

  private tileDist(di: number, dj: number): number {
    return this.cfg.tile * Math.hypot(Math.max(0, Math.abs(di) - 0.5), Math.max(0, Math.abs(dj) - 0.5));
  }

  /** Builds nearest missing tiles until `deadline` (performance.now() ms). */
  update(camX: number, camZ: number, deadline: number): void {
    const T = this.cfg.tile;
    const cx = Math.floor(camX / T);
    const cz = Math.floor(camZ / T);
    if (cx !== this.cx || cz !== this.cz) {
      this.cx = cx;
      this.cz = cz;
      this.cursor = 0;
      for (let s = this.active - 1; s >= 0; s--) {
        const key = this.slotKey[s];
        const i = Math.floor(key / 65536) - KEY_BIAS;
        const j = (key % 65536) - KEY_BIAS;
        if (this.tileDist(i - cx, j - cz) > this.evictDist) this.release(s);
      }
    }
    const total = this.offsets.length / 2;
    while (this.cursor < total) {
      const k = this.cursor;
      const i = cx + this.offsets[k * 2];
      const j = cz + this.offsets[k * 2 + 1];
      const key = (i + KEY_BIAS) * 65536 + (j + KEY_BIAS);
      if (!this.keyToSlot.has(key)) {
        if (performance.now() >= deadline) break;
        if (this.active >= this.maxTiles) break;
        const s = this.active++;
        this.slotKey[s] = key;
        this.keyToSlot.set(key, s);
        this.buildTile(i, j, s);
      }
      this.cursor++;
    }
    this.geo.instanceCount = this.active * this.cap;
    this.mesh.visible = this.active > 0;
  }

  private release(s: number): void {
    this.keyToSlot.delete(this.slotKey[s]);
    const last = --this.active;
    if (s !== last) {
      const key = this.slotKey[last];
      this.slotKey[s] = key;
      this.keyToSlot.set(key, s);
      const stride = this.cap * 4;
      this.off.copyWithin(s * stride, last * stride, last * stride + stride);
      this.prop.copyWithin(s * stride, last * stride, last * stride + stride);
      this.markDirty(s);
    }
  }

  private markDirty(s: number): void {
    const stride = this.cap * 4;
    this.offAttr.addUpdateRange(s * stride, stride);
    this.propAttr.addUpdateRange(s * stride, stride);
    this.offAttr.needsUpdate = true;
    this.propAttr.needsUpdate = true;
  }

  private buildTile(ti: number, tj: number, s: number): void {
    const { tile: T, height, seed } = this.cfg;
    const G = this.grid;
    const g1 = G + 1;
    const step = T / G;
    const x0 = ti * T;
    const z0 = tj * T;
    let any = false;
    for (let b = 0; b <= G; b++) {
      for (let a = 0; a <= G; a++) {
        const k = b * g1 + a;
        const smp = this.ground.sample(x0 + a * step, z0 + b * step);
        if (smp) {
          this.gy[k] = smp.y;
          this.gd[k] = smp.density;
          this.gl[k] = smp.lush;
          if (smp.density > 0) any = true;
        } else {
          this.gd[k] = -1;
        }
      }
    }

    const side = Math.sqrt(this.cap);
    const base = s * this.cap;
    const off = this.off;
    const prop = this.prop;
    let w = 0;
    const tileSeed = Math.imul(ti, 73856093) ^ Math.imul(tj, 19349663) ^ Math.imul(seed, 83492791);
    for (let c = 0; any && c < this.cap; c++) {
      const h0 = tileSeed ^ Math.imul(c + 1, 0x9e3779b1);
      const u = ((c % side) + hash(h0)) / side;
      const v = (Math.floor(c / side) + hash(h0 + 1)) / side;
      const fx = u * G;
      const fz = v * G;
      const a = Math.min(G - 1, Math.floor(fx));
      const b = Math.min(G - 1, Math.floor(fz));
      const k00 = b * g1 + a;
      const d00 = this.gd[k00];
      const d10 = this.gd[k00 + 1];
      const d01 = this.gd[k00 + g1];
      const d11 = this.gd[k00 + g1 + 1];
      if (d00 < 0 || d10 < 0 || d01 < 0 || d11 < 0) continue;
      const rx = fx - a;
      const rz = fz - b;
      const w00 = (1 - rx) * (1 - rz);
      const w10 = rx * (1 - rz);
      const w01 = (1 - rx) * rz;
      const w11 = rx * rz;
      const dens = d00 * w00 + d10 * w10 + d01 * w01 + d11 * w11;
      if (hash(h0 + 2) >= dens) continue;
      const y = this.gy[k00] * w00 + this.gy[k00 + 1] * w10 + this.gy[k00 + g1] * w01 + this.gy[k00 + g1 + 1] * w11;
      const lush = this.gl[k00] * w00 + this.gl[k00 + 1] * w10 + this.gl[k00 + g1] * w01 + this.gl[k00 + g1 + 1] * w11;
      const o = (base + w) * 4;
      off[o] = x0 + u * T;
      off[o + 1] = y - 0.04;
      off[o + 2] = z0 + v * T;
      off[o + 3] = hash(h0 + 3) * Math.PI * 2;
      prop[o] = height * (0.55 + 0.5 * dens) * (0.75 + 0.5 * hash(h0 + 4));
      prop[o + 1] = Math.min(1, Math.max(0, lush + (hash(h0 + 5) - 0.5) * 0.25));
      prop[o + 2] = hash(h0 + 6);
      prop[o + 3] = (hash(h0 + 7) - 0.5) * 0.5;
      w++;
    }
    for (let c = w; c < this.cap; c++) prop[(base + c) * 4] = 0;
    this.markDirty(s);
  }

  dispose(): void {
    this.geo.dispose();
    this.keyToSlot.clear();
  }
}
