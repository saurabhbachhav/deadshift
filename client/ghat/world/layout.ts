import { clamp, fbm, lerp, smoothstep, valueNoise } from "../core/noise";
import { regionPlaces, regionsMaxX, shapeRegions } from "../regions/registry";
import { carveRivers } from "./rivers";

/**
 * World frame: x east, z south (north is -z), y up, metres.
 * The Ghats square spans ±4096; the Arabian Sea lies west, the Deccan plateau east, and the
 * terraced basalt escarpment of the Sahyadri runs north–south between them. Real regions
 * (regions/registry.ts) extend the world east, in whole chunks.
 */
export const GHATS_HALF = 4096;
export const WORLD = {
  minX: -GHATS_HALF,
  maxX: -GHATS_HALF + Math.ceil((regionsMaxX(GHATS_HALF) + GHATS_HALF) / 256) * 256,
  minZ: -GHATS_HALF,
  maxZ: GHATS_HALF,
} as const;
/** Soft wall for the bus, inside the world edge. */
export const PLAY = { minX: WORLD.minX + 146, maxX: WORLD.maxX - 146, minZ: WORLD.minZ + 146, maxZ: WORLD.maxZ - 146 } as const;
export const SEA_LEVEL = 0;
export const PLATEAU_Y = 640;
export const SEED = 1947;

/** Escarpment edge (x) as a function of z — wavy, with spurs and re-entrant valleys. */
export function escarpmentX(z: number): number {
  return -350 + 380 * Math.sin(z / 1150 + 0.4) + 140 * Math.sin(z / 470 + 1.3);
}

export function coastX(z: number): number {
  return -3550 + 160 * Math.sin(z / 900) + 90 * Math.sin(z / 310 + 2);
}

/** 0 at the foot of the escarpment, 1 on the plateau; terraced into Deccan-trap steps. */
export function escarpmentT(x: number, z: number): number {
  // Spurs and re-entrant valleys: the edge is pushed around by two scales of noise.
  const e = escarpmentX(z) + 420 * fbm(x / 1700, z / 1700, 3, 5) + 120 * fbm(x / 520, z / 520, 3, 6);
  const t = smoothstep(-700, 260, x - e);
  const bands = 4;
  const tt = t * bands;
  const f = Math.floor(tt);
  // Each basalt flow ends in a cliff; where it starts varies along the scarp.
  const edge = 0.42 + 0.2 * valueNoise(x / 700, z / 700 + f * 3.1, 7);
  const stepped = (f + smoothstep(edge, 0.97, tt - f)) / bands;
  return lerp(t, stepped, 0.62);
}

/**
 * Terrain before any road is cut into it, rivers and waterfalls included. Pure and
 * deterministic so physics, rendering and tests agree on every point of the world.
 */
export function rawHeight(x: number, z: number): number {
  return carveRivers(x, z, baseHeight(x, z));
}

/** How much of the 13 m bumps the ground keeps: the rest shook the bus off road. */
const RIDE_BUMPS = 0.25;

/**
 * The land as drawn and driven on. Roads are designed from rawHeight, so smoothing here
 * leaves every road where it is.
 */
export function rideHeight(x: number, z: number): number {
  return rawHeight(x, z) - (1 - RIDE_BUMPS) * 1.2 * fbm(x / 13, z / 13, 2, 43);
}

/** The relief before rivers carve their valleys. */
export function baseHeight(x: number, z: number): number {
  const T = escarpmentT(x, z);
  const cx = coastX(z);
  const inland = smoothstep(cx - 100, cx + 1600, x);

  // Konkan lowland: low laterite hills, rising into foothills under the scarp.
  const hills = fbm(x / 900, z / 900, 5, 11);
  const ridges = 1 - Math.abs(fbm(x / 520, z / 520, 4, 13));
  const foot = smoothstep(-1500, -300, x - escarpmentX(z));
  const low = 18 + 60 * inland + Math.max(0, hills) * 120 * inland + ridges * ridges * 70 * inland + foot * (90 + 60 * hills);

  // Deccan plateau: broad mesas and rolling grassland.
  const plateau = PLATEAU_Y + 55 * fbm(x / 1300, z / 1300, 4, 21) + 35 * ridges + 25 * valueNoise(x / 300, z / 300, 23);

  let h = lerp(low, plateau, T);

  // The sea and the coastal beach shelf.
  const sea = smoothstep(cx + 180, cx - 220, x);
  h = lerp(h, -22, sea);

  // Hills rise steeply at the north, south and east map edges so the world ends gracefully.
  const edge = Math.max(Math.abs(z), x - (WORLD.maxX - GHATS_HALF));
  const rim = smoothstep(3550, 4060, edge);
  h += rim * (380 + 160 * fbm(x / 400, z / 400, 3, 31)) * (1 - sea);

  h = shapeRegions(x, z, h);

  // Small-scale relief, the same everywhere so the ground feels the same under the wheels.
  h += 4.5 * fbm(x / 70, z / 70, 3, 41) + 1.2 * fbm(x / 13, z / 13, 2, 43);
  return h;
}

/** Forest density 0..1 — the Sahyadri are thickly wooded except on mesas and basalt cliffs. */
export function forestDensity(x: number, z: number): number {
  const n = fbm(x / 380, z / 380, 4, 51);
  const T = escarpmentT(x, z);
  const base = 0.55 + 0.35 * n - 0.35 * smoothstep(0.85, 1, T) * smoothstep(-0.1, 0.4, -n);
  return clamp(base, 0, 1);
}

export type PlaceKind = "town" | "village" | "viewpoint" | "waterfall" | "shortcut" | "busstand" | "pump" | "garage" | "checkpost";

export interface Place {
  id: string;
  name: string;
  marathi?: string;
  kind: PlaceKind;
  x: number;
  z: number;
  /** Discovery radius in metres. */
  r: number;
}

/** Named locations. Roads are routed between these (see roads/routes.ts). */
export const PLACES: Place[] = [
  { id: "ambeghat", name: "Ambeghat", marathi: "आंबेघाट", kind: "town", x: 1750, z: -450, r: 260 },
  { id: "kasarwadi", name: "Kasarwadi", marathi: "कासारवाडी", kind: "village", x: 1350, z: -2650, r: 200 },
  { id: "devrai", name: "Devrai", marathi: "देवराई", kind: "village", x: 2250, z: 2350, r: 200 },
  { id: "sonkhed", name: "Sonkhed", marathi: "सोनखेड", kind: "town", x: -2250, z: 650, r: 260 },
  { id: "pimpalgaon", name: "Pimpalgaon", marathi: "पिंपळगाव", kind: "village", x: -1700, z: -2050, r: 200 },
  { id: "varandha", name: "Varandha", marathi: "वरंधा", kind: "village", x: -3050, z: -900, r: 180 },
  { id: "harnai", name: "Harnai Bandar", marathi: "हर्णै बंदर", kind: "village", x: -3250, z: 2300, r: 220 },
  { id: "sunset-point", name: "Sunset Point", kind: "viewpoint", x: 260, z: -60, r: 90 },
  { id: "kokan-kada", name: "Kokan Kada", kind: "viewpoint", x: -80, z: -2350, r: 90 },
  { id: "tiger-leap", name: "Tiger's Leap", kind: "viewpoint", x: 900, z: 1650, r: 90 },
  ...regionPlaces(),
];

export function place(id: string): Place {
  const p = PLACES.find((q) => q.id === id);
  if (!p) throw new Error(`Unknown place ${id}`);
  return p;
}
