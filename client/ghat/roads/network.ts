import { clamp, wrapPi } from "../core/noise";
import { rawHeight, WORLD } from "../world/layout";
import { riverAt } from "../world/rivers";

export type RoadKind = "highway" | "ghat" | "village" | "dirt";

export interface KindSpec {
  /** Half width of the carriageway. */
  hw: number;
  shoulder: number;
  /** Max |dy/ds| on straights; hairpins get a fraction of it. */
  grade: number;
  /** Height smoothing window in samples (each 4 m). Dirt follows the land more closely. */
  smooth: number;
  parapets: boolean;
  /** Tyre friction multiplier on the carriageway. */
  mu: number;
}

export const KINDS: Record<RoadKind, KindSpec> = {
  highway: { hw: 3.5, shoulder: 1.4, grade: 0.09, smooth: 30, parapets: true, mu: 1 },
  ghat: { hw: 3.1, shoulder: 1.0, grade: 0.1, smooth: 22, parapets: true, mu: 1 },
  village: { hw: 2.6, shoulder: 0.8, grade: 0.11, smooth: 14, parapets: false, mu: 0.95 },
  dirt: { hw: 2.2, shoulder: 0.6, grade: 0.16, smooth: 7, parapets: false, mu: 0.72 },
};

export const SPACING = 4;

export const STRUCT_NONE = 0;
export const STRUCT_BRIDGE = 1;
export const STRUCT_TUNNEL = 2;
/** Clear height inside tunnels, road surface to crown. */
export const TUNNEL_HEIGHT = 6.4;
/** Half width of a tunnel bore at the road surface. */
export function tunnelHalfWidth(r: Road): number {
  return r.spec.hw + r.spec.shoulder + 0.8;
}
/** Half width of a bridge deck between the railings. */
export function bridgeHalfWidth(r: Road): number {
  return r.flat - 0.15;
}
/** Fills deeper than this become bridges; cuts deeper than TUNNEL_CUT (over TUNNEL_MIN samples) become tunnels. */
const BRIDGE_FILL = 12;
const TUNNEL_CUT = 36;
const TUNNEL_MIN = 20;
/** How far a road reshapes the land around it (embankments, cuttings). */
export const INFLUENCE = 52;
const CELL = 32;
const GRID_X = Math.ceil((WORLD.maxX - WORLD.minX) / CELL);
const GRID_Z = Math.ceil((WORLD.maxZ - WORLD.minZ) / CELL);

export interface RoadDef {
  name: string;
  kind: RoadKind;
  /** Polyline, roughly evenly spaced. */
  pts: { x: number; z: number }[];
  /** Destination shown on km stones. */
  to?: string;
  from?: string;
  /** Overrides of the kind's spec for real roads (width, edge walls). */
  spec?: Partial<KindSpec>;
}

export interface KmStone {
  road: number;
  i: number;
  side: number;
  text: string;
  km: number;
}

export class Road {
  readonly n: number;
  readonly x: Float64Array;
  readonly z: Float64Array;
  readonly y: Float64Array;
  /** Heading: direction (sin h, cos h). */
  readonly h: Float64Array;
  readonly k: Float64Array;
  readonly s: Float64Array;
  /** Parapet on the left (+lateral) / right (-lateral) edge. */
  readonly parL: Uint8Array;
  readonly parR: Uint8Array;
  /** Structure under each sample: STRUCT_NONE, STRUCT_BRIDGE or STRUCT_TUNNEL. */
  readonly struct: Uint8Array;
  readonly spec: KindSpec;
  readonly length: number;

  constructor(readonly id: number, readonly name: string, readonly kind: RoadKind, pts: { x: number; z: number }[], readonly to = "", readonly from = "", spec?: Partial<KindSpec>) {
    this.spec = spec ? { ...KINDS[kind], ...spec } : KINDS[kind];
    const rs = resample(pts, SPACING);
    const n = rs.length;
    this.n = n;
    this.x = new Float64Array(n);
    this.z = new Float64Array(n);
    this.y = new Float64Array(n);
    this.h = new Float64Array(n);
    this.k = new Float64Array(n);
    this.s = new Float64Array(n);
    this.parL = new Uint8Array(n);
    this.parR = new Uint8Array(n);
    this.struct = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      this.x[i] = rs[i].x;
      this.z[i] = rs[i].z;
      this.s[i] = i * SPACING;
    }
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1);
      const b = Math.min(n - 1, i + 1);
      this.h[i] = Math.atan2(this.x[b] - this.x[a], this.z[b] - this.z[a]);
    }
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 2);
      const b = Math.min(n - 1, i + 2);
      this.k[i] = b > a ? wrapPi(this.h[b] - this.h[a]) / ((b - a) * SPACING) : 0;
    }
    this.length = (n - 1) * SPACING;
  }

  /** Point on the road at sample i with a lateral offset (+ = left of travel). */
  point(i: number, lateral: number): { x: number; y: number; z: number; h: number } {
    const j = clamp(Math.round(i), 0, this.n - 1);
    const h = this.h[j];
    return { x: this.x[j] + Math.cos(h) * lateral, y: this.y[j], z: this.z[j] - Math.sin(h) * lateral, h };
  }

  get flat(): number {
    return this.spec.hw + this.spec.shoulder;
  }
}

/** Evenly re-spaces a polyline. */
export function resample(pts: { x: number; z: number }[], step: number): { x: number; z: number }[] {
  const out = [{ x: pts[0].x, z: pts[0].z }];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const ax = pts[i - 1].x;
    const az = pts[i - 1].z;
    const dx = pts[i].x - ax;
    const dz = pts[i].z - az;
    const len = Math.hypot(dx, dz);
    let d = step - carry;
    while (d <= len) {
      out.push({ x: ax + (dx * d) / len, z: az + (dz * d) / len });
      d += step;
    }
    carry = len - (d - step);
  }
  const last = pts[pts.length - 1];
  const tail = out[out.length - 1];
  if (Math.hypot(last.x - tail.x, last.z - tail.z) > step * 0.4) out.push({ x: last.x, z: last.z });
  return out;
}

export interface RoadHit {
  road: Road;
  /** Segment start sample. */
  i: number;
  t: number;
  /** Signed distance from the centreline, + = left of travel. */
  lateral: number;
  dist: number;
  y: number;
  h: number;
  s: number;
}

export function newHit(): RoadHit {
  return { road: null as unknown as Road, i: 0, t: 0, lateral: 0, dist: Infinity, y: 0, h: 0, s: 0 };
}

/** All roads plus a uniform grid of segments for constant-time proximity queries. */
export class RoadNet {
  readonly roads: Road[] = [];
  readonly kmStones: KmStone[] = [];
  private segRoad: Int32Array = new Int32Array(0);
  private segI: Int32Array = new Int32Array(0);
  private cellStart: Int32Array = new Int32Array(0);
  private cellItems: Int32Array = new Int32Array(0);

  /** Adds roads in order; each road's ends snap and pin to any earlier road they touch. */
  build(defs: RoadDef[]) {
    for (const def of defs) {
      const road = new Road(this.roads.length, def.name, def.kind, def.pts, def.to, def.from, def.spec);
      this.assignHeights(road);
      this.roads.push(road);
      this.index();
    }
    for (const r of this.roads) this.markStructures(r);
    for (const r of this.roads) this.markParapets(r);
    this.placeKmStones();
  }

  private assignHeights(r: Road) {
    const n = r.n;
    const raw = new Float64Array(n);
    for (let i = 0; i < n; i++) raw[i] = Math.max(rawHeight(r.x[i], r.z[i]), 2.5);
    const floor = this.levelRiverCrossings(r, raw);
    // Two box-filter passes give a gently varying target profile.
    let cur = raw;
    for (let pass = 0; pass < 2; pass++) {
      const out = new Float64Array(n);
      const w = r.spec.smooth;
      let acc = 0;
      let cnt = 0;
      for (let i = -w; i < n + w; i++) {
        const add = i + w;
        if (add < n) { acc += cur[add]; cnt++; }
        const rem = i - w - 1;
        if (rem >= 0) { acc -= cur[rem]; cnt--; }
        if (i >= 0 && i < n) out[i] = acc / cnt;
      }
      cur = out;
    }
    const y = r.y;
    y.set(cur);
    const pinned = new Uint8Array(n);
    for (const end of [0, n - 1]) {
      const hit = this.nearest(r.x[end], r.z[end], 18, newHit(), r.id);
      if (hit) {
        y[end] = hit.y;
        pinned[end] = 1;
      }
    }
    const g = new Float64Array(n);
    for (let i = 0; i < n; i++) g[i] = r.spec.grade * (Math.abs(r.k[i]) > 1 / 32 ? 0.55 : 1) * SPACING;
    for (let i = 0; i < n; i++) if (!pinned[i]) y[i] = Math.max(y[i], floor[i]);
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 1; i < n; i++) if (!pinned[i]) y[i] = Math.max(clamp(y[i], y[i - 1] - g[i], y[i - 1] + g[i]), floor[i]);
      for (let i = n - 2; i >= 0; i--) if (!pinned[i]) y[i] = Math.max(clamp(y[i], y[i + 1] - g[i], y[i + 1] + g[i]), floor[i]);
    }
    // Roads never sit below the sea; low causeways stay a little above high tide.
    for (let i = 0; i < n; i++) y[i] = Math.max(y[i], 2.2);
  }

  /** Across a river the target profile spans bank to bank, high enough to clear the monsoon flood. */
  private levelRiverCrossings(r: Road, raw: Float64Array): Float64Array {
    const n = r.n;
    const floor = new Float64Array(n).fill(-Infinity);
    const wet = new Uint8Array(n);
    const water = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const h = riverAt(r.x[i], r.z[i]);
      if (h && h.d < h.halfW + 14) {
        wet[i] = 1;
        water[i] = h.waterY;
      }
    }
    const margin = 6;
    for (let i = 0; i < n; i++) {
      if (!wet[i]) continue;
      let j = i;
      let top = water[i];
      while (j + 1 < n && wet[j + 1]) top = Math.max(top, water[++j]);
      const a = Math.max(0, i - margin);
      const b = Math.min(n - 1, j + margin);
      const deck = top + 5.5;
      const ya = raw[a];
      const yb = raw[b];
      for (let k = a; k <= b; k++) {
        const t = b > a ? (k - a) / (b - a) : 0;
        raw[k] = Math.max(ya + (yb - ya) * t, deck);
      }
      for (let k = i; k <= j; k++) floor[k] = deck;
      i = j;
    }
    return floor;
  }

  /** Bridges over deep fills and rivers, tunnels through deep cuttings — paved roads only. */
  private markStructures(r: Road) {
    if (r.kind === "dirt") return;
    const n = r.n;
    const bridge = new Uint8Array(n);
    const tunnel = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const g = rawHeight(r.x[i], r.z[i]);
      const river = riverAt(r.x[i], r.z[i]);
      const overWater = !!river && river.d < river.halfW + 3;
      bridge[i] = r.y[i] - g > BRIDGE_FILL || overWater ? 1 : 0;
      tunnel[i] = g - r.y[i] > TUNNEL_CUT ? 1 : 0;
    }
    fillRuns(bridge, 4, 1);
    fillRuns(bridge, 4, 0);
    fillRuns(tunnel, 8, 1);
    // Portals sit on gentle curves, with a straight run-in, never on a hairpin.
    for (let i = 0; i < n; i++) {
      if (!tunnel[i]) continue;
      let j = i;
      while (j + 1 < n && tunnel[j + 1]) j++;
      const bent = (k: number) => {
        for (let m = Math.max(0, k - 8); m <= Math.min(n - 1, k + 8); m++) if (Math.abs(r.k[m]) > 1 / 70) return true;
        return false;
      };
      // ...and only where there is solid rock over the crown.
      const covered = (k: number) => rawHeight(r.x[k], r.z[k]) - r.y[k] > TUNNEL_HEIGHT + 5;
      let a = i;
      let b = j;
      while (a <= b && (bent(a) || !covered(a))) tunnel[a++] = 0;
      while (b >= a && (bent(b) || !covered(b))) tunnel[b--] = 0;
      i = j;
    }
    fillRuns(tunnel, TUNNEL_MIN, 0);
    // Keep junction mouths at grade.
    for (const end of [0, n - 1]) {
      for (let k = 0; k < 6; k++) {
        const i = end === 0 ? k : n - 1 - k;
        bridge[i] = 0;
        tunnel[i] = 0;
      }
    }
    for (let i = 0; i < n; i++) r.struct[i] = tunnel[i] ? STRUCT_TUNNEL : bridge[i] ? STRUCT_BRIDGE : STRUCT_NONE;
  }

  /** Parapets wherever the land falls away beside a paved road, joined into continuous runs. */
  private markParapets(r: Road) {
    if (!r.spec.parapets) return;
    for (const [side, arr] of [[1, r.parL], [-1, r.parR]] as const) {
      for (let i = 0; i < r.n; i++) {
        if (r.struct[i] !== STRUCT_NONE) {
          arr[i] = 0;
          continue;
        }
        let drop = 0;
        for (const off of [3, 8]) {
          const p = r.point(i, side * (r.flat + off));
          drop = Math.max(drop, r.y[i] - rawHeight(p.x, p.z) - off * 0.25);
        }
        arr[i] = drop > 2.2 ? 1 : 0;
      }
      fillRuns(arr, 4, 1);
      fillRuns(arr, 5, 0);
      // Keep parapets clear of junction mouths.
      for (let i = 0; i < r.n; i++) {
        if (!arr[i]) continue;
        const p = r.point(i, side * (r.flat + 2));
        const other = this.nearest(p.x, p.z, r.flat + 1.5, newHit(), r.id);
        if (other && other.road.id !== r.id) arr[i] = 0;
      }
    }
  }

  private placeKmStones() {
    for (const r of this.roads) {
      if (r.kind === "dirt" || !r.to) continue;
      const total = Math.round(r.length / 1000);
      for (let km = 1; km * 1000 < r.length - 300; km++) {
        const i = Math.round((km * 1000) / SPACING);
        this.kmStones.push({ road: r.id, i, side: 1, text: r.to, km: Math.max(1, total - km) });
      }
    }
  }

  private index() {
    let segCount = 0;
    for (const r of this.roads) segCount += r.n - 1;
    this.segRoad = new Int32Array(segCount);
    this.segI = new Int32Array(segCount);
    const buckets = new Map<number, number[]>();
    let s = 0;
    for (const r of this.roads) {
      for (let i = 0; i < r.n - 1; i++, s++) {
        this.segRoad[s] = r.id;
        this.segI[s] = i;
        const minX = Math.min(r.x[i], r.x[i + 1]) - INFLUENCE;
        const maxX = Math.max(r.x[i], r.x[i + 1]) + INFLUENCE;
        const minZ = Math.min(r.z[i], r.z[i + 1]) - INFLUENCE;
        const maxZ = Math.max(r.z[i], r.z[i + 1]) + INFLUENCE;
        for (let cz = cellZ(minZ); cz <= cellZ(maxZ); cz++) {
          for (let cx = cellX(minX); cx <= cellX(maxX); cx++) {
            const key = cz * GRID_X + cx;
            let b = buckets.get(key);
            if (!b) buckets.set(key, (b = []));
            b.push(s);
          }
        }
      }
    }
    const cells = GRID_X * GRID_Z;
    this.cellStart = new Int32Array(cells + 1);
    let total = 0;
    for (const b of buckets.values()) total += b.length;
    this.cellItems = new Int32Array(total);
    let o = 0;
    for (let c = 0; c < cells; c++) {
      this.cellStart[c] = o;
      const b = buckets.get(c);
      if (b) for (const v of b) this.cellItems[o++] = v;
    }
    this.cellStart[cells] = o;
  }

  /**
   * Visits every road segment within INFLUENCE of (x, z). The callback gets the projection
   * onto that segment (t clamped to it, tRaw not); return true to stop early.
   */
  forEachNear(x: number, z: number, cb: (road: Road, i: number, t: number, lateral: number, dist: number, tRaw: number) => boolean | void) {
    const cx = cellX(x);
    const cz = cellZ(z);
    if (cx < 0 || cz < 0 || cx >= GRID_X || cz >= GRID_Z) return;
    const c = cz * GRID_X + cx;
    for (let k = this.cellStart[c]; k < this.cellStart[c + 1]; k++) {
      const s = this.cellItems[k];
      const r = this.roads[this.segRoad[s]];
      const i = this.segI[s];
      const ax = r.x[i];
      const az = r.z[i];
      const dx = r.x[i + 1] - ax;
      const dz = r.z[i + 1] - az;
      const len2 = dx * dx + dz * dz || 1;
      const tRaw = ((x - ax) * dx + (z - az) * dz) / len2;
      const t = clamp(tRaw, 0, 1);
      const px = x - (ax + dx * t);
      const pz = z - (az + dz * t);
      const dist = Math.hypot(px, pz);
      if (dist > INFLUENCE) continue;
      // Left normal of the segment is (dz, -dx) / len.
      const lateral = (px * dz - pz * dx) >= 0 ? dist : -dist;
      if (cb(r, i, t, lateral, dist, tRaw)) return;
    }
  }

  /** Nearest road centreline within maxDist; `skip` ignores one road id. */
  nearest(x: number, z: number, maxDist: number, out: RoadHit, skip = -1): RoadHit | null {
    out.dist = Infinity;
    let found = false;
    this.forEachNear(x, z, (r, i, t, lateral, dist) => {
      if (r.id === skip || dist >= out.dist || dist > maxDist) return;
      found = true;
      out.road = r;
      out.i = i;
      out.t = t;
      out.lateral = lateral;
      out.dist = dist;
    });
    if (!found) return null;
    const r = out.road;
    const i = out.i;
    out.y = r.y[i] + (r.y[i + 1] - r.y[i]) * out.t;
    out.h = r.h[i] + wrapPi(r.h[i + 1] - r.h[i]) * out.t;
    out.s = r.s[i] + SPACING * out.t;
    return out;
  }
}

const cellX = (x: number) => Math.floor((x - WORLD.minX) / CELL);
const cellZ = (z: number) => Math.floor((z - WORLD.minZ) / CELL);

/** Sets runs of `!value` shorter than `min` (bounded by `value` on both sides) to `value`. */
function fillRuns(a: Uint8Array, min: number, value: number) {
  let i = 0;
  while (i < a.length) {
    if (a[i] === value) { i++; continue; }
    let j = i;
    while (j < a.length && a[j] !== value) j++;
    if (j - i < min && i > 0 && j < a.length) a.fill(value, i, j);
    i = j;
  }
}
