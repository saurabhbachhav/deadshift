import { clamp, mulberry32 } from "../core/noise";
import { newHit, type Road, type RoadNet, SPACING, STRUCT_NONE } from "../roads/network";
import { nalaAt, REGIONS, regionProgram, regionVillage } from "../regions/registry";
import type { TileName } from "./kit/atlas";
import { RURAL_FOOTPRINTS } from "./kit/ruralFootprints";
import { PLACES, type Place, SEA_LEVEL, WORLD } from "./layout";
import { riverAt } from "./rivers";
import { layVillage, type PlotRequest } from "./villages";

/** Mirrors world/kit FOOTPRINTS (kept here so the terrain worker need not load three); a test keeps them equal. */
export const SITE_FOOTPRINTS = {
  house: { halfW: 4.4, halfD: 4.0, height: 4.8 },
  house2: { halfW: 4.0, halfD: 3.1, height: 7.85 },
  shop: { halfW: 2.35, halfD: 3.15, height: 4.05 },
  chaiTapri: { halfW: 1.45, halfD: 2.35, height: 2.9 },
  temple: { halfW: 3.05, halfD: 4.3, height: 9.15 },
  shrine: { halfW: 0.9, halfD: 0.75, height: 2.75 },
  busStand: { halfW: 6.45, halfD: 2.3, height: 3.85 },
  petrolPump: { halfW: 7.05, halfD: 6.05, height: 6.2 },
  garage: { halfW: 3.3, halfD: 3.15, height: 4.8 },
  viewpointParking: { halfW: 6.0, halfD: 2.8, height: 2.2 },
  policeChowki: { halfW: 1.3, halfD: 1.3, height: 3.3 },
  waterTank: { halfW: 2.45, halfD: 2.45, height: 11.85 },
  ...RURAL_FOOTPRINTS,
} as const;

export type SiteKind = keyof typeof SITE_FOOTPRINTS;

export interface Site {
  kind: SiteKind;
  x: number;
  z: number;
  y: number;
  /** Rotation about +y; the front (+z local) faces the road. */
  rot: number;
  seed: number;
  place: string;
  /** Road and sample the front faces, for stops and pumps. */
  road: number;
  i: number;
  /** Electric poles: offset to the pole the wires run to. */
  wire?: readonly [number, number, number];
  /** Its pad's soft rim leaves the road's cutting alone, so no ridge of earth is left between the two. */
  keepsCutting?: boolean;
  /** Name boards: the atlas tile lettered on them. */
  label?: TileName;
}

/** Land height as the buildings see it (carved terrain). */
export interface SiteGround {
  height(x: number, z: number): number;
}

/** What each kind of place gets, nearest the centre first. */
const PROGRAM: Record<string, SiteKind[]> = {
  town: ["busStand", "temple", "shop", "chaiTapri", "shop", "petrolPump", "shop", "garage", "shop", "house2", "shop", "house2", "chaiTapri", "house", "waterTank", "house2", "house", "shrine", "house", "house2", "house", "house", "house2", "house", "house", "house"],
  village: ["busStand", "temple", "chaiTapri", "shop", "house", "shop", "house", "house2", "shrine", "house", "house", "waterTank", "house", "house2", "house", "house"],
  viewpoint: ["viewpointParking", "chaiTapri"],
};

/** Extra roadside sites away from the places: highway pumps and garages, wayside shrines and tapris. */
const WAYSIDE: { road: string; at: number; kind: SiteKind }[] = [
  { road: "Ambeghat Ghat Road", at: 0.08, kind: "petrolPump" },
  { road: "Ambeghat Ghat Road", at: 0.36, kind: "shrine" },
  { road: "Ambeghat Ghat Road", at: 0.62, kind: "chaiTapri" },
  { road: "Old Kokan Ghat", at: 0.5, kind: "chaiTapri" },
  { road: "Old Kokan Ghat", at: 0.3, kind: "shrine" },
  { road: "Devrai Road", at: 0.5, kind: "garage" },
  { road: "Pimpalgaon Road", at: 0.55, kind: "shrine" },
  { road: "Harnai Road", at: 0.6, kind: "petrolPump" },
  { road: "Kasarwadi Road", at: 0.7, kind: "petrolPump" },
  { road: "Ambeghat Ghat Road", at: 0.03, kind: "policeChowki" },
  { road: "Kasarwadi Road", at: 0.2, kind: "policeChowki" },
  { road: "Harnai Road", at: 0.35, kind: "policeChowki" },
];

const hit = newHit();
/** Most the land may fall across a plot; the terrain levels a pad under each building. */
const MAX_FALL = 4;
/** Buildings keep this far from road junctions so a turning bus's swept corner stays clear. */
const JUNCTION_CLEAR = 18;
/** Width of the cut/fill blend around a pad. */
export const PAD_BLEND = 7;
/** Village floors within this many metres of each other differ by at most a step. */
const NEIGHBOUR_REACH = 5;
const NEIGHBOUR_STEP = 0.45;

/** Stand on the ground as it lies: a levelled pad this close to the road would bank earth onto it. */
export const UNLEVELLED: ReadonlySet<SiteKind> = new Set<SiteKind>(["vijKhamb", "gavFalak"]);

type Plot = Pick<Site, "kind" | "x" | "z" | "rot">;

const siteSeed = (x: number, z: number) => (Math.imul(Math.round(x * 7), 73856093) ^ Math.imul(Math.round(z * 7), 19349663)) >>> 0;

/** Whether two footprints come within `gap` metres (separating-axis test on the turned rectangles). */
export function overlaps(a: Plot, b: Plot, gap: number): boolean {
  const fa = SITE_FOOTPRINTS[a.kind];
  const fb = SITE_FOOTPRINTS[b.kind];
  const [dx, dz] = [b.x - a.x, b.z - a.z];
  const turn = a.rot - b.rot;
  const [c, s] = [Math.abs(Math.cos(turn)), Math.abs(Math.sin(turn))];
  const across = (p: Plot) => Math.abs(Math.cos(p.rot) * dx - Math.sin(p.rot) * dz);
  const along = (p: Plot) => Math.abs(Math.sin(p.rot) * dx + Math.cos(p.rot) * dz);
  return (
    across(a) < fa.halfW + gap + c * fb.halfW + s * fb.halfD &&
    along(a) < fa.halfD + gap + s * fb.halfW + c * fb.halfD &&
    across(b) < fb.halfW + gap + c * fa.halfW + s * fa.halfD &&
    along(b) < fb.halfD + gap + s * fa.halfW + c * fa.halfD
  );
}

function footprintCorners(s: { kind: SiteKind; x: number; z: number; rot: number }, pad = 0): [number, number][] {
  const f = SITE_FOOTPRINTS[s.kind];
  const c = Math.cos(s.rot);
  const n = Math.sin(s.rot);
  const out: [number, number][] = [];
  for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0], [0, 1], [0, -1], [1, 0], [-1, 0]]) {
    const lx = u * (f.halfW + pad);
    const lz = v * (f.halfD + pad);
    // Local +x, +z rotated by rot about +y.
    out.push([s.x + c * lx + n * lz, s.z - n * lx + c * lz]);
  }
  return out;
}

/** Deterministic towns, villages and wayside stops along the road network. */
export class Settlements {
  readonly sites: Site[] = [];
  private grid = new Map<number, number[]>();
  /** How strongly the last pad() call levelled the land (0..1). */
  padWeight = 0;
  private static CELL = 64;
  private junctions: { x: number; z: number }[] = [];

  constructor(private net: RoadNet, private ground: SiteGround) {
    for (const r of net.roads) {
      for (const e of [0, r.n - 1]) {
        const j = net.nearest(r.x[e], r.z[e], 20, hit, r.id);
        if (j && j.road.id !== r.id) this.junctions.push({ x: r.x[e], z: r.z[e] });
      }
    }
    for (const p of PLACES) {
      if (regionVillage(p.id)) continue;
      const program = regionProgram(p.id) ?? PROGRAM[p.kind];
      if (program) this.settle(p, program);
    }
    for (const w of WAYSIDE) {
      const r = net.roads.find((q) => q.name === w.road);
      if (!r) continue;
      const i0 = Math.round(w.at * (r.n - 1));
      for (let d = 0; d < 60; d++) {
        const i = i0 + (d % 2 ? -1 : 1) * Math.ceil(d / 2) * 2;
        if (this.tryFront(r, i, 1, w.kind, `${w.road}#${i}`, 0) || this.tryFront(r, i, -1, w.kind, `${w.road}#${i}`, 0)) break;
      }
    }
    for (const { region } of REGIONS) {
      for (const f of region.data.farms) {
        // OSM outlines put the long side along local x; the kit's long side is x too.
        this.tryAt(f.len > 11 ? "kandaChaal" : "ruralHouse", f.x, f.z, f.rot - Math.PI / 2, `farm:${region.data.id}`);
      }
    }
    // After the mapped farms, so real buildings keep their ground.
    for (const { villages } of REGIONS)
      for (const spec of villages) layVillage(spec, net, SITE_FOOTPRINTS, (plot) => this.tryVillagePlot(plot, spec.id));
  }

  private settle(p: Place, program: SiteKind[]) {
    // Every paved road sample within the place, nearest the centre first.
    const slots: { r: Road; i: number; d: number }[] = [];
    for (const r of this.net.roads) {
      if (r.kind === "dirt") continue;
      for (let i = 4; i < r.n - 4; i += 3) {
        const d = Math.hypot(r.x[i] - p.x, r.z[i] - p.z);
        if (d < p.r * 1.15 && r.struct[i] === STRUCT_NONE) slots.push({ r, i, d });
      }
    }
    slots.sort((a, b) => a.d - b.d);
    const rng = mulberry32(p.id.split("").reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 16777619), 2166136261));
    let next = 0;
    // Frontage first; houses fill a second row behind it if the road runs out.
    for (const row of [0, 1]) {
      for (const s of slots) {
        if (next >= program.length) break;
        const kind = program[next];
        if (row === 1 && (kind === "busStand" || kind === "petrolPump" || kind === "viewpointParking")) {
          next++;
          continue;
        }
        const first = rng() < 0.5 ? 1 : -1;
        if (this.tryFront(s.r, s.i, first, kind, p.id, rng(), row) || this.tryFront(s.r, s.i, -first, kind, p.id, rng(), row)) next++;
      }
    }
  }

  /** A building fronting road r at sample i, on the given side; false if the plot is unusable. */
  private tryFront(r: Road, i: number, side: number, kind: SiteKind, place: string, jitter: number, row = 0): boolean {
    if (i < 2 || i > r.n - 3 || r.struct[i] !== STRUCT_NONE) return false;
    const f = SITE_FOOTPRINTS[kind];
    // Nothing fronts a parapet: there would be no way in from the road.
    const par = side > 0 ? r.parL : r.parR;
    const span = Math.ceil(f.halfW / SPACING) + 1;
    for (let k = Math.max(0, i - span); k <= Math.min(r.n - 1, i + span); k++) if (par[k]) return false;
    // Clears the road check below (corners grown 1.2 m must stay flat + 0.8 away) with 0.4 m spare.
    const setback = r.flat + 2.4 + f.halfD + jitter * 2.5 + row * 14;
    const h = r.h[i];
    // Left of travel is (cos h, −sin h).
    const x = r.x[i] + Math.cos(h) * setback * side;
    const z = r.z[i] - Math.sin(h) * setback * side;
    // Front (+z local) faces the road: local +z → (sin rot, cos rot) must point back toward the centreline.
    const rot = Math.atan2(-Math.cos(h) * side, Math.sin(h) * side);
    // Floors sit at road level (a kerb up), so buses can pull in; the pad cuts or fills the rest.
    return this.tryPlot(kind, x, z, rot, r.y[i] + 0.15, place, r.id, i);
  }

  /** A real farm building from OpenStreetMap, levelled at its own ground. */
  tryAt(kind: SiteKind, x: number, z: number, rot: number, place: string): boolean {
    return this.tryPlot(kind, x, z, rot, this.ground.height(x, z) + 0.15, place, -1, 0);
  }

  private tryPlot(kind: SiteKind, x: number, z: number, rot: number, y: number, place: string, road: number, i: number): boolean {
    const f = SITE_FOOTPRINTS[kind];
    const range = this.plotRange(kind, x, z, rot);
    if (!range || range.hi - y > MAX_FALL || y - range.lo > MAX_FALL) return false;
    const radius = Math.hypot(f.halfW, f.halfD) + 1.5;
    if (this.near(x, z, radius + 9).some((s) => Math.hypot(s.x - x, s.z - z) < radius + Math.hypot(SITE_FOOTPRINTS[s.kind].halfW, SITE_FOOTPRINTS[s.kind].halfD) + 1.5)) return false;
    this.add({ kind, x, z, y, rot, seed: siteSeed(x, z), place, road, i });
    return true;
  }

  /** A plot in a planned village: neighbours may stand as close as its gap, and floors beside each other step gently. */
  private tryVillagePlot({ kind, x, z, rot, y, road, i, gap, label }: PlotRequest, place: string): Site | null {
    const range = this.plotRange(kind, x, z, rot);
    if (!range) return null;
    const plot = { kind, x, z, rot };
    const around = this.near(x, z, 24);
    if (around.some((s) => overlaps(plot, s, gap))) return null;
    let floor = y ?? (range.lo + range.hi) / 2 + 0.15;
    for (const s of around) if (!UNLEVELLED.has(s.kind) && overlaps(plot, s, NEIGHBOUR_REACH)) floor = clamp(floor, s.y - NEIGHBOUR_STEP, s.y + NEIGHBOUR_STEP);
    if (range.hi - floor > MAX_FALL || floor - range.lo > MAX_FALL) return null;
    const site: Site = { kind, x, z, y: floor, rot, seed: siteSeed(x, z), place, road, i, label, keepsCutting: true };
    this.add(site);
    return site;
  }

  /** Lowest and highest ground on a plot, or null if it touches a road, junction, river, nala or the world's edge. */
  private plotRange(kind: SiteKind, x: number, z: number, rot: number): { lo: number; hi: number } | null {
    const site = { kind, x, z, rot };
    if (x < WORLD.minX + 60 || x > WORLD.maxX - 60 || z < WORLD.minZ + 60 || z > WORLD.maxZ - 60) return null;
    const corners = footprintCorners(site, 1.2);
    let lo = Infinity;
    let hi = -Infinity;
    for (const [cx, cz] of corners) {
      if (this.junctions.some((j) => Math.hypot(j.x - cx, j.z - cz) < JUNCTION_CLEAR)) return null;
      const near = this.net.nearest(cx, cz, 30, hit);
      if (near && near.dist < near.road.flat + 0.8) return null;
      const river = riverAt(cx, cz);
      if (river && river.d < river.halfW + 6) return null;
      const nala = nalaAt(cx, cz);
      if (nala && nala.d < nala.hw + 8) return null;
      const y = this.ground.height(cx, cz);
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
    }
    return lo < SEA_LEVEL + 1.5 ? null : { lo, hi };
  }

  private add(s: Site) {
    const idx = this.sites.length;
    this.sites.push(s);
    const f = SITE_FOOTPRINTS[s.kind];
    const rad = Math.hypot(f.halfW, f.halfD);
    const C = Settlements.CELL;
    for (let cz = Math.floor((s.z - rad) / C); cz <= Math.floor((s.z + rad) / C); cz++) {
      for (let cx = Math.floor((s.x - rad) / C); cx <= Math.floor((s.x + rad) / C); cx++) {
        const key = cz * 4096 + cx;
        let list = this.grid.get(key);
        if (!list) this.grid.set(key, (list = []));
        list.push(idx);
      }
    }
  }

  /** Sites whose cells touch the square of half-size r around (x, z). */
  near(x: number, z: number, r: number): Site[] {
    const C = Settlements.CELL;
    const out = new Set<Site>();
    for (let cz = Math.floor((z - r) / C); cz <= Math.floor((z + r) / C); cz++) {
      for (let cx = Math.floor((x - r) / C); cx <= Math.floor((x + r) / C); cx++) {
        for (const i of this.grid.get(cz * 4096 + cx) ?? []) out.add(this.sites[i]);
      }
    }
    return [...out];
  }

  /** Sets poles and name boards on the finished ground, once every building's pad is levelled. */
  standProps() {
    for (const s of this.sites) {
      if (!UNLEVELLED.has(s.kind)) continue;
      s.y = this.ground.height(s.x, s.z);
      if (s.wire) s.wire = [s.wire[0], this.ground.height(s.x + s.wire[0], s.z + s.wire[2]) - s.y, s.wire[2]];
    }
  }

  /** Land height h levelled toward the nearest building pad: flat on the footprint plus a metre, blending out over PAD_BLEND. */
  pad(x: number, z: number, h: number): number {
    let best = 0;
    this.padWeight = 0;
    let y = h;
    for (const s of this.near(x, z, PAD_BLEND + 10)) {
      if (UNLEVELLED.has(s.kind)) continue;
      const f = SITE_FOOTPRINTS[s.kind];
      const dx = x - s.x;
      const dz = z - s.z;
      const c = Math.cos(s.rot);
      const n = Math.sin(s.rot);
      const ox = Math.max(0, Math.abs(c * dx - n * dz) - f.halfW - 1);
      const oz = Math.max(0, Math.abs(n * dx + c * dz) - f.halfD - 1);
      const d = Math.hypot(ox, oz);
      if (d >= PAD_BLEND) continue;
      const t = 1 - d / PAD_BLEND;
      const w = t * t * (3 - 2 * t);
      if (w > best) {
        best = w;
        this.padWeight = s.keepsCutting ? w ** 4 : w;
        y = h + (s.y - h) * w;
      }
    }
    return y;
  }

  /** True when (x, z) lies within a building's footprint grown by pad metres. */
  blocked(x: number, z: number, pad: number): boolean {
    for (const s of this.near(x, z, 12)) {
      const f = SITE_FOOTPRINTS[s.kind];
      const dx = x - s.x;
      const dz = z - s.z;
      const c = Math.cos(s.rot);
      const n = Math.sin(s.rot);
      const lx = c * dx - n * dz;
      const lz = n * dx + c * dz;
      if (Math.abs(lx) < f.halfW + pad && Math.abs(lz) < f.halfD + pad) return true;
    }
    return false;
  }
}

/** Corners of a site's footprint in order, for wall colliders. */
export function siteOutline(s: Site): [number, number][] {
  return footprintCorners(s).slice(0, 4);
}
