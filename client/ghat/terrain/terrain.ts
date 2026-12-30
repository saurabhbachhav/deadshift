import { clamp, fbm, smoothstep } from "../core/noise";
import { INFLUENCE, KINDS, type Road, type RoadNet } from "../roads/network";
import { escarpmentT, forestDensity, rawHeight, SEA_LEVEL } from "../world/layout";

export type Surface = "asphalt" | "dirt" | "grass" | "rock" | "mud" | "sand" | "water";

export interface GroundSample {
  y: number;
  nx: number;
  ny: number;
  nz: number;
  surface: Surface;
  /** Friction coefficient before weather. */
  mu: number;
  /** Rolling drag (fraction of load) — soft ground bogs the bus down. */
  drag: number;
  /** Road under the wheel, if any. */
  road: Road | null;
}

export function newGround(): GroundSample {
  return { y: 0, nx: 0, ny: 1, nz: 0, surface: "grass", mu: 0.6, drag: 0.03, road: null };
}

interface Carve {
  y: number;
  /** Max road weight at this point (1 on the carriageway). */
  w: number;
  road: Road | null;
  /** |lateral| relative to the road's paved half width. */
  onPaved: boolean;
}

/** The land as driven and rendered: raw relief with every road cut and filled into it. */
export class Terrain {
  private carveOut: Carve = { y: 0, w: 0, road: null, onPaved: false };

  constructor(readonly net: RoadNet) {}

  height(x: number, z: number): number {
    return this.carve(x, z, rawHeight(x, z)).y;
  }

  /**
   * Blends every nearby road segment's target height. Weighted by w⁴ so the nearest road
   * dominates, but two stacked hairpin legs meet with a smooth embankment instead of a seam.
   */
  carve(x: number, z: number, raw: number): Carve {
    const out = this.carveOut;
    let wMax = 0;
    let sumW = 0;
    let sumY = 0;
    let best: Road | null = null;
    let bestD = Infinity;
    let paved = false;
    this.net.forEachNear(x, z, (r, i, t, lateral, dist) => {
      const spec = r.spec;
      const flat = spec.hw + spec.shoulder;
      const y0 = r.y[i] + (r.y[i + 1] - r.y[i]) * t;
      let w: number;
      let ty = y0;
      if (dist <= flat) {
        w = 1;
        if (dist > spec.hw) ty -= 0.06 * (dist - spec.hw);
      } else {
        const diff = raw - y0;
        // Cuttings stand steeper than fills; both look like the real ghat road edges.
        const bw = clamp(Math.abs(diff) * (diff > 0 ? 0.55 : 1.1), 2.5, INFLUENCE - flat);
        w = 1 - smoothstep(flat, flat + bw, dist);
        ty -= 0.06 * spec.shoulder;
      }
      if (w <= 0) return;
      // On a carriageway only carriageways count; elsewhere a steep power keeps the nearest
      // embankment dominant yet blends evenly midway between two stacked hairpin legs.
      if (w >= 1 && wMax < 1) {
        sumW = 0;
        sumY = 0;
      }
      if (w < 1 && wMax >= 1) return;
      const w2 = w * w;
      const w4 = w2 * w2;
      const wk = w4 * w4 * w4;
      sumW += wk;
      sumY += wk * ty;
      if (w > wMax) wMax = w;
      if (dist < bestD) {
        bestD = dist;
        best = r;
        paved = dist <= spec.hw + 0.3;
      }
      void lateral;
    });
    if (wMax <= 0) {
      out.y = raw;
      out.w = 0;
      out.road = null;
      out.onPaved = false;
      return out;
    }
    const target = sumY / sumW;
    out.y = raw + (target - raw) * wMax;
    out.w = wMax;
    out.road = wMax >= 0.999 ? best : null;
    out.onPaved = paved && wMax >= 0.999;
    return out;
  }

  /** Height, normal and surface at (x, z) — what a tyre feels. */
  sample(x: number, z: number, out: GroundSample): GroundSample {
    const raw = rawHeight(x, z);
    const carved = this.carve(x, z, raw);
    // carve() reuses one scratch object; copy before the normal probes overwrite it.
    const c = { y: carved.y, road: carved.road, onPaved: carved.onPaved };
    out.y = c.y;
    const e = 0.6;
    const hx0 = this.height(x - e, z);
    const hx1 = this.height(x + e, z);
    const hz0 = this.height(x, z - e);
    const hz1 = this.height(x, z + e);
    let nx = hx0 - hx1;
    let ny = 2 * e;
    let nz = hz0 - hz1;
    const inv = 1 / Math.hypot(nx, ny, nz);
    nx *= inv;
    ny *= inv;
    nz *= inv;
    out.nx = nx;
    out.ny = ny;
    out.nz = nz;
    out.road = c.road;
    if (c.road && c.onPaved) {
      const kind = c.road.kind;
      out.surface = kind === "dirt" ? "dirt" : "asphalt";
      out.mu = KINDS[kind].mu;
      out.drag = kind === "dirt" ? 0.025 : 0.012;
    } else if (c.road) {
      out.surface = "dirt";
      out.mu = 0.75;
      out.drag = 0.03;
    } else {
      const s = this.surfaceAt(x, z, c.y, ny);
      out.surface = s;
      out.mu = s === "rock" ? 0.8 : s === "sand" ? 0.5 : s === "mud" ? 0.42 : s === "water" ? 0.3 : 0.6;
      out.drag = s === "mud" ? 0.12 : s === "sand" ? 0.1 : s === "water" ? 0.2 : s === "rock" ? 0.02 : 0.05;
    }
    return out;
  }

  /** Off-road surface classification, shared with terrain colouring. */
  surfaceAt(x: number, z: number, y: number, ny: number): Surface {
    if (y < SEA_LEVEL + 0.4) return "water";
    if (y < SEA_LEVEL + 3.5 && escarpmentT(x, z) < 0.05) return "sand";
    if (ny < 0.72) return "rock";
    const wet = fbm(x / 140, z / 140, 2, 61);
    if (wet > 0.42 && ny > 0.97) return "mud";
    return "grass";
  }

  forest(x: number, z: number): number {
    return forestDensity(x, z);
  }
}
