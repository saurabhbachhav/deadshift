import { clamp, mulberry32, wrapPi } from "../core/noise";
import { connectorEnd, REGIONS, regionRoadDefs } from "../regions/registry";
import { escarpmentX, place, rawHeight, SEED } from "../world/layout";
import type { RoadDef, RoadKind } from "./network";

const STEP = 4;

/** Turtle that lays a smooth road polyline with a curvature limit. Heading h → direction (sin h, cos h). */
export class PathBuilder {
  pts: { x: number; z: number }[] = [];
  x: number;
  z: number;
  h: number;
  private s = 0;
  private rng: () => number;

  constructor(x: number, z: number, h: number, seed: number) {
    this.x = x;
    this.z = z;
    this.h = h;
    this.rng = mulberry32(seed);
    this.pts.push({ x, z });
  }

  private advance(turn: number) {
    this.h += turn;
    this.x += Math.sin(this.h) * STEP;
    this.z += Math.cos(this.h) * STEP;
    this.s += STEP;
    this.pts.push({ x: this.x, z: this.z });
  }

  /** Steers toward (tx, tz) with natural meanders until within `stop` metres. */
  goTo(tx: number, tz: number, o: { kmax?: number; wiggle?: number; period?: number; stop?: number } = {}) {
    const kmax = o.kmax ?? 1 / 60;
    const wiggle = o.wiggle ?? 0.35;
    const period = o.period ?? 260;
    const stop = o.stop ?? 10;
    const phase = this.rng() * 10;
    for (let n = 0; n < 5000; n++) {
      const dx = tx - this.x;
      const dz = tz - this.z;
      const d = Math.hypot(dx, dz);
      if (d < stop) break;
      // Meanders fade out as we approach the target so we arrive on line.
      const w = wiggle * clamp(d / 250, 0, 1) * (Math.sin(this.s / period + phase) + 0.4 * Math.sin(this.s / (period * 0.37) + phase * 2));
      const want = Math.atan2(dx, dz) + w;
      this.advance(clamp(wrapPi(want - this.h), -kmax * STEP, kmax * STEP));
    }
    return this;
  }

  /** Arc of the given radius; positive angle turns left. */
  arc(radius: number, angle: number) {
    const steps = Math.max(1, Math.round((Math.abs(angle) * radius) / STEP));
    for (let i = 0; i < steps; i++) this.advance(angle / steps);
    return this;
  }

  straight(len: number) {
    const steps = Math.round(len / STEP);
    for (let i = 0; i < steps; i++) this.advance(0);
    return this;
  }

  /**
   * Climbs (or descends) the escarpment in switchbacks. Each leg runs along the scarp,
   * following the contour where the land is at the road's planned height (so cuttings stay
   * modest), never closer than `minSep` to the previous leg. Hairpins bulge toward the next
   * leg, stacking loops up the face like the real ghats. Stops once `targetY` is reached.
   */
  switchbacks(o: { grade: number; legLen: number; targetY: number; radius: number; firstDir: 1 | -1; minSep?: number; maxLegs?: number }) {
    const minSep = o.minSep ?? 26;
    let y = rawHeight(this.x, this.z);
    const climbing = o.targetY > y;
    const sgn = climbing ? 1 : -1;
    let dir: number = o.firstDir;
    let prev: { z: number; d: number }[] = [];
    const maxLegs = o.maxLegs ?? 30;
    for (let leg = 0; leg < maxLegs; leg++) {
      const len = o.legLen * (0.85 + this.rng() * 0.3);
      const steps = Math.round(len / STEP);
      const cur: { z: number; d: number }[] = [];
      let done = false;
      for (let i = 0; i < steps; i++) {
        y += sgn * o.grade * STEP;
        if ((climbing && y >= o.targetY) || (!climbing && y <= o.targetY)) {
          done = true;
          break;
        }
        const zNext = this.z + dir * 24;
        const ex = escarpmentX(zNext);
        let d = contourD(ex, zNext, y);
        // Keep clear of the leg below (climbing: further east; descending: further west).
        const pd = nearestD(prev, zNext);
        if (pd !== null) d = climbing ? Math.max(d, pd + minSep) : Math.min(d, pd - minSep);
        cur.push({ z: zNext, d });
        const want = Math.atan2(ex + d - this.x, zNext - this.z);
        this.advance(clamp(wrapPi(want - this.h), -STEP / 32, STEP / 32));
      }
      prev = cur;
      if (done) break;
      // Hairpin: ~180° turn that bulges toward the next leg (east when climbing, west when descending).
      // Facing south (h≈0) a left turn swings through east; facing north a right turn does.
      const via = (dir > 0 ? 1 : -1) * sgn;
      const turn = wrapPi((dir > 0 ? Math.PI : 0) - this.h);
      let angle = turn;
      if (via > 0 && angle < 0) angle += Math.PI * 2;
      if (via < 0 && angle > 0) angle -= Math.PI * 2;
      this.arc(o.radius, angle);
      y += sgn * o.grade * 0.5 * Math.abs(angle) * o.radius;
      dir = -dir;
    }
    return this;
  }

  def(name: string, kind: RoadKind, from: string, to: string): RoadDef {
    return { name, kind, pts: this.pts, from, to };
  }
}

/** Offset east of the scarp line where the raw land reaches height y (bisection; land rises eastward). */
function contourD(ex: number, z: number, y: number): number {
  let lo = -1300;
  let hi = 500;
  for (let k = 0; k < 14; k++) {
    const mid = (lo + hi) / 2;
    if (rawHeight(ex + mid, z) < y) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

function nearestD(pts: { z: number; d: number }[], z: number): number | null {
  let best: number | null = null;
  let bd = 40;
  for (const p of pts) {
    const dz = Math.abs(p.z - z);
    if (dz < bd) {
      bd = dz;
      best = p.d;
    }
  }
  return best;
}

/** All roads of the world, in build order (later roads join earlier ones). */
export function buildRouteDefs(): RoadDef[] {
  const defs: RoadDef[] = [];
  const P = place;

  // NH-ish main ghat: Sonkhed (lowland) → Ambeghat (plateau) via 12 hairpins below Sunset Point.
  {
    const s = P("sonkhed");
    const zFoot = 480;
    const b = new PathBuilder(s.x, s.z, Math.PI / 2, SEED + 1);
    b.goTo(escarpmentX(zFoot) - 1050, zFoot, { kmax: 1 / 70, wiggle: 0.3 });
    const sp = P("sunset-point");
    b.switchbacks({ grade: 0.072, legLen: 440, targetY: rawHeight(sp.x, sp.z) - 25, radius: 14, firstDir: -1, minSep: 36 });
    b.goTo(sp.x + 60, sp.z - 30, { kmax: 1 / 35, wiggle: 0.15, stop: 12 });
    const a = P("ambeghat");
    b.goTo(a.x, a.z, { kmax: 1 / 80, wiggle: 0.35 });
    defs.push(b.def("Ambeghat Ghat Road", "highway", "Sonkhed", "Ambeghat"));
  }

  // Plateau road north: Ambeghat → Kasarwadi.
  {
    const a = P("ambeghat");
    const k = P("kasarwadi");
    const b = new PathBuilder(a.x, a.z, Math.PI, SEED + 2);
    b.goTo(k.x, k.z, { kmax: 1 / 60, wiggle: 0.45, period: 200 });
    defs.push(b.def("Kasarwadi Road", "highway", "Ambeghat", "Kasarwadi"));
  }

  // Plateau road south: Ambeghat → Devrai, past Tiger's Leap.
  {
    const a = P("ambeghat");
    const t = P("tiger-leap");
    const d = P("devrai");
    const b = new PathBuilder(a.x, a.z, 0, SEED + 3);
    b.goTo(t.x + 140, t.z - 120, { kmax: 1 / 50, wiggle: 0.4 });
    b.goTo(d.x, d.z, { kmax: 1 / 60, wiggle: 0.45 });
    defs.push(b.def("Devrai Road", "highway", "Ambeghat", "Devrai"));
  }

  // Lowland coastal road: Varandha → Sonkhed → Harnai.
  {
    const v = P("varandha");
    const s = P("sonkhed");
    const h = P("harnai");
    const b = new PathBuilder(v.x, v.z, Math.PI * 0.75, SEED + 4);
    b.goTo(s.x, s.z, { kmax: 1 / 55, wiggle: 0.5, period: 180 });
    defs.push(b.def("Varandha Road", "highway", "Varandha", "Sonkhed"));
    const c = new PathBuilder(s.x, s.z, Math.PI * 1.1 - Math.PI, SEED + 5);
    c.goTo(h.x, h.z, { kmax: 1 / 55, wiggle: 0.5, period: 220 });
    defs.push(c.def("Harnai Road", "highway", "Sonkhed", "Harnai Bandar"));
  }

  // Lowland: Sonkhed → Pimpalgaon (village road).
  {
    const s = P("sonkhed");
    const p = P("pimpalgaon");
    const b = new PathBuilder(s.x, s.z, Math.PI * 0.78, SEED + 6);
    b.straight(80);
    b.goTo(p.x, p.z, { kmax: 1 / 40, wiggle: 0.55, period: 150 });
    defs.push(b.def("Pimpalgaon Road", "village", "Sonkhed", "Pimpalgaon"));
  }

  // The old, narrow north ghat: Pimpalgaon → Kokan Kada → Kasarwadi. Tighter hairpins, steeper.
  {
    const p = P("pimpalgaon");
    const zFoot = -2150;
    const b = new PathBuilder(p.x, p.z, Math.PI / 2, SEED + 7);
    b.goTo(escarpmentX(zFoot) - 950, zFoot, { kmax: 1 / 35, wiggle: 0.4 });
    const kk = P("kokan-kada");
    b.switchbacks({ grade: 0.082, legLen: 340, targetY: rawHeight(kk.x, kk.z) - 25, radius: 11, firstDir: 1, minSep: 22 });
    b.goTo(kk.x + 70, kk.z + 40, { kmax: 1 / 30, wiggle: 0.2 });
    const k = P("kasarwadi");
    b.goTo(k.x, k.z, { kmax: 1 / 45, wiggle: 0.45 });
    defs.push(b.def("Old Kokan Ghat", "ghat", "Pimpalgaon", "Kasarwadi"));
  }

  // Dirt shortcut down the southern scarp: Devrai → Harnai road. Steep, loose, no parapets.
  {
    const d = P("devrai");
    const zTop = 2050;
    const b = new PathBuilder(d.x, d.z, -Math.PI / 2, SEED + 8);
    b.goTo(escarpmentX(zTop) + 260, zTop, { kmax: 1 / 30, wiggle: 0.5, period: 120 });
    const end = { x: escarpmentX(1900) - 1300, z: 2050 };
    b.switchbacks({ grade: 0.13, legLen: 250, targetY: rawHeight(end.x + 200, end.z) + 10, radius: 9, firstDir: -1, minSep: 20 });
    b.goTo(end.x, end.z, { kmax: 1 / 30, wiggle: 0.6, period: 110, stop: 14 });
    defs.push(b.def("Devrai Kaccha Rasta", "dirt", "Devrai", "Harnai"));
  }

  // Dirt track out to Kokan Kada cliff edge from Kasarwadi side.
  {
    const k = P("kasarwadi");
    const v = P("kokan-kada");
    const b = new PathBuilder(k.x, k.z, -Math.PI / 2, SEED + 9);
    b.goTo(v.x + 20, v.z - 30, { kmax: 1 / 25, wiggle: 0.6, period: 90 });
    defs.push(b.def("Kada Track", "dirt", "Kasarwadi", "Kokan Kada"));
  }

  // Spur from the Devrai Road out to the Tiger's Leap lookout.
  {
    const t = P("tiger-leap");
    const sx = t.x + 140;
    const sz = t.z - 120;
    const b = new PathBuilder(sx, sz, Math.atan2(t.x - sx, t.z - sz), SEED + 10);
    b.goTo(t.x + 20, t.z - 15, { kmax: 1 / 25, wiggle: 0.3, period: 80, stop: 12 });
    defs.push(b.def("Tiger's Leap Track", "dirt", "Devrai Road", "Tiger's Leap"));
  }

  // Real regions: a ghat road over the divide, landing on the region's main road, then the baked roads.
  REGIONS.forEach((r, k) => {
    const c = r.connector;
    const from = P(c.from);
    const end = connectorEnd(r);
    const b = new PathBuilder(from.x, from.z, c.heading, SEED + 50 + k);
    for (const v of c.via) b.goTo(v.x, v.z, { kmax: v.kmax, wiggle: v.wiggle, stop: v.stop });
    b.goTo(end.x, end.z, { kmax: 1 / 35, wiggle: 0, stop: 6 });
    b.pts.push(end);
    defs.push(b.def(c.name, "ghat", from.name, r.region.data.roads[0].to));
    defs.push(...regionRoadDefs(r));
  });

  return defs;
}
