import { clamp, fbm, smoothstep } from "../core/noise";
import { baseHeight, escarpmentT } from "./layout";

/**
 * Monsoon rivers rise on the Deccan plateau, plunge over the escarpment into basalt
 * amphitheatres and wander across the Konkan to the sea. Everything here is derived lazily
 * from the base relief so that rawHeight() can include the river valleys.
 */

const STEP = 12;
const CELL = 64;
/** Beyond the water's edge the banks blend back into the land over this many metres. */
const BANK = 46;

interface RiverDef {
  id: string;
  name: string;
  /** Control points, source to mouth. */
  ctrl: [number, number][];
  w0: number;
  w1: number;
}

const DEFS: RiverDef[] = [
  {
    id: "savitri",
    name: "Savitri",
    ctrl: [[2650, 760], [2100, 980], [1500, 880], [950, 1060], [520, 1010], [180, 1040], [-260, 1120], [-700, 1060], [-1250, 1180], [-1750, 1060], [-2150, 1180], [-2650, 1320], [-3150, 1260], [-3800, 1300]],
    w0: 9,
    w1: 34,
  },
  {
    id: "kundalika",
    name: "Kundalika",
    ctrl: [[2450, -1520], [1950, -1380], [1400, -1300], [900, -1360], [420, -1280], [-80, -1330], [-520, -1260], [-950, -1350], [-1450, -1240], [-1950, -1330], [-2450, -1260], [-2950, -1400], [-3800, -1360]],
    w0: 8,
    w1: 28,
  },
];

export interface River {
  id: string;
  name: string;
  n: number;
  x: Float32Array;
  z: Float32Array;
  /** Water surface height. */
  y: Float32Array;
  /** Full water width. */
  w: Float32Array;
}

export interface Fall {
  id: string;
  name: string;
  river: string;
  /** Lip of the fall (top centre). */
  x: number;
  z: number;
  topY: number;
  /** Pool surface. */
  bottomY: number;
  width: number;
  /** Heading the water leaves the lip toward. */
  dir: number;
  /** Amphitheatre bowl centre and radius. */
  cx: number;
  cz: number;
  r: number;
  floorY: number;
}

let rivers: River[] | null = null;
let falls: Fall[] = [];
let grid: Map<number, number[]> | null = null;
/** Packed (river index << 16 | segment index) per grid cell. */

const FALL_NAMES: Record<string, string> = { savitri: "Randha Falls", kundalika: "Devkund Falls" };

function catmull(ctrl: [number, number][], step: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < ctrl.length - 1; i++) {
    const p0 = ctrl[Math.max(0, i - 1)];
    const p1 = ctrl[i];
    const p2 = ctrl[i + 1];
    const p3 = ctrl[Math.min(ctrl.length - 1, i + 2)];
    const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const n = Math.max(2, Math.ceil(len / (step / 3)));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(ctrl[ctrl.length - 1]);
  // Resample evenly, adding a gentle meander.
  const res: [number, number][] = [out[0]];
  let acc = 0;
  for (let i = 1; i < out.length; i++) {
    const [ax, az] = out[i - 1];
    const [bx, bz] = out[i];
    const seg = Math.hypot(bx - ax, bz - az);
    let t = step - acc;
    while (t <= seg) {
      res.push([ax + ((bx - ax) * t) / seg, az + ((bz - az) * t) / seg]);
      t += step;
    }
    acc = seg - (t - step);
  }
  for (let i = 1; i < res.length - 1; i++) {
    const [ax, az] = res[i - 1];
    const [bx, bz] = res[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const l = Math.hypot(dx, dz) || 1;
    const m = 26 * fbm(res[i][0] / 300, res[i][1] / 300, 2, 97);
    res[i] = [res[i][0] - (dz / l) * m, res[i][1] + (dx / l) * m];
  }
  return res;
}

function bowlCarve(x: number, z: number, h: number): number {
  for (const f of falls) {
    const d = Math.hypot(x - f.cx, z - f.cz);
    if (d >= f.r) continue;
    // Near-vertical basalt walls: a few metres of transition at the rim.
    const k = smoothstep(f.r, f.r - 9, d);
    const floor = f.floorY + 1.5 * (d / f.r) ** 2;
    if (floor < h) h += (floor - h) * k;
  }
  return h;
}

function init() {
  if (rivers) return;
  rivers = [];
  falls = [];
  const paths = DEFS.map((d) => catmull(d.ctrl, STEP));

  // 1. Each river's biggest plunge: the steepest 150 m drop of the smoothed base profile in the escarpment.
  DEFS.forEach((def, ri) => {
    const pts = paths[ri];
    const prof = pts.map(([x, z]) => baseHeight(x, z));
    const win = Math.round(150 / STEP);
    let best = -1;
    let bestDrop = 0;
    for (let i = 0; i + win < pts.length; i++) {
      const T = escarpmentT(pts[i][0], pts[i][1]);
      if (T < 0.35 || T > 0.98) continue;
      const drop = prof[i] - prof[i + win];
      if (drop > bestDrop) {
        bestDrop = drop;
        best = i;
      }
    }
    if (best < 0 || bestDrop < 40) return;
    const lip = best;
    const [lx, lz] = pts[lip];
    const [nx, nz] = pts[Math.min(pts.length - 1, lip + 1)];
    const dir = Math.atan2(nx - lx, nz - lz);
    let bottom = lip + win;
    while (bottom + 1 < pts.length && prof[bottom] - prof[bottom + 1] > STEP * 0.18) bottom++;
    const drop = prof[lip] - prof[bottom];
    const r = clamp(drop * 0.55, 40, 95);
    const cx = lx + Math.sin(dir) * (r - 4);
    const cz = lz + Math.cos(dir) * (r - 4);
    const floorY = prof[bottom] - 6;
    const t = Math.min(1, (lip / (pts.length - 1)) * 3);
    falls.push({
      id: `${def.id}-falls`,
      name: FALL_NAMES[def.id] ?? `${def.name} Falls`,
      river: def.id,
      x: lx,
      z: lz,
      topY: prof[lip],
      bottomY: floorY + 1.5,
      width: def.w0 + (def.w1 - def.w0) * t * 0.5 + 6,
      dir,
      cx,
      cz,
      r,
      floorY,
    });
  });

  // 2. Water levels: never rising downstream, through the amphitheatres, down to the sea.
  DEFS.forEach((def, ri) => {
    const pts = paths[ri];
    const n = pts.length;
    const r: River = { id: def.id, name: def.name, n, x: new Float32Array(n), z: new Float32Array(n), y: new Float32Array(n), w: new Float32Array(n) };
    const raw = pts.map(([x, z]) => bowlCarve(x, z, baseHeight(x, z)));
    // Average over ±60 m first so the surface doesn't stair-step on every bump.
    const k = 5;
    let level = Infinity;
    for (let i = 0; i < n; i++) {
      let s = 0;
      let c = 0;
      for (let j = Math.max(0, i - k); j <= Math.min(n - 1, i + k); j++) {
        s += raw[j];
        c++;
      }
      const target = Math.min(s / c, raw[i] + 0.6) - 0.8;
      level = Math.min(level, target);
      r.x[i] = pts[i][0];
      r.z[i] = pts[i][1];
      r.y[i] = Math.max(0, level);
      r.w[i] = def.w0 + (def.w1 - def.w0) * (i / (n - 1));
    }
    rivers!.push(r);
  });

  grid = new Map();
  rivers.forEach((r, ri) => {
    for (let i = 0; i < r.n - 1; i++) {
      const reach = r.w[i] / 2 + BANK + STEP;
      const x0 = Math.floor((Math.min(r.x[i], r.x[i + 1]) - reach) / CELL);
      const x1 = Math.floor((Math.max(r.x[i], r.x[i + 1]) + reach) / CELL);
      const z0 = Math.floor((Math.min(r.z[i], r.z[i + 1]) - reach) / CELL);
      const z1 = Math.floor((Math.max(r.z[i], r.z[i + 1]) + reach) / CELL);
      for (let gx = x0; gx <= x1; gx++) {
        for (let gz = z0; gz <= z1; gz++) {
          const key = (gx + 1000) * 4096 + (gz + 1000);
          let a = grid!.get(key);
          if (!a) grid!.set(key, (a = []));
          a.push((ri << 16) | i);
        }
      }
    }
  });
}

export interface RiverHit {
  /** Distance from the centreline. */
  d: number;
  halfW: number;
  waterY: number;
  river: number;
  i: number;
  /** Flow heading. */
  h: number;
}

const hitTmp: RiverHit = { d: 0, halfW: 0, waterY: 0, river: 0, i: 0, h: 0 };

/** Nearest river segment within its bank zone, or null. The returned object is reused. */
export function riverAt(x: number, z: number, out: RiverHit = hitTmp): RiverHit | null {
  init();
  const cell = grid!.get((Math.floor(x / CELL) + 1000) * 4096 + (Math.floor(z / CELL) + 1000));
  if (!cell) return null;
  let best = Infinity;
  for (const packed of cell) {
    const r = rivers![packed >> 16];
    const i = packed & 0xffff;
    const ax = r.x[i];
    const az = r.z[i];
    const dx = r.x[i + 1] - ax;
    const dz = r.z[i + 1] - az;
    const l2 = dx * dx + dz * dz;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1);
    const px = ax + dx * t - x;
    const pz = az + dz * t - z;
    const d = Math.sqrt(px * px + pz * pz);
    const halfW = (r.w[i] + (r.w[i + 1] - r.w[i]) * t) / 2;
    if (d > halfW + BANK || d - halfW >= best) continue;
    best = d - halfW;
    out.d = d;
    out.halfW = halfW;
    out.waterY = r.y[i] + (r.y[i + 1] - r.y[i]) * t;
    out.river = packed >> 16;
    out.i = i;
    out.h = Math.atan2(dx, dz);
  }
  return best < Infinity ? out : null;
}

/** Cut the amphitheatres and the river channels into the base relief. */
export function carveRivers(x: number, z: number, h: number): number {
  init();
  h = bowlCarve(x, z, h);
  const hit = riverAt(x, z);
  if (!hit) return h;
  const depth = 1.6 + hit.halfW * 0.09;
  let target: number;
  if (hit.d < hit.halfW) {
    const u = hit.d / hit.halfW;
    target = hit.waterY - depth * (1 - u * u);
  } else {
    // Muddy bank just above the water, then a slope back up to the land.
    const e = hit.d - hit.halfW;
    target = hit.waterY + 0.4 + e * 0.32 + e * e * 0.012;
  }
  return h > target ? h + (target - h) * smoothstep(hit.halfW + BANK, hit.halfW + BANK * 0.35, hit.d) : h;
}

export function getRivers(): River[] {
  init();
  return rivers!;
}

export function getFalls(): Fall[] {
  init();
  return falls;
}
