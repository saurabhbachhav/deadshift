import { clamp, fbm, smoothstep, valueNoise } from "../core/noise";
import { dryness } from "../regions/registry";
import { dryGround, troddenEarth, villageEarth } from "../regions/ground";
import { escarpmentT, forestDensity, rideHeight, SEA_LEVEL, WORLD } from "../world/layout";
import { riverAt } from "../world/rivers";
import { PORTAL_SHELF, type Portal, type Terrain } from "./terrain";

export const CHUNK = 256;
export const CHUNKS_X = (WORLD.maxX - WORLD.minX) / CHUNK;
export const CHUNKS_Z = (WORLD.maxZ - WORLD.minZ) / CHUNK;
/** Quads per chunk side for each level of detail. */
export const LOD_SEGS = [64, 32, 16, 8] as const;

export interface ChunkData {
  ix: number;
  iz: number;
  lod: number;
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  uvs: Float32Array;
  minY: number;
  maxY: number;
  /** Own index buffer when the shared one does not fit (holes at tunnel mouths). */
  indices?: Uint32Array;
}

export function chunkOrigin(ix: number, iz: number): [number, number] {
  return [WORLD.minX + ix * CHUNK, WORLD.minZ + iz * CHUNK];
}

/** Grid vertices plus a skirt ring hanging below the edge to hide LOD cracks. */
export function vertexCount(segs: number): number {
  return (segs + 1) * (segs + 1) + 4 * (segs + 1);
}

/** Shared index buffer for a given LOD (grid + skirts). */
export function chunkIndices(segs: number): Uint32Array {
  const n = segs + 1;
  const idx: number[] = [];
  for (let j = 0; j < segs; j++) {
    for (let i = 0; i < segs; i++) {
      const a = j * n + i;
      const b = a + 1;
      const c = a + n;
      const d = c + 1;
      // Alternate the diagonal for a less striped look.
      if ((i + j) % 2 === 0) idx.push(a, c, b, b, c, d);
      else idx.push(a, c, d, a, d, b);
    }
  }
  const base = n * n;
  // Skirt order: north edge (j=0), south (j=segs), west (i=0), east (i=segs).
  const edges: [number[], boolean][] = [
    [Array.from({ length: n }, (_, i) => i), true],
    [Array.from({ length: n }, (_, i) => segs * n + i), false],
    [Array.from({ length: n }, (_, j) => j * n), false],
    [Array.from({ length: n }, (_, j) => j * n + segs), true],
  ];
  edges.forEach(([top, flip], e) => {
    for (let k = 0; k < segs; k++) {
      const t0 = top[k];
      const t1 = top[k + 1];
      const s0 = base + e * n + k;
      const s1 = s0 + 1;
      if (flip) idx.push(t0, t1, s0, t1, s1, s0);
      else idx.push(t0, s0, t1, t1, s0, s1);
    }
  });
  return new Uint32Array(idx);
}

const C = {
  lush: [0.2, 0.42, 0.09],
  bright: [0.36, 0.55, 0.12],
  olive: [0.33, 0.4, 0.13],
  forest: [0.1, 0.26, 0.06],
  laterite: [0.5, 0.2, 0.09],
  soil: [0.42, 0.24, 0.13],
  basalt: [0.16, 0.15, 0.14],
  cutRock: [0.27, 0.25, 0.22],
  moss: [0.18, 0.26, 0.1],
  sand: [0.72, 0.62, 0.44],
  seabed: [0.32, 0.36, 0.26],
  asphalt: [0.16, 0.16, 0.17],
  mud: [0.3, 0.22, 0.12],
  riverbed: [0.2, 0.19, 0.16],
  yard: [0.46, 0.3, 0.19],
} as const;

type RGB = readonly [number, number, number] | readonly number[];

function mix(out: number[], a: RGB, t: number) {
  out[0] += (a[0] - out[0]) * t;
  out[1] += (a[1] - out[1]) * t;
  out[2] += (a[2] - out[2]) * t;
}

/** Monsoon Sahyadri palette: saturated greens, red laterite, black basalt cliffs. */
export function groundColor(terrain: Terrain, x: number, z: number, y: number, ny: number, out: number[]) {
  const n1 = fbm(x / 210, z / 210, 3, 71);
  const n2 = valueNoise(x / 37, z / 37, 73);
  out[0] = C.lush[0];
  out[1] = C.lush[1];
  out[2] = C.lush[2];
  mix(out, C.bright, smoothstep(-0.1, 0.5, n1) * 0.7);
  mix(out, C.olive, smoothstep(0.2, 0.7, -n1) * 0.5);
  const T = escarpmentT(x, z);
  const forest = forestDensity(x, z);
  mix(out, C.forest, smoothstep(0.45, 0.8, forest) * 0.85);
  // Laterite shows through on the plateau mesas and in patches lower down.
  const lat = fbm(x / 160, z / 160, 3, 77);
  mix(out, C.laterite, smoothstep(0.25, 0.55, lat) * (0.35 + 0.5 * smoothstep(0.75, 1, T)) * smoothstep(0.6, 0.95, ny));
  // Basalt cliffs, mossy where less steep.
  const steep = smoothstep(0.86, 0.62, ny);
  mix(out, C.moss, smoothstep(0.93, 0.8, ny) * 0.6);
  mix(out, C.basalt, steep);
  const dry = dryness(x, z);
  if (dry > 0) dryGround(x, z, ny, dry, out);
  const raw = rideHeight(x, z);
  const c = terrain.carve(x, z, raw);
  if (c.w > 0.02 && c.w < 0.999) {
    const k = smoothstep(0.1, 0.7, c.w) * smoothstep(0.98, 0.8, ny);
    if (raw > c.y + 0.4) {
      // Road cuttings: weathered basalt in horizontal strata, laterite bands, moss on the ledges.
      const strata = valueNoise((x + z) / 40, y / 2.2, 83);
      mix(out, C.cutRock, k * 0.92);
      mix(out, C.laterite, k * 0.55 * smoothstep(0.55, 0.8, strata));
      mix(out, C.moss, k * 0.45 * smoothstep(0.35, 0.15, strata));
    } else {
      mix(out, C.soil, k * 0.55);
      mix(out, C.olive, k * 0.3);
    }
  }
  if (c.w >= 0.999) mix(out, c.onPaved && c.road?.kind !== "dirt" ? C.asphalt : C.soil, 0.9);
  const river = riverAt(x, z);
  if (river && c.w < 0.999) {
    // Rounded black boulders in the bed, dark wet earth on the banks.
    mix(out, C.mud, smoothstep(river.halfW + 12, river.halfW + 3, river.d) * 0.55);
    mix(out, C.riverbed, smoothstep(river.halfW + 3, river.halfW - 1, river.d) * 0.9);
  }
  if (y < SEA_LEVEL + 3.5 && T < 0.05) mix(out, C.sand, smoothstep(SEA_LEVEL + 3.5, SEA_LEVEL + 1, y));
  if (y < SEA_LEVEL) mix(out, C.seabed, clamp(-y / 6, 0, 1));
  const wet = fbm(x / 140, z / 140, 2, 61);
  if (wet > 0.42 && ny > 0.97 && c.w < 0.5) mix(out, C.mud, 0.6 * (1 - dry));
  // Beaten earth yards around houses and shops.
  if (c.w < 0.999) {
    const trodden = troddenEarth(terrain.net, x, z);
    if (trodden > 0) mix(out, villageEarth(), trodden);
    if (terrain.settlements.blocked(x, z, 3.5)) mix(out, trodden > 0 ? villageEarth() : C.yard, 0.75);
  }
  const v = 0.86 + 0.28 * n2;
  // The palette is authored in sRGB; vertex colours are linear.
  out[0] = (out[0] * v) ** 2.2;
  out[1] = (out[1] * v) ** 2.2;
  out[2] = (out[2] * v) ** 2.2;
}

/**
 * Samples one terrain chunk. Normals come from central differences over a one-vertex border,
 * so neighbouring chunks of the same LOD shade seamlessly.
 */
export function buildChunk(terrain: Terrain, ix: number, iz: number, lod: number): ChunkData {
  const segs = LOD_SEGS[lod];
  const step = CHUNK / segs;
  const [ox, oz] = chunkOrigin(ix, iz);
  const n = segs + 1;
  const m = n + 2;
  const H = new Float32Array(m * m);
  for (let j = 0; j < m; j++) {
    for (let i = 0; i < m; i++) {
      H[j * m + i] = terrain.height(ox + (i - 1) * step, oz + (j - 1) * step);
    }
  }
  const count = vertexCount(segs);
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const col = [0, 0, 0];
  let minY = Infinity;
  let maxY = -Infinity;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = ox + i * step;
      const z = oz + j * step;
      const y = H[(j + 1) * m + i + 1];
      const hx = H[(j + 1) * m + i + 2] - H[(j + 1) * m + i];
      const hz = H[(j + 2) * m + i + 1] - H[j * m + i + 1];
      let nx = -hx;
      let ny = 2 * step;
      let nz = -hz;
      const inv = 1 / Math.hypot(nx, ny, nz);
      nx *= inv;
      ny *= inv;
      nz *= inv;
      const v = j * n + i;
      positions[v * 3] = x;
      positions[v * 3 + 1] = y;
      positions[v * 3 + 2] = z;
      normals[v * 3] = nx;
      normals[v * 3 + 1] = ny;
      normals[v * 3 + 2] = nz;
      groundColor(terrain, x, z, y, ny, col);
      colors[v * 3] = col[0];
      colors[v * 3 + 1] = col[1];
      colors[v * 3 + 2] = col[2];
      uvs[v * 2] = x / 9;
      uvs[v * 2 + 1] = z / 9;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  const skirt = step * 1.5 + 3;
  const edges = [
    (k: number) => k,
    (k: number) => segs * n + k,
    (k: number) => k * n,
    (k: number) => k * n + segs,
  ];
  edges.forEach((edge, e) => {
    for (let k = 0; k < n; k++) {
      const src = edge(k);
      const dst = n * n + e * n + k;
      positions[dst * 3] = positions[src * 3];
      positions[dst * 3 + 1] = positions[src * 3 + 1] - skirt;
      positions[dst * 3 + 2] = positions[src * 3 + 2];
      for (let c = 0; c < 3; c++) {
        normals[dst * 3 + c] = normals[src * 3 + c];
        colors[dst * 3 + c] = colors[src * 3 + c];
      }
      uvs[dst * 2] = uvs[src * 2];
      uvs[dst * 2 + 1] = uvs[src * 2 + 1];
    }
  });
  const indices = lod === 0 ? portalIndices(terrain, ox, oz, segs, positions) : undefined;
  return { ix, iz, lod, positions, normals, colors, uvs, minY: minY - skirt, maxY, indices };
}

/** Index buffer with the hillside triangles that would close a tunnel mouth left out (the headwall covers the gap). */
function portalIndices(terrain: Terrain, ox: number, oz: number, segs: number, pos: Float32Array): Uint32Array | undefined {
  const near = terrain.portals.filter((p) => p.x > ox - 30 && p.x < ox + CHUNK + 30 && p.z > oz - 30 && p.z < oz + CHUNK + 30);
  if (!near.length) return undefined;
  const all = chunkIndices(segs);
  const keep: number[] = [];
  const gridTris = segs * segs * 2;
  for (let t = 0; t < all.length / 3; t++) {
    const a = all[t * 3];
    const b = all[t * 3 + 1];
    const c = all[t * 3 + 2];
    if (t < gridTris && near.some((p) => closesMouth(p, pos, a, b, c))) continue;
    keep.push(a, b, c);
  }
  return new Uint32Array(keep);
}

function closesMouth(p: Portal, pos: Float32Array, ...verts: number[]): boolean {
  const fx = Math.sin(p.h);
  const fz = Math.cos(p.h);
  let inside = false;
  let low = false;
  for (const v of verts) {
    const dx = pos[v * 3] - p.x;
    const dz = pos[v * 3 + 2] - p.z;
    const along = dx * fx + dz * fz;
    const lat = Math.abs(dx * fz - dz * fx);
    if (along < -10 || along > 14 || lat > p.half + 6) return false;
    if (along >= -0.5 && lat <= p.half + 1.5) inside = true;
    if (pos[v * 3 + 1] < p.y + PORTAL_SHELF - 0.3) low = true;
  }
  return inside && low;
}
