import { fbm, smoothstep, valueNoise } from "../core/noise";
import { Crop } from "./region";
import { newHit, type RoadNet } from "../roads/network";
import { fieldAt, gaothanWeight, laneWeight, nalaAt } from "./registry";
import { seasonDry } from "./season";

/** Deccan in the dry winter (sRGB): tawny grass, olive scrub, brown basalt, farm parcels in every stage. */
const P = {
  straw: [0.66, 0.56, 0.36],
  tawny: [0.56, 0.45, 0.28],
  scrub: [0.42, 0.41, 0.23],
  rock: [0.36, 0.31, 0.26],
  bund: [0.5, 0.41, 0.27],
  sand: [0.74, 0.65, 0.48],
  bank: [0.5, 0.43, 0.31],
} as const;

/** The same land in the monsoon: green grazing, kharif crops up, wet soil and damp sand in the nalas. */
const M = {
  straw: [0.42, 0.54, 0.22],
  tawny: [0.33, 0.49, 0.18],
  scrub: [0.25, 0.41, 0.15],
  rock: [0.3, 0.29, 0.25],
  bund: [0.34, 0.42, 0.2],
  sand: [0.55, 0.5, 0.38],
  bank: [0.32, 0.4, 0.2],
} as const;

const CROP_MONSOON: Record<number, readonly number[]> = {
  [Crop.Fallow]: [0.38, 0.5, 0.2],
  [Crop.Ploughed]: [0.33, 0.25, 0.17],
  [Crop.Onion]: [0.26, 0.48, 0.16],
  [Crop.Wheat]: [0.32, 0.53, 0.17],
  [Crop.Pomegranate]: [0.28, 0.43, 0.17],
  [Crop.Grapes]: [0.29, 0.45, 0.19],
  [Crop.Sugarcane]: [0.22, 0.44, 0.12],
};

const CROP_COLOR: Record<number, readonly number[]> = {
  [Crop.Fallow]: [0.7, 0.6, 0.41],
  [Crop.Ploughed]: [0.43, 0.3, 0.2],
  [Crop.Onion]: [0.32, 0.5, 0.18],
  [Crop.Wheat]: [0.42, 0.56, 0.2],
  [Crop.Pomegranate]: [0.52, 0.4, 0.27],
  [Crop.Grapes]: [0.49, 0.38, 0.25],
  [Crop.Sugarcane]: [0.3, 0.44, 0.15],
};

function mix(out: number[], a: readonly number[], t: number) {
  out[0] += (a[0] - out[0]) * t;
  out[1] += (a[1] - out[1]) * t;
  out[2] += (a[2] - out[2]) * t;
}

function blend(a: readonly number[], b: readonly number[], t: number): number[] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

let cached: { sd: number; D: Record<keyof typeof P, number[]>; crops: Record<number, number[]> } | null = null;

function palette(sd: number) {
  if (cached?.sd === sd) return cached;
  const D = Object.fromEntries(Object.keys(P).map((k) => [k, blend(M[k as keyof typeof P], P[k as keyof typeof P], sd)])) as Record<keyof typeof P, number[]>;
  const crops = Object.fromEntries(Object.keys(CROP_COLOR).map((k) => [k, blend(CROP_MONSOON[+k], CROP_COLOR[+k], sd)]));
  cached = { sd, D, crops };
  return cached;
}

const EARTH_DRY = [0.62, 0.38, 0.23];
const EARTH_WET = [0.37, 0.27, 0.19];

/** Trodden murum of the village lanes: red dust in the dry winter, dark mud in the monsoon. */
export function villageEarth(): number[] {
  return blend(EARTH_WET, EARTH_DRY, seasonDry());
}

const roadHit = newHit();

/** How bare the ground is trodden inside the gaothan (0..1): lanes and the road's verges most, patches between the houses less. */
export function troddenEarth(net: RoadNet, x: number, z: number): number {
  const village = gaothanWeight(x, z);
  const lane = 0.95 * laneWeight(x, z);
  if (village <= 0) return lane;
  const road = net.nearest(x, z, 24, roadHit);
  const verge = road ? smoothstep(road.road.flat + 11, road.road.flat + 2, road.dist + 3 * valueNoise(x / 9, z / 9, 405)) : 0;
  const patches = 0.88 * smoothstep(-0.35, 0.1, fbm(x / 38, z / 38, 2, 407));
  return Math.max(lane, village * Math.max(0.92 * verge, patches));
}

/** Recolours the Ghats palette toward the plateau by `dry` (0..1): dry winter or monsoon green, per the season. */
export function dryGround(x: number, z: number, ny: number, dry: number, out: number[]) {
  const { D, crops } = palette(seasonDry());
  const n = fbm(x / 230, z / 230, 3, 401);
  const base = [D.tawny[0], D.tawny[1], D.tawny[2]];
  mix(base, D.straw, smoothstep(-0.2, 0.5, n) * 0.6);
  mix(base, D.scrub, smoothstep(0.1, 0.6, -n) * 0.55 + 0.25 * valueNoise(x / 31, z / 31, 403));
  mix(base, D.rock, smoothstep(0.93, 0.7, ny));

  const f = fieldAt(x, z);
  if (f) {
    const c = crops[f.crop];
    const k = smoothstep(0.96, 0.99, ny);
    mix(base, c, 0.85 * k);
    mix(base, D.bund, smoothstep(2.2, 0.6, f.bund) * 0.8 * k);
  }
  const nala = nalaAt(x, z);
  if (nala) {
    mix(base, D.bank, smoothstep(nala.hw + 14, nala.hw + 3, nala.d) * 0.6);
    mix(base, D.sand, smoothstep(nala.hw + 1.5, nala.hw - 1, nala.d) * 0.95);
  }
  mix(out, base, dry);
}
