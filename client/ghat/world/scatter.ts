import { mulberry32 } from "../core/noise";
import { Crop } from "../regions/region";
import { dryness, fieldAt, gaothanWeight, nalaAt, REGIONS } from "../regions/registry";
import { newHit } from "../roads/network";
import type { Terrain } from "../terrain/terrain";
import { coastX, escarpmentT, forestDensity, SEA_LEVEL, WORLD } from "./layout";
import { riverAt } from "./rivers";

export const SCATTER_CELL = 64;

export const Kind = { Broadleaf: 0, Tall: 1, Bush: 2, Palm: 3, Rock: 4, DryTree: 5, Babul: 6, Pomegranate: 7, Vine: 8, Cane: 9, Banana: 10 } as const;
export const KIND_COUNT = 11;

/** Stride of one scatter item: x, y, z, scale, rotation, kind, tint. */
export const STRIDE = 7;

/** Trunk/boulder radius for collisions; bushes and crops are driven through. */
export function colliderRadius(kind: number, scale: number): number {
  switch (kind) {
    case Kind.Broadleaf: return 0.45 * scale;
    case Kind.Tall: return 0.32 * scale;
    case Kind.Palm: return 0.24 * scale;
    case Kind.Rock: return 0.9 * scale;
    case Kind.DryTree: return 0.4 * scale;
    case Kind.Babul: return 0.2 * scale;
    default: return 0;
  }
}

function cellSeed(cx: number, cz: number): number {
  return (Math.imul(cx + 1013, 73856093) ^ Math.imul(cz + 2027, 19349663)) >>> 0;
}

/**
 * Everything that grows or lies in one 64 m cell. Pure and deterministic: the renderer (in a
 * worker) and the physics (on demand) both call it and get identical trees.
 */
export function scatterCell(terrain: Terrain, cx: number, cz: number): Float32Array {
  const x0 = WORLD.minX + cx * SCATTER_CELL;
  const z0 = WORLD.minZ + cz * SCATTER_CELL;
  const rng = mulberry32(cellSeed(cx, cz));
  const mid = forestDensity(x0 + 32, z0 + 32);
  const dry = dryness(x0 + 32, z0 + 32);
  const candidates = Math.round((14 + mid * 42) * (1 - dry));
  const out: number[] = [];
  const hit = newHit();
  for (let k = 0; k < candidates; k++) {
    const x = x0 + rng() * SCATTER_CELL;
    const z = z0 + rng() * SCATTER_CELL;
    const r1 = rng();
    const r2 = rng();
    const r3 = rng();
    const r4 = rng();
    const dens = forestDensity(x, z);
    const isRock = r1 < 0.04;
    if (!isRock && r1 > dens * 0.95 + 0.04) continue;
    const road = terrain.net.nearest(x, z, 14, hit);
    if (road && road.dist < road.road.flat + (isRock ? 2 : 3.5)) continue;
    const y = terrain.height(x, z);
    if (y < SEA_LEVEL + 1.2) continue;
    const river = riverAt(x, z);
    if (river && river.d < river.halfW + (isRock ? -1 : 2)) continue;
    if (terrain.settlements.blocked(x, z, isRock ? 1 : 2.5)) continue;
    const slope = Math.max(Math.abs(terrain.height(x + 2, z) - y), Math.abs(terrain.height(x, z + 2) - y)) / 2;
    if (slope > (isRock ? 1.4 : 0.85)) continue;
    let kind: number;
    if (isRock) kind = Kind.Rock;
    else {
      const coastal = y < 45 && x < coastX(z) + 1500 && escarpmentT(x, z) < 0.1;
      if (coastal && r2 < 0.6) kind = Kind.Palm;
      else if (r2 < 0.22 + 0.2 * (1 - dens)) kind = Kind.Bush;
      else if (r2 < 0.55) kind = Kind.Tall;
      else kind = Kind.Broadleaf;
    }
    const scale = kind === Kind.Rock ? 0.6 + r3 * 1.4 : 0.75 + r3 * 0.6;
    out.push(x, y, z, scale, r4 * Math.PI * 2, kind, rng());
  }
  if (dry > 0) dryScatter(terrain, x0, z0, dry, rng, out);
  return new Float32Array(out);
}

/** Dry-deciduous Deccan: scrub and babul on the hills, neem and mango on bunds and by nalas, crop rows in the fields. */
function dryScatter(terrain: Terrain, x0: number, z0: number, dry: number, rng: () => number, out: number[]) {
  const hit = newHit();
  const clear = (x: number, z: number, pad: number) => {
    const road = terrain.net.nearest(x, z, 14, hit);
    if (road && road.dist < road.road.flat + pad) return false;
    if (terrain.settlements.blocked(x, z, pad * 0.7)) return false;
    const n = nalaAt(x, z);
    return !(n && n.d < n.hw + 1);
  };
  const hubs = REGIONS.flatMap((r) => r.region.data.places);
  const n = Math.round(16 * dry);
  for (let k = 0; k < n; k++) {
    const x = x0 + rng() * SCATTER_CELL;
    const z = z0 + rng() * SCATTER_CELL;
    const r1 = rng();
    const r2 = rng();
    const r3 = rng();
    const r4 = rng();
    const tint = rng();
    const f = fieldAt(x, z);
    const nala = nalaAt(x, z);
    const byNala = nala !== null && nala.d > nala.hw + 3 && nala.d < nala.hw + 30;
    const inVillage = hubs.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < 260 * 260);
    let kind: number;
    let scale: number;
    if (byNala) {
      if (r1 > 0.55) continue;
      kind = r2 < 0.55 ? Kind.DryTree : Kind.Babul;
      scale = 0.9 + r3 * 0.7;
    } else if (f) {
      // Lone trees along the bunds.
      if (f.bund > 2.5 || r1 > 0.35) continue;
      kind = r2 < 0.6 ? Kind.DryTree : Kind.Babul;
      scale = 0.8 + r3 * 0.6;
    } else if (gaothanWeight(x, z) > 0) {
      // Neem and mango over the yards, coconut palms and banana clumps between the houses.
      if (r1 > 0.45) continue;
      kind = r2 < 0.45 ? Kind.DryTree : r2 < 0.65 ? Kind.Palm : Kind.Banana;
      scale = kind === Kind.Palm ? 0.65 + r3 * 0.35 : 0.9 + r3 * 0.6;
    } else if (inVillage) {
      if (r1 > 0.22) continue;
      kind = Kind.DryTree;
      scale = 1.1 + r3 * 0.9;
    } else {
      if (r1 > 0.6) continue;
      kind = r2 < 0.12 ? Kind.Rock : r2 < 0.62 ? Kind.Bush : r2 < 0.88 ? Kind.Babul : Kind.DryTree;
      scale = kind === Kind.Rock ? 0.5 + r3 * 1.2 : kind === Kind.Bush ? 0.6 + r3 * 0.5 : 0.75 + r3 * 0.5;
    }
    const isRock = kind === Kind.Rock;
    if (!clear(x, z, isRock ? 2 : 3.5)) continue;
    const y = terrain.height(x, z);
    const slope = Math.max(Math.abs(terrain.height(x + 2, z) - y), Math.abs(terrain.height(x, z + 2) - y)) / 2;
    if (slope > (isRock ? 1.4 : 0.85)) continue;
    out.push(x, y, z, scale, r4 * Math.PI * 2, kind, tint);
  }
  if (dry < 0.9) return;

  // Orchards, vineyards and cane: rows on a lattice in each parcel's own frame.
  const probe = fieldAt(x0 + 32, z0 + 32) ?? fieldAt(x0 + 8, z0 + 8) ?? fieldAt(x0 + 56, z0 + 56);
  if (!probe) return;
  const c = Math.cos(probe.rot);
  const s = Math.sin(probe.rot);
  for (const [du, dv, crop, kind, sc] of [
    [5, 4, Crop.Pomegranate, Kind.Pomegranate, 1],
    [3.4, 3, Crop.Grapes, Kind.Vine, 1],
    [3.2, 3.2, Crop.Sugarcane, Kind.Cane, 1],
  ] as const) {
    // World → parcel frame matches RealRegion.field: u = x·c − z·s, v = x·s + z·c.
    let uMin = Infinity, uMax = -Infinity, vMin = Infinity, vMax = -Infinity;
    for (const [x, z] of [[x0, z0], [x0 + 64, z0], [x0, z0 + 64], [x0 + 64, z0 + 64]]) {
      const u = x * c - z * s;
      const v = x * s + z * c;
      uMin = Math.min(uMin, u); uMax = Math.max(uMax, u); vMin = Math.min(vMin, v); vMax = Math.max(vMax, v);
    }
    for (let u = Math.ceil(uMin / du) * du; u < uMax; u += du)
      for (let v = Math.ceil(vMin / dv) * dv; v < vMax; v += dv) {
        const x = u * c + v * s;
        const z = -u * s + v * c;
        if (x < x0 || x >= x0 + 64 || z < z0 || z >= z0 + 64) continue;
        const f = fieldAt(x, z);
        if (!f || f.crop !== crop || f.bund < 2 || Math.abs(f.rot - probe.rot) > 1e-6) continue;
        if (!clear(x, z, 2.5)) continue;
        out.push(x, terrain.height(x, z), z, sc * (0.85 + rng() * 0.3), probe.rot, kind, rng());
      }
  }
}

export function cellIndex(v: number): number {
  return Math.floor((v - WORLD.minX) / SCATTER_CELL);
}
