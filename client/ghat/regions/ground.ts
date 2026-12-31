import { fbm, smoothstep, valueNoise } from "../core/noise";
import { Crop } from "./region";
import { fieldAt, nalaAt } from "./registry";

/** Deccan in the dry winter (sRGB): tawny grass, olive scrub, brown basalt, farm parcels in every stage. */
const D = {
  straw: [0.66, 0.56, 0.36],
  tawny: [0.56, 0.45, 0.28],
  scrub: [0.42, 0.41, 0.23],
  rock: [0.36, 0.31, 0.26],
  bund: [0.5, 0.41, 0.27],
  sand: [0.74, 0.65, 0.48],
  bank: [0.5, 0.43, 0.31],
} as const;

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

/** Recolours the monsoon palette toward the dry plateau by `dry` (0..1). */
export function dryGround(x: number, z: number, ny: number, dry: number, out: number[]) {
  const n = fbm(x / 230, z / 230, 3, 401);
  const base = [D.tawny[0], D.tawny[1], D.tawny[2]];
  mix(base, D.straw, smoothstep(-0.2, 0.5, n) * 0.6);
  mix(base, D.scrub, smoothstep(0.1, 0.6, -n) * 0.55 + 0.25 * valueNoise(x / 31, z / 31, 403));
  mix(base, D.rock, smoothstep(0.93, 0.7, ny));

  const f = fieldAt(x, z);
  if (f) {
    const c = CROP_COLOR[f.crop];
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
