import { clamp, fbm, mulberry32, smoothstep, wrapPi } from "./noise";

/*
 * World conventions: y is up, north is -z, east is +x.
 * A heading `h` points along (sin h, cos h); increasing h turns left.
 * Lateral offsets are positive to the LEFT of the direction of travel (India drives on the left).
 */

export const SPACING = 4;
export const ROAD_HALF = 3.7;
export const SHOULDER = 1.3;
export const EDGE = ROAD_HALF + SHOULDER;
export const ALTITUDE_BASE = 2100;
export const VALLEY_Y = -230;
export const LANE = 1.85;

const CELL = 48;
const TERRAIN_R = 260;
const HAIRPIN_K = 1 / 13;
const KEEP_BEHIND = 1600;

export type FeatureKind = "km" | "tapri" | "flags" | "chevron" | "horn" | "board";

export interface RoadFeature {
  kind: FeatureKind;
  id: number;
  /** +1 = left of travel, -1 = right. */
  side: number;
  text?: string;
  sub?: string;
}

export interface RoadSample {
  id: number;
  x: number;
  y: number;
  z: number;
  h: number;
  /** Curvature in 1/m, positive turning left. */
  k: number;
  /** Height change per metre of lateral offset (positive = left side lower). */
  bank: number;
  s: number;
  grade: number;
  /** +1 when the mountain rises on the left, -1 when on the right. */
  upL: number;
  parapet: boolean;
  barrier: boolean;
}

interface Leg {
  len: number;
  target: number;
  wiggle: number;
  period: number;
  grade: number;
  kmax: number;
}

interface Pad { id: number; x: number; z: number; y: number; r: number }

export interface Projection {
  id: number;
  t: number;
  lateral: number;
  s: number;
  x: number;
  z: number;
  y: number;
  h: number;
  k: number;
  bank: number;
  grade: number;
  upL: number;
  parapet: boolean;
}

const TOWNS = [
  "Shimla", "Kufri", "Theog", "Narkanda", "Kumarsain", "Rampur", "Jeori", "Sarahan", "Tapri", "Kalpa",
  "Sangla", "Chitkul", "Pooh", "Nako", "Tabo", "Kaza", "Losar", "Keylong", "Manali",
];

const SLOGANS: [string, string][] = [
  ["PEEP PEEP", "DON'T SLEEP"],
  ["BETTER LATE", "THAN NEVER"],
  ["AFTER WHISKY", "DRIVING RISKY"],
  ["BE GENTLE", "ON MY CURVES"],
  ["IF MARRIED", "DIVORCE SPEED"],
  ["LIFE IS SHORT", "DON'T MAKE IT SHORTER"],
  ["HILL ROAD", "DRIVE SLOW"],
  ["DARLING I LIKE YOU", "BUT NOT SO FAST"],
];

const cellKey = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768);

/** Signed height of the mountainside relative to the road, from one road sample's point of view. */
function profile(n: number, d: number): number {
  if (d < EDGE) return -0.6;
  const e = d - EDGE;
  const q = n / d;
  const t = smoothstep(0, 2.5, e);
  let v: number;
  if (q >= 0) {
    const r = 1.25 * Math.min(e, 7) + 0.45 * Math.max(0, e - 7) + 0.0018 * Math.max(0, e - 7) ** 2;
    v = r * Math.pow(q, 0.6);
  } else {
    const f = 0.12 * Math.min(e, 1.5) + 1.15 * Math.max(0, e - 1.5) + 0.0025 * Math.max(0, e - 1.5) ** 2;
    v = -f * Math.pow(-q, 0.6);
  }
  return v * t - 0.6 * (1 - t);
}

export class Road {
  samples: RoadSample[] = [];
  features: RoadFeature[] = [];
  private base = 0;
  private cells = new Map<number, number[]>();
  private pads: Pad[] = [];
  private rng: () => number;
  private st = { x: 0, z: 0, y: 0, h: Math.PI / 2, k: 0, s: 0, g: 0 };
  private legs: Leg[] = [];
  private leg: Leg | null = null;
  private legDone = 0;
  private climbNext = false;
  private block = { parapet: true, until: 0 };
  private towns: { name: string; s: number }[] = [];
  private lastTapri = -1500;
  private lastBoard = 0;
  private hairpinOn = false;
  private lastFlags = -400;

  constructor(readonly seed = 1947) {
    this.rng = mulberry32(seed);
    this.legs.push({ len: 700, target: Math.PI / 2, wiggle: 0.3, period: 240, grade: 0.03, kmax: 1 / 45 });
    let s = 6000 + this.rng() * 3000;
    for (let i = 0; i < 400; i++) {
      this.towns.push({ name: TOWNS[i % TOWNS.length], s });
      s += 6000 + this.rng() * 8000;
    }
    this.ensure(2000);
  }

  get first(): RoadSample { return this.samples[0]; }
  get last(): RoadSample { return this.samples[this.samples.length - 1]; }

  get(id: number): RoadSample | undefined {
    return this.samples[id - this.base];
  }

  /** Clamps to the generated range. */
  at(id: number): RoadSample {
    const i = clamp(id - this.base, 0, this.samples.length - 1);
    return this.samples[i];
  }

  /** Makes sure the road reaches `ahead` metres past `s`, and forgets what is far behind. */
  update(s: number, ahead = 5200) {
    this.ensure(s + ahead);
    const cut = s - KEEP_BEHIND;
    let n = 0;
    while (n < this.samples.length - 2 && this.samples[n].s < cut) n++;
    if (n < 64) return;
    const removed = this.samples.splice(0, n);
    this.base += n;
    for (const r of removed) {
      if (r.id % 2) continue;
      const list = this.cells.get(cellKey(Math.floor(r.x / CELL), Math.floor(r.z / CELL)));
      if (!list) continue;
      while (list.length && list[0] < this.base) list.shift();
    }
    this.pads = this.pads.filter((p) => p.id >= this.base);
    this.features = this.features.filter((f) => f.id >= this.base);
  }

  nextTown(s: number): { name: string; km: number } {
    const t = this.towns.find((x) => x.s > s + 50) ?? this.towns[this.towns.length - 1];
    return { name: t.name, km: Math.max(1, Math.round((t.s - s) / 1000)) };
  }

  private planLegs() {
    const r = this.rng;
    if (this.climbNext) {
      const n = 4 + Math.floor(r() * 3);
      for (let i = 0; i < n; i++) {
        this.legs.push({
          len: 210 + r() * 170,
          target: i % 2 === 0 ? (105 * Math.PI) / 180 : (255 * Math.PI) / 180,
          wiggle: 0.1,
          period: 150 + r() * 60,
          grade: 0.06 + r() * 0.016,
          kmax: 1 / 30,
        });
      }
    } else {
      const len = 1400 + r() * 1200;
      this.legs.push({
        len,
        target: Math.PI / 2,
        wiggle: 0.42,
        period: 210 + r() * 120,
        grade: clamp(-(this.st.y - 60) / len, -0.06, 0.025),
        kmax: 1 / 45,
      });
    }
    this.climbNext = !this.climbNext;
  }

  private ensure(sTarget: number) {
    while (!this.samples.length || this.last.s < sTarget) this.step();
  }

  private step() {
    const st = this.st;
    if (!this.leg || this.legDone >= this.leg.len) {
      if (!this.legs.length) this.planLegs();
      this.leg = this.legs.shift()!;
      this.legDone = 0;
    }
    const leg = this.leg;
    const first = this.samples.length === 0;
    if (!first) {
      const sIn = this.legDone;
      const target = leg.target + leg.wiggle * smoothstep(60, 150, sIn) * Math.sin((sIn / leg.period) * Math.PI * 2);
      const kmax = sIn < 80 ? HAIRPIN_K : leg.kmax;
      const kDes = clamp(wrapPi(target - st.h) * 0.08, -kmax, kmax);
      st.k += clamp(kDes - st.k, -0.0035 * SPACING, 0.0035 * SPACING);
      st.h += st.k * SPACING;
      st.g += clamp(leg.grade - st.g, -0.0006 * SPACING, 0.0006 * SPACING);
      const ge = st.g * (1 - 0.5 * Math.min(1, Math.abs(st.k) * 12));
      st.x += Math.sin(st.h) * SPACING;
      st.z += Math.cos(st.h) * SPACING;
      st.y += ge * SPACING;
      st.s += SPACING;
      this.legDone += SPACING;
    }
    const id = this.base + this.samples.length;
    const dx = Math.sin(st.h);
    const upL = Math.abs(dx) > 0.35 ? Math.sign(dx) : -Math.sign(st.k) || 1;
    const hairpin = Math.abs(st.k) > 0.045;
    const bank = hairpin ? clamp(st.k * 0.4, -0.03, 0.03) : clamp(st.k * 4, -0.07, 0.07);

    if (st.s >= this.block.until) {
      this.block = { parapet: this.rng() > 0.08, until: st.s + 40 };
    }
    const curvy = Math.abs(st.k) > 0.012;
    const sample: RoadSample = {
      id, x: st.x, y: st.y, z: st.z, h: st.h, k: st.k, bank, s: st.s,
      grade: st.g * (1 - 0.5 * Math.min(1, Math.abs(st.k) * 12)),
      upL, parapet: this.block.parapet || curvy, barrier: Math.abs(st.k) > 0.022,
    };
    this.samples.push(sample);
    if (id % 2 === 0) {
      const key = cellKey(Math.floor(st.x / CELL), Math.floor(st.z / CELL));
      let list = this.cells.get(key);
      if (!list) this.cells.set(key, (list = []));
      list.push(id);
    }
    this.placeFeatures(sample, hairpin);
  }

  private placeFeatures(p: RoadSample, hairpin: boolean) {
    const r = this.rng;
    if (p.s > 0 && Math.round(p.s) % 1000 === 0) {
      const town = this.nextTown(p.s);
      this.features.push({ kind: "km", id: p.id, side: 1, text: town.name.toUpperCase(), sub: String(town.km) });
    }
    if (hairpin && !this.hairpinOn) {
      const back = this.get(p.id - 12);
      if (back) this.features.push({ kind: "horn", id: back.id, side: 1 });
      this.features.push({ kind: "chevron", id: p.id + 6, side: -Math.sign(p.k) });
      if (p.s - this.lastFlags > 300 && r() < 0.6) {
        this.features.push({ kind: "flags", id: p.id + 10, side: 1 });
        this.lastFlags = p.s;
      }
    }
    this.hairpinOn = hairpin;
    if (!hairpin && Math.abs(p.k) < 0.006 && p.s - this.lastTapri > 2200 + r() * 1200 && p.s > 300) {
      this.lastTapri = p.s;
      const side = p.upL;
      const lat = side * (EDGE + 4.8);
      const x = p.x + Math.cos(p.h) * lat;
      const z = p.z - Math.sin(p.h) * lat;
      this.pads.push({ id: p.id, x, z, y: p.y - 0.15, r: 7.5 });
      this.features.push({ kind: "tapri", id: p.id, side });
      this.features.push({ kind: "flags", id: p.id + 3, side });
      this.lastFlags = p.s;
    }
    if (!hairpin && p.s - this.lastBoard > 650 + r() * 600 && p.s > 120) {
      this.lastBoard = p.s;
      const [a, b] = SLOGANS[Math.floor(r() * SLOGANS.length)];
      this.features.push({ kind: "board", id: p.id, side: p.upL, text: a, sub: b });
    }
  }

  /** All terrain-relevant samples near a rectangle, flattened for a tight inner loop. */
  gather(minX: number, minZ: number, maxX: number, maxZ: number): Float64Array {
    const out: number[] = [];
    const c0x = Math.floor((minX - TERRAIN_R) / CELL);
    const c1x = Math.floor((maxX + TERRAIN_R) / CELL);
    const c0z = Math.floor((minZ - TERRAIN_R) / CELL);
    const c1z = Math.floor((maxZ + TERRAIN_R) / CELL);
    for (let cx = c0x; cx <= c1x; cx++) {
      for (let cz = c0z; cz <= c1z; cz++) {
        const list = this.cells.get(cellKey(cx, cz));
        if (!list) continue;
        for (const id of list) {
          const p = this.get(id);
          if (p) out.push(p.x, p.z, p.y);
        }
      }
    }
    return Float64Array.from(out);
  }

  padsNear(minX: number, minZ: number, maxX: number, maxZ: number): Pad[] {
    return this.pads.filter((p) => p.x > minX - 20 && p.x < maxX + 20 && p.z > minZ - 20 && p.z < maxZ + 20);
  }

  /** Height of the mountainside at (x, z), shaped around every nearby stretch of road. */
  heightFrom(c: Float64Array, pads: Pad[], x: number, z: number): { y: number; d: number } {
    let num = 0;
    let den = 0;
    let dmin2 = Infinity;
    const R2 = TERRAIN_R * TERRAIN_R;
    for (let i = 0; i < c.length; i += 3) {
      const ox = x - c[i];
      const oz = z - c[i + 1];
      const d2 = ox * ox + oz * oz;
      if (d2 >= R2) continue;
      if (d2 < dmin2) dmin2 = d2;
      const d = Math.sqrt(d2) + 1e-6;
      const win = 1 - d2 / R2;
      const w = (win * win) / (d2 * d2 + 1);
      num += w * Math.max(c[i + 2] + profile(-oz, d), VALLEY_Y - 40);
      den += w;
    }
    const d = Math.sqrt(dmin2);
    if (den === 0) return { y: VALLEY_Y - 10, d: Infinity };
    let y = num / den;
    const rough = smoothstep(EDGE + 1, EDGE + 30, d);
    if (rough > 0) {
      y += rough * (fbm(x / 70, z / 70, 4, 7) * 9 + fbm(x / 13, z / 13, 2, 11) * 1.4);
    }
    for (const p of pads) {
      const pd = Math.hypot(x - p.x, z - p.z);
      if (pd < p.r + 8) y += (p.y - y) * smoothstep(p.r + 8, p.r, pd);
    }
    const valley = VALLEY_Y + fbm(x / 260, z / 260, 3, 3) * 14 + 4;
    return { y: Math.max(y, valley), d };
  }

  terrainHeight(x: number, z: number): number {
    return this.heightFrom(this.gather(x, z, x, z), this.padsNear(x, z, x, z), x, z).y;
  }

  /** Nearest point on the centreline, searching around a previous sample id when given. */
  project(x: number, z: number, hint: number | null, out: Projection): Projection {
    let lo: number;
    let hi: number;
    if (hint === null || !this.get(hint)) {
      lo = this.base;
      hi = this.base + this.samples.length - 2;
    } else {
      lo = Math.max(this.base, hint - 24);
      hi = Math.min(this.base + this.samples.length - 2, hint + 24);
    }
    let best = Infinity;
    let bi = lo;
    let bt = 0;
    for (let id = lo; id <= hi; id++) {
      const a = this.samples[id - this.base];
      const b = this.samples[id - this.base + 1];
      const bx = b.x - a.x;
      const bz = b.z - a.z;
      const t = clamp(((x - a.x) * bx + (z - a.z) * bz) / (bx * bx + bz * bz), 0, 1);
      const fx = a.x + bx * t - x;
      const fz = a.z + bz * t - z;
      const d2 = fx * fx + fz * fz;
      if (d2 < best) {
        best = d2;
        bi = id;
        bt = t;
      }
    }
    const a = this.samples[bi - this.base];
    const b = this.samples[bi - this.base + 1];
    const fx = a.x + (b.x - a.x) * bt;
    const fz = a.z + (b.z - a.z) * bt;
    const h = a.h + wrapPi(b.h - a.h) * bt;
    out.id = bi;
    out.t = bt;
    out.x = fx;
    out.z = fz;
    out.h = h;
    out.lateral = (x - fx) * Math.cos(h) - (z - fz) * Math.sin(h);
    out.s = a.s + (b.s - a.s) * bt;
    out.y = a.y + (b.y - a.y) * bt;
    out.k = a.k + (b.k - a.k) * bt;
    out.bank = a.bank + (b.bank - a.bank) * bt;
    out.grade = a.grade + (b.grade - a.grade) * bt;
    out.upL = bt < 0.5 ? a.upL : b.upL;
    out.parapet = a.parapet && b.parapet;
    return out;
  }

  /** World position of a point `lateral` metres left of the centreline at sample `id`. */
  pointAt(id: number, lateral: number): { x: number; y: number; z: number; h: number } {
    const p = this.at(id);
    return {
      x: p.x + Math.cos(p.h) * lateral,
      y: p.y - p.bank * lateral,
      z: p.z - Math.sin(p.h) * lateral,
      h: p.h,
    };
  }
}

export function newProjection(): Projection {
  return { id: 0, t: 0, lateral: 0, s: 0, x: 0, z: 0, y: 0, h: 0, k: 0, bank: 0, grade: 0, upL: 1, parapet: true };
}
