import { wrapPi } from "../core/noise";
import { type Road, resample, SPACING } from "./network";

type P = { x: number; z: number };

/** No point ends up further than this from where it was mapped (bar junction ends, which follow their road). */
export const MAX_SHIFT = 3.5;
/** How far the leash holds while relaxing; the free passes after it use up some of the rest. */
const LEASH = 2;
/** Relaxation passes at SPACING; spreads a bend over roughly 18 m either side. */
const PASSES = 40;
/** Final unleashed passes, which round off the creases left where the leash was holding. */
const FREE = 6;
/** A road end this close to an earlier road is a junction on it. */
const JOIN = 1.5;
/** An end this close still routes onto that road (see Router), so it has to stay as close. */
const LINK = 20;

/**
 * Rounds off the corners of mapped roads, which arrive as straight chords meeting at a point.
 * Takes roads in build order: dead ends stay put and ends on or beside an earlier road move with
 * it, so the network connects exactly as before.
 */
export function smoothRoads(lines: P[][]): P[][] {
  const out: P[][] = [];
  for (const [k, line] of lines.entries()) {
    const src = resample(line, SPACING);
    // resample may stop just short of the last point; the road must still end where it was mapped.
    src[src.length - 1] = line[line.length - 1];
    const pts = src.map((p) => ({ x: p.x, z: p.z }));
    for (const end of [0, pts.length - 1]) {
      let near = { d: LINK, p: src[end] };
      let to = -1;
      for (let j = 0; j < k; j++) {
        const hit = nearestOn(lines[j], src[end]);
        if (hit.d < near.d) [near, to] = [hit, j];
      }
      if (to < 0) continue;
      const on = nearestOn(out[to], near.p).p;
      pts[end] = near.d <= JOIN ? on : { x: src[end].x + on.x - near.p.x, z: src[end].z + on.z - near.p.z };
    }
    for (let pass = 0; pass < PASSES + FREE; pass++) {
      let px = pts[0].x;
      let pz = pts[0].z;
      for (let i = 1; i < pts.length - 1; i++) {
        const { x, z } = pts[i];
        let nx = x + 0.5 * ((px + pts[i + 1].x) / 2 - x);
        let nz = z + 0.5 * ((pz + pts[i + 1].z) / 2 - z);
        const d = Math.hypot(nx - src[i].x, nz - src[i].z);
        if (pass < PASSES && d > LEASH) {
          nx = src[i].x + ((nx - src[i].x) * LEASH) / d;
          nz = src[i].z + ((nz - src[i].z) * LEASH) / d;
        }
        [px, pz] = [x, z];
        pts[i] = { x: nx, z: nz };
      }
    }
    out.push(pts);
  }
  return out;
}

/** Closest point of a polyline to q. */
export function nearestOn(line: P[], q: P): { d: number; p: P } {
  let best = { d: Infinity, p: line[0] };
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const dx = line[i].x - a.x;
    const dz = line[i].z - a.z;
    const t = Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    const p = { x: a.x + dx * t, z: a.z + dz * t };
    const d = Math.hypot(q.x - p.x, q.z - p.z);
    if (d < best.d) best = { d, p };
  }
  return best;
}

/** Most a drawn road may turn between two rows of its mesh. */
const ROW_TURN = (4 * Math.PI) / 180;

/**
 * Mesh rows for the segment after sample i (its start included, its end not): a curve through both
 * samples along their headings, so bends are drawn round instead of as 4 m facets. Height stays
 * linear, matching the surface the wheels feel.
 */
export function curveRows(r: Road, i: number): { x: number; y: number; z: number; h: number; s: number }[] {
  const j = i + 1;
  const chord = Math.atan2(r.x[j] - r.x[i], r.z[j] - r.z[i]);
  const a = wrapPi(r.h[i] - chord);
  const b = wrapPi(r.h[j] - chord);
  // The curve bends hardest at one of its ends: that rate, over the segment, sets the row count.
  const bend = Math.max(Math.abs(4 * a + 2 * b), Math.abs(2 * a + 4 * b));
  const parts = Math.min(8, Math.max(1, Math.ceil(bend / ROW_TURN)));
  const len = Math.hypot(r.x[j] - r.x[i], r.z[j] - r.z[i]);
  const ax = Math.sin(r.h[i]) * len;
  const az = Math.cos(r.h[i]) * len;
  const bx = Math.sin(r.h[j]) * len;
  const bz = Math.cos(r.h[j]) * len;
  return Array.from({ length: parts }, (_, n) => {
    const t = n / parts;
    const t2 = t * t;
    const t3 = t2 * t;
    // Cubic Hermite basis and its derivative.
    const p0 = 2 * t3 - 3 * t2 + 1;
    const p1 = -2 * t3 + 3 * t2;
    const m0 = t3 - 2 * t2 + t;
    const m1 = t3 - t2;
    const dp = 6 * t2 - 6 * t;
    const dm0 = 3 * t2 - 4 * t + 1;
    const dm1 = 3 * t2 - 2 * t;
    return {
      x: p0 * r.x[i] + p1 * r.x[j] + m0 * ax + m1 * bx,
      y: r.y[i] + (r.y[j] - r.y[i]) * t,
      z: p0 * r.z[i] + p1 * r.z[j] + m0 * az + m1 * bz,
      h: n === 0 ? r.h[i] : Math.atan2(dp * (r.x[i] - r.x[j]) + dm0 * ax + dm1 * bx, dp * (r.z[i] - r.z[j]) + dm0 * az + dm1 * bz),
      s: r.s[i] + (r.s[j] - r.s[i]) * t,
    };
  });
}
