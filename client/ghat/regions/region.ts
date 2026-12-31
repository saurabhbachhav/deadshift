import { clamp } from "../core/noise";
import type { VillageSpec } from "../world/villages";
import type { RegionData } from "./types";

/** Distance over which a region's real heights fade into the procedural world. */
export const BLEND = 400;

/** Hash in [0, 1) for field parcels. */
function hash(a: number, b: number, c = 0): number {
  let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(c, 1442695041) + 0x9e3779b9) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const smoother = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

export const Crop = { None: 0, Fallow: 1, Ploughed: 2, Onion: 3, Wheat: 4, Pomegranate: 5, Grapes: 6, Sugarcane: 7 } as const;

export interface Field {
  crop: number;
  /** Metres to the nearest bund (parcel edge). */
  bund: number;
  /** Row direction. */
  rot: number;
  /** Parcel frame coordinates, for laying crop rows. */
  u: number;
  v: number;
}

export interface NalaHit {
  d: number;
  hw: number;
  depth: number;
}

interface Seg {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  hw: number;
  depth: number;
}

const NALA_CELL = 64;
const NALA_REACH = 40;
const IRRIGATED_RADIUS = 650;

/** A baked real-world area: heights, dry nalas and farm parcels, all pure functions of (x, z). */
export class RealRegion {
  readonly b: RegionData["bounds"];
  private readonly h: Float32Array;
  private readonly nx: number;
  private readonly nz: number;
  private readonly cell: number;
  private readonly nalaGrid = new Map<number, Seg[]>();
  private readonly hubs: { x: number; z: number; r: number }[];
  private readonly irrigated: { x: number; z: number } | null;

  /** Fields around `irrigated` (a place id) grow cane as if beside a nala. `villages` keep their own ground clear of crops instead of their census point. */
  constructor(readonly data: RegionData, irrigated?: string, villages: readonly Pick<VillageSpec, "id" | "earth">[] = []) {
    this.irrigated = data.places.find((p) => p.id === irrigated) ?? null;
    this.b = data.bounds;
    const { nx, nz, cell, dm } = data.heights;
    this.nx = nx;
    this.nz = nz;
    this.cell = cell;
    const bytes = Uint8Array.from(atob(dm), (c) => c.charCodeAt(0));
    const raw = new Int16Array(bytes.buffer, bytes.byteOffset, nx * nz);
    this.h = new Float32Array(nx * nz);
    for (let i = 0; i < raw.length; i++) this.h[i] = raw[i] / 10;

    for (const n of data.nalas) {
      for (let i = 2; i < n.pts.length; i += 2) {
        const s: Seg = { ax: n.pts[i - 2], az: n.pts[i - 1], bx: n.pts[i], bz: n.pts[i + 1], hw: n.hw, depth: n.depth };
        const r = n.hw + NALA_REACH;
        const cx0 = Math.floor((Math.min(s.ax, s.bx) - r) / NALA_CELL);
        const cx1 = Math.floor((Math.max(s.ax, s.bx) + r) / NALA_CELL);
        const cz0 = Math.floor((Math.min(s.az, s.bz) - r) / NALA_CELL);
        const cz1 = Math.floor((Math.max(s.az, s.bz) + r) / NALA_CELL);
        for (let cz = cz0; cz <= cz1; cz++)
          for (let cx = cx0; cx <= cx1; cx++) {
            const k = cz * 100003 + cx;
            const list = this.nalaGrid.get(k);
            if (list) list.push(s);
            else this.nalaGrid.set(k, [s]);
          }
      }
    }
    this.hubs = [
      ...data.places.filter((p) => !villages.some((v) => v.id === p.id)).map((p) => ({ x: p.x, z: p.z, r: p.kind === "town" ? 230 : 170 })),
      ...villages.flatMap((v) => v.earth.map(([x, z, r]) => ({ x, z, r }))),
    ];
  }

  contains(x: number, z: number, margin = 0): boolean {
    const b = this.b;
    return x > b.x0 - margin && x < b.x1 + margin && z > b.z0 - margin && z < b.z1 + margin;
  }

  /** 0 outside, 1 deep inside; C¹-smooth everywhere, including the corners. */
  weight(x: number, z: number): number {
    const b = this.b;
    const s = (d: number) => smoother(clamp(d / BLEND, 0, 1));
    return s(x - b.x0) * s(b.x1 - x) * s(z - b.z0) * s(b.z1 - z);
  }

  /** Baked heights, Catmull-Rom interpolated so slopes are continuous across grid cells. */
  dem(x: number, z: number): number {
    const fx = clamp((x - this.b.x0) / this.cell, 0, this.nx - 1.001);
    const fz = clamp((z - this.b.z0) / this.cell, 0, this.nz - 1.001);
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const tx = fx - ix;
    const tz = fz - iz;
    const row = (j: number) => {
      const jj = clamp(j, 0, this.nz - 1) * this.nx;
      const at = (i: number) => this.h[jj + clamp(i, 0, this.nx - 1)];
      return cr(at(ix - 1), at(ix), at(ix + 1), at(ix + 2), tx);
    };
    return cr(row(iz - 1), row(iz), row(iz + 1), row(iz + 2), tz);
  }

  nala(x: number, z: number): NalaHit | null {
    const list = this.nalaGrid.get(Math.floor(z / NALA_CELL) * 100003 + Math.floor(x / NALA_CELL));
    if (!list) return null;
    let best: NalaHit | null = null;
    for (const s of list) {
      const dx = s.bx - s.ax;
      const dz = s.bz - s.az;
      const t = clamp(((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      const d = Math.hypot(x - s.ax - dx * t, z - s.az - dz * t);
      if (!best || d - s.hw < best.d - best.hw) best = { d, hw: s.hw, depth: s.depth };
    }
    return best && best.d < best.hw + NALA_REACH ? best : null;
  }

  /** Real terrain with the dry nala beds cut in (flat sandy bottom, eased banks). Deepest cut wins, so joins stay continuous. */
  height(x: number, z: number): number {
    let cut = 0;
    for (const s of this.nalaGrid.get(Math.floor(z / NALA_CELL) * 100003 + Math.floor(x / NALA_CELL)) ?? []) {
      const dx = s.bx - s.ax;
      const dz = s.bz - s.az;
      const t = clamp(((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      const k = clamp(Math.hypot(x - s.ax - dx * t, z - s.az - dz * t) / (s.hw + 14), 0, 1);
      cut = Math.max(cut, s.depth * (1 - k * k) * (1 - k * k));
    }
    return this.dem(x, z) - cut;
  }

  /** Farm parcel at a point, or null on hills, in village cores and in nala beds. */
  field(x: number, z: number): Field | null {
    if (this.weight(x, z) < 0.6) return null;
    for (const p of this.hubs) if ((x - p.x) ** 2 + (z - p.z) ** 2 < p.r * p.r) return null;
    const n = this.nala(x, z);
    if (n && n.d < n.hw + 6) return null;
    const slope = Math.hypot(this.dem(x + 6, z) - this.dem(x - 6, z), this.dem(x, z + 6) - this.dem(x, z - 6)) / 12;
    if (slope > 0.09) return null;

    const S = 320;
    const sx = Math.floor(x / S);
    const sz = Math.floor(z / S);
    const rot = 0.45 + (hash(sx, sz, 1) - 0.5) * 0.9;
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    const u = x * c - z * s;
    const v = x * s + z * c;
    const w = 26 + 34 * hash(sx, sz, 2);
    const iu = Math.floor(u / w);
    const L = 70 + 80 * hash(sx, iu, 3);
    const off = hash(iu, sz, 4) * L;
    const iv = Math.floor((v + off) / L);
    const bund = Math.min(u - iu * w, (iu + 1) * w - u, v + off - iv * L, (iv + 1) * L - v - off);
    const r = hash(sx * 977 + iu, sz * 613 + iv, 5);
    const wet = n !== null || this.nearNala(x, z) || (this.irrigated !== null && Math.hypot(x - this.irrigated.x, z - this.irrigated.z) < IRRIGATED_RADIUS);
    let crop: number;
    if (wet && r < 0.32) crop = Crop.Sugarcane;
    else {
      const q = wet ? (r - 0.32) / 0.68 : r;
      crop =
        q < 0.27 ? Crop.Onion
        : q < 0.52 ? Crop.Fallow
        : q < 0.7 ? Crop.Pomegranate
        : q < 0.82 ? Crop.Wheat
        : q < 0.9 ? Crop.Grapes
        : Crop.Ploughed;
    }
    return { crop, bund, rot, u: u - iu * w, v: v + off - iv * L };
  }

  /** Within irrigation reach of a nala (sugarcane country). */
  private nearNala(x: number, z: number): boolean {
    for (const [dx, dz] of [[90, 0], [-90, 0], [0, 90], [0, -90]]) if (this.nala(x + dx, z + dz)) return true;
    return false;
  }
}

/** Catmull-Rom through p1..p2. */
function cr(p0: number, p1: number, p2: number, p3: number, t: number): number {
  return p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
}
