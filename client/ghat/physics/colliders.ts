import { bridgeHalfWidth, type RoadNet, STRUCT_BRIDGE, STRUCT_NONE, TUNNEL_HEIGHT, tunnelHalfWidth } from "../roads/network";
import type { Terrain } from "../terrain/terrain";
import { WORLD } from "../world/layout";
import { colliderRadius, SCATTER_CELL, scatterCell, STRIDE } from "../world/scatter";
import { SITE_FOOTPRINTS, type Site, siteOutline } from "../world/settlements";

export interface Wall {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  /** Unit normal toward the open (road) side. */
  nx: number;
  nz: number;
  len: number;
  /** Base height and height of the wall. */
  y: number;
  h: number;
}

export interface Circle {
  x: number;
  z: number;
  y: number;
  r: number;
  h: number;
}

const CELL = 32;
const GRID = (WORLD.maxX - WORLD.minX) / CELL;

/** Parapet walls along every flagged road edge, offset just inside the shoulder. */
export function parapetWalls(net: RoadNet): Wall[] {
  const walls: Wall[] = [];
  for (const r of net.roads) {
    for (const [side, arr] of [[1, r.parL], [-1, r.parR]] as const) {
      for (let i = 0; i < r.n - 1; i++) {
        if (!arr[i] || !arr[i + 1]) continue;
        const lat = side * (r.flat - 0.15);
        const a = r.point(i, lat);
        const b = r.point(i + 1, lat);
        const h = r.h[i];
        walls.push({
          ax: a.x, az: a.z, bx: b.x, bz: b.z,
          nx: -side * Math.cos(h), nz: side * Math.sin(h),
          len: Math.hypot(b.x - a.x, b.z - a.z),
          y: a.y - 0.06 * r.spec.shoulder, h: 0.95,
        });
      }
    }
  }
  return walls;
}

/** Bridge railings and tunnel bore walls. */
export function structureWalls(net: RoadNet): Wall[] {
  const walls: Wall[] = [];
  for (const r of net.roads) {
    for (let i = 0; i < r.n - 1; i++) {
      const kind = r.struct[i] && r.struct[i + 1] ? r.struct[i] : STRUCT_NONE;
      if (kind === STRUCT_NONE) continue;
      const half = kind === STRUCT_BRIDGE ? bridgeHalfWidth(r) : tunnelHalfWidth(r);
      const h = r.h[i];
      for (const side of [1, -1]) {
        const a = r.point(i, side * half);
        const b = r.point(i + 1, side * half);
        walls.push({
          ax: a.x, az: a.z, bx: b.x, bz: b.z,
          nx: -side * Math.cos(h), nz: side * Math.sin(h),
          len: Math.hypot(b.x - a.x, b.z - a.z),
          y: Math.min(a.y, b.y), h: kind === STRUCT_BRIDGE ? 1.1 : TUNNEL_HEIGHT,
        });
      }
    }
  }
  return walls;
}

/** Four outward-facing walls around every building. */
export function siteWalls(settlements: { sites: readonly Site[] }): Wall[] {
  const walls: Wall[] = [];
  for (const s of settlements.sites) {
    const pts = siteOutline(s);
    const f = SITE_FOOTPRINTS[s.kind];
    for (let k = 0; k < 4; k++) {
      const [ax, az] = pts[k];
      const [bx, bz] = pts[(k + 1) % 4];
      const len = Math.hypot(bx - ax, bz - az);
      // Outward normal: away from the building centre.
      let nx = (bz - az) / len;
      let nz = -(bx - ax) / len;
      if ((ax - s.x) * nx + (az - s.z) * nz < 0) {
        nx = -nx;
        nz = -nz;
      }
      walls.push({ ax, az, bx, bz, nx, nz, len, y: s.y - 0.8, h: f.height + 0.8 });
    }
  }
  return walls;
}

/** Static obstacles the bus can hit, queried by area. */
export class Colliders {
  private wallGrid = new Map<number, number[]>();
  private circleCache = new Map<number, Circle[]>();

  constructor(private terrain: Terrain, readonly walls: Wall[]) {
    walls.forEach((w, idx) => {
      const x0 = Math.floor((Math.min(w.ax, w.bx) - WORLD.minX) / CELL);
      const x1 = Math.floor((Math.max(w.ax, w.bx) - WORLD.minX) / CELL);
      const z0 = Math.floor((Math.min(w.az, w.bz) - WORLD.minZ) / CELL);
      const z1 = Math.floor((Math.max(w.az, w.bz) - WORLD.minZ) / CELL);
      for (let cz = z0; cz <= z1; cz++) {
        for (let cx = x0; cx <= x1; cx++) {
          const key = cz * GRID + cx;
          let list = this.wallGrid.get(key);
          if (!list) this.wallGrid.set(key, (list = []));
          list.push(idx);
        }
      }
    });
  }

  /** Walls whose cells overlap the square of half-size r around (x, z), without duplicates. */
  wallsNear(x: number, z: number, r: number, out: Wall[]): Wall[] {
    out.length = 0;
    const seen = new Set<number>();
    const x0 = Math.floor((x - r - WORLD.minX) / CELL);
    const x1 = Math.floor((x + r - WORLD.minX) / CELL);
    const z0 = Math.floor((z - r - WORLD.minZ) / CELL);
    const z1 = Math.floor((z + r - WORLD.minZ) / CELL);
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        const list = this.wallGrid.get(cz * GRID + cx);
        if (!list) continue;
        for (const i of list) {
          if (seen.has(i)) continue;
          seen.add(i);
          out.push(this.walls[i]);
        }
      }
    }
    return out;
  }

  circlesNear(x: number, z: number, r: number, out: Circle[]): Circle[] {
    out.length = 0;
    const x0 = Math.floor((x - r - WORLD.minX) / SCATTER_CELL);
    const x1 = Math.floor((x + r - WORLD.minX) / SCATTER_CELL);
    const z0 = Math.floor((z - r - WORLD.minZ) / SCATTER_CELL);
    const z1 = Math.floor((z + r - WORLD.minZ) / SCATTER_CELL);
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        for (const c of this.cell(cx, cz)) {
          if (Math.abs(c.x - x) < r + c.r && Math.abs(c.z - z) < r + c.r) out.push(c);
        }
      }
    }
    return out;
  }

  private cell(cx: number, cz: number): Circle[] {
    const key = cz * 1000 + cx;
    let list = this.circleCache.get(key);
    if (list) return list;
    if (this.circleCache.size > 600) this.circleCache.clear();
    const items = scatterCell(this.terrain, cx, cz);
    list = [];
    for (let i = 0; i < items.length; i += STRIDE) {
      const r = colliderRadius(items[i + 5], items[i + 3]);
      if (r > 0) list.push({ x: items[i], y: items[i + 1], z: items[i + 2], r, h: items[i + 5] === 4 ? 1.2 * items[i + 3] : 8 });
    }
    this.circleCache.set(key, list);
    return list;
  }
}
