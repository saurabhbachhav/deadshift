import { mulberry32 } from "../core/noise";
import { newHit } from "../roads/network";
import type { Terrain } from "../terrain/terrain";
import { coastX, escarpmentT, forestDensity, SEA_LEVEL, WORLD_HALF } from "./layout";
import { riverAt } from "./rivers";

export const SCATTER_CELL = 64;

export const Kind = { Broadleaf: 0, Tall: 1, Bush: 2, Palm: 3, Rock: 4 } as const;
export const KIND_COUNT = 5;

/** Stride of one scatter item: x, y, z, scale, rotation, kind, tint. */
export const STRIDE = 7;

/** Trunk/boulder radius for collisions; bushes are driven through. */
export function colliderRadius(kind: number, scale: number): number {
  switch (kind) {
    case Kind.Broadleaf: return 0.45 * scale;
    case Kind.Tall: return 0.32 * scale;
    case Kind.Palm: return 0.24 * scale;
    case Kind.Rock: return 0.9 * scale;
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
  const x0 = -WORLD_HALF + cx * SCATTER_CELL;
  const z0 = -WORLD_HALF + cz * SCATTER_CELL;
  const rng = mulberry32(cellSeed(cx, cz));
  const mid = forestDensity(x0 + 32, z0 + 32);
  const candidates = Math.round(14 + mid * 42);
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
  return new Float32Array(out);
}

export function cellIndex(v: number): number {
  return Math.floor((v + WORLD_HALF) / SCATTER_CELL);
}
