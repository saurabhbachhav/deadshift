import { clamp, fbm, smoothstep } from "../core/noise";
import {
  bridgeHalfWidth,
  INFLUENCE,
  KINDS,
  SPACING,
  STRUCT_BRIDGE,
  STRUCT_TUNNEL,
  TUNNEL_HEIGHT,
  tunnelHalfWidth,
  type Road,
  type RoadNet,
} from "../roads/network";
import { escarpmentT, forestDensity, rideHeight, SEA_LEVEL } from "../world/layout";
import { riverAt } from "../world/rivers";
import { Settlements } from "../world/settlements";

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

/**
 * Ground beside a road stays below it this far past the paved edge: the drawn terrain has a
 * vertex every 4 m, so a cutting that rose any sooner showed through the road as earth wedges.
 */
const VERGE = 4;
/** Hairpins keep their bank close: it is what holds a bus that runs wide. */
const HAIRPIN_VERGE = 1.5;
const HAIRPIN_RADIUS = 25;
/** How fast the cutting may climb beyond the verge; squared, so hills and tunnel roofs further off are untouched. */
const CUT_RISE = 1.5;

/** Ground cut down to the roadside ceiling, except where a building pad holds it. */
function dug(y: number, ceiling: number, pad: number): number {
  return y > ceiling ? ceiling + (y - ceiling) * Math.min(1, pad * 8) : y;
}

/** The land as driven and rendered: raw relief with every road cut and filled into it. */
/** Height of the trimmed hillside over a portal, above the road. */
export const PORTAL_SHELF = TUNNEL_HEIGHT + 1.8;
/** Tunnel segments this close (in samples) to either end carry the shelf. */
const SHELF_SEGS = 2;

function nearPortal(r: Road, i: number): boolean {
  return r.struct[i - SHELF_SEGS] !== STRUCT_TUNNEL || r.struct[i + 1 + SHELF_SEGS] !== STRUCT_TUNNEL;
}

/** One end of a tunnel: where the bore meets the open cut. */
export interface Portal {
  road: Road;
  /** First (or last) tunnel sample. */
  i: number;
  x: number;
  y: number;
  z: number;
  /** Heading pointing into the hill. */
  h: number;
  half: number;
}

export function findPortals(net: RoadNet): Portal[] {
  const out: Portal[] = [];
  for (const r of net.roads) {
    for (let i = 0; i < r.n; i++) {
      if (r.struct[i] !== STRUCT_TUNNEL) continue;
      let j = i;
      while (j + 1 < r.n && r.struct[j + 1] === STRUCT_TUNNEL) j++;
      out.push({ road: r, i, x: r.x[i], y: r.y[i], z: r.z[i], h: r.h[i], half: tunnelHalfWidth(r) });
      out.push({ road: r, i: j, x: r.x[j], y: r.y[j], z: r.z[j], h: r.h[j] + Math.PI, half: tunnelHalfWidth(r) });
      i = j;
    }
  }
  return out;
}

export interface StructHit {
  y: number;
  dist: number;
  road: Road;
  kind: number;
  /** dy/ds along the road. */
  slope: number;
  h: number;
}

export class Terrain {
  private carveOut: Carve = { y: 0, w: 0, road: null, onPaved: false };
  private structOut: StructHit = { y: 0, dist: 0, road: null as unknown as Road, kind: 0, slope: 0, h: 0 };

  readonly portals: Portal[];
  /** Towns, villages and wayside buildings; laid out on the land before their pads are levelled. */
  readonly settlements: Settlements;
  private padsReady = false;

  constructor(readonly net: RoadNet) {
    this.portals = findPortals(net);
    this.settlements = new Settlements(net, this);
    this.padsReady = true;
    this.settlements.standProps();
  }

  height(x: number, z: number): number {
    return this.carve(x, z, rideHeight(x, z)).y;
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
    let ceiling = Infinity;
    this.net.forEachNear(x, z, (r, i, t, _lateral, dist, tRaw) => {
      const cap = tRaw < -1e-6 || tRaw > 1 + 1e-6;
      // Land stops dead at an abutment or portal: the gorge opens, or the hill stands, beyond it.
      if (cap && ((t >= 1 && r.struct[i + 1]) || (t <= 0 && r.struct[i]))) return;
      let y0 = r.y[i] + (r.y[i + 1] - r.y[i]) * t;
      // Bridges span the land and tunnels bore through it; neither reshapes the terrain — except
      // just inside a portal, where the hill is trimmed to a shelf over the headwall.
      const shelf = r.struct[i] === STRUCT_TUNNEL && r.struct[i + 1] === STRUCT_TUNNEL && nearPortal(r, i);
      if (r.struct[i] && r.struct[i + 1] && !shelf) return;
      if (shelf) {
        y0 += PORTAL_SHELF;
        if (raw < y0) return;
      }
      const spec = r.spec;
      const flat = spec.hw + spec.shoulder;
      const verge = Math.abs(r.k[i]) > 1 / HAIRPIN_RADIUS ? HAIRPIN_VERGE : VERGE;
      const over = Math.max(0, dist - spec.hw - verge);
      if (!shelf) ceiling = Math.min(ceiling, y0 - 0.06 * spec.shoulder + over * (CUT_RISE + over));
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
      // On the carriageway a segment's end cap only fills gaps (outside of bends), so the
      // height there is exactly the neighbouring segment's — even where that neighbour is a bridge.
      const wk = w4 * w4 * w4 * (w >= 1 && cap ? 1e-4 : 1);
      sumW += wk;
      sumY += wk * ty;
      if (w > wMax) wMax = w;
      if (dist < bestD && !shelf) {
        bestD = dist;
        best = r;
        paved = dist <= spec.hw + 0.3;
      }
    });
    // Building pads level the land and override embankment blending, easing in just off the formation edge.
    const land = this.padsReady ? this.settlements.pad(x, z, raw) : raw;
    if (wMax <= 0) {
      out.y = dug(land, ceiling, this.padsReady ? this.settlements.padWeight : 0);
      out.w = 0;
      out.road = null;
      out.onPaved = false;
      return out;
    }
    const target = sumY / sumW;
    const padW = this.padsReady ? this.settlements.padWeight : 0;
    const wRoad = wMax * (1 - padW * clamp((1 - wMax) * 8, 0, 1));
    out.y = land + (target - land) * wRoad;
    // Never on a carriageway or its shoulder: a lower hairpin leg must not dig out the one above.
    if (wMax < 1) out.y = dug(out.y, ceiling, padW);
    out.w = wMax;
    out.road = wMax >= 0.999 ? best : null;
    out.onPaved = paved && wMax >= 0.999;
    return out;
  }

  /**
   * The bridge deck or tunnel floor under (x, z) for something at height yHint, if any:
   * a deck counts from a little below it upward, a tunnel floor only from inside the bore.
   */
  structureAt(x: number, z: number, yHint: number, out: StructHit): StructHit | null {
    out.dist = Infinity;
    let found = false;
    this.net.forEachNear(x, z, (r, i, t, _lateral, dist, tRaw) => {
      const kind = r.struct[i] && r.struct[i + 1] ? r.struct[i] : 0;
      if (!kind || dist >= out.dist) return;
      // Nothing past the last pier or the portal.
      if (tRaw < 0 && (tRaw < -0.5 || !(i > 0 && r.struct[i - 1] === kind))) return;
      if (tRaw > 1 && (tRaw > 1.5 || !(i + 2 < r.n && r.struct[i + 2] === kind))) return;
      // Beyond the bore walls (colliders) the floor carries on, so the mountain never shoves the bus up.
      const flat = kind === STRUCT_BRIDGE ? bridgeHalfWidth(r) + 0.3 : tunnelHalfWidth(r) + 3;
      if (dist > flat) return;
      const y = r.y[i] + (r.y[i + 1] - r.y[i]) * t;
      if (kind === STRUCT_BRIDGE ? yHint < y - 3 : yHint > y + TUNNEL_HEIGHT) return;
      found = true;
      out.dist = dist;
      out.y = y;
      out.road = r;
      out.kind = kind;
      out.slope = (r.y[i + 1] - r.y[i]) / SPACING;
      out.h = r.h[i];
    });
    return found ? out : null;
  }

  /** Solid ground below a point at height y: a deck or tunnel floor when there is one. */
  floor(x: number, z: number, y: number): number {
    const land = this.height(x, z);
    const s = this.structureAt(x, z, y, this.structOut);
    if (s && (s.kind === STRUCT_TUNNEL || s.y > land - 0.05)) return s.y;
    return land;
  }

  /** Tunnel crown above a point at height y, or Infinity in the open. */
  ceiling(x: number, z: number, y: number): number {
    const s = this.structureAt(x, z, y, this.structOut);
    return s && s.kind === STRUCT_TUNNEL ? s.y + TUNNEL_HEIGHT : Infinity;
  }

  /** Height, normal and surface at (x, z) — what a tyre feels at height yHint. */
  sample(x: number, z: number, out: GroundSample, yHint = -Infinity): GroundSample {
    if (yHint > -Infinity) {
      const s = this.structureAt(x, z, yHint, this.structOut);
      if (s && (s.kind === STRUCT_TUNNEL || s.y > this.height(x, z) - 0.05)) {
        const gx = Math.sin(s.h) * s.slope;
        const gz = Math.cos(s.h) * s.slope;
        const inv = 1 / Math.hypot(gx, 1, gz);
        out.y = s.y;
        out.nx = -gx * inv;
        out.ny = inv;
        out.nz = -gz * inv;
        out.road = s.road;
        out.surface = "asphalt";
        out.mu = s.road.spec.mu;
        out.drag = 0.012;
        return out;
      }
    }
    const raw = rideHeight(x, z);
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
      const river = riverAt(x, z);
      if (river && river.waterY > c.y + 0.15) {
        // Slippery boulders, and the current drags harder the deeper the wheel sits.
        out.surface = "water";
        out.mu = 0.38;
        out.drag = 0.12 + Math.min(0.6, (river.waterY - c.y) * 0.3);
      }
    }
    return out;
  }

  /** Water surface height at (x, z) in a river, or null when dry. */
  waterAt(x: number, z: number): number | null {
    const river = riverAt(x, z);
    if (!river || river.d > river.halfW + 2) return null;
    return river.waterY;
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
