import { clamp, fbm, smoothstep } from "../core/noise";
import type { RoadDef } from "../roads/network";
import { smoothRoads } from "../roads/smooth";
import type { ServiceDef } from "../systems/services";
import type { Place } from "../world/layout";
import type { SiteKind } from "../world/settlements";
import type { VillageSpec } from "../world/villages";
import { type Field, type NalaHit, RealRegion } from "./region";
import { VINCHURE } from "./vinchure";

/**
 * A real place joined to the procedural Ghats. Adding one = a baked data folder plus one entry in REGIONS.
 * Everything here is a pure function of (x, z) so physics, rendering, workers and tests agree.
 */
export interface RegionDef {
  region: RealRegion;
  /** Hill range between the old plateau and the region, crossed by the connector at a saddle. */
  divide: { x: number; halfW: number; height: number; passZ: number; passHalfW: number; passHeight: number };
  /** Ghat road from an existing place over the divide to the first point of the region's first road. */
  connector: { name: string; from: string; heading: number; via: { x: number; z: number; kmax: number; wiggle?: number; stop?: number }[] };
  /** Named spots outside the baked data (e.g. the pass). */
  extraPlaces: Place[];
  /** Buildings per place id, nearest the centre first. */
  programs: Record<string, SiteKind[]>;
  /** Villages with a plan of their own; each stands at its plan's centre rather than at its census point. */
  villages: VillageSpec[];
  services: ServiceDef[];
  /** Guide signs from the connector's junction to `home`; `via` places are signed at the first junction, `beyond` is named without a distance. */
  guide: { home: string; via: string[]; beyond?: string };
}

export const REGIONS: RegionDef[] = [VINCHURE];

/** Where a footpath's bare earth ends, from its middle. */
const LANE_EDGE = 5;

/** Largest x any region (plus its rim margin) needs; the world grows east to fit. */
export function regionsMaxX(base: number): number {
  return REGIONS.reduce((m, r) => Math.max(m, r.region.b.x1 + 600), base);
}

function divideHeight(d: RegionDef["divide"], x: number, z: number): number {
  const crest = d.x + 110 * fbm(z / 900, 0.5, 2, 311);
  const t = (x - crest) / d.halfW;
  if (t <= -1 || t >= 1) return 0;
  const bump = Math.cos((t * Math.PI) / 2) ** 2;
  const pass = Math.abs(z - d.passZ) < d.passHalfW ? Math.cos(((z - d.passZ) / d.passHalfW) * (Math.PI / 2)) ** 2 : 0;
  const top = d.height * (1 + 0.25 * fbm(z / 700, 3.1, 3, 313) * (1 - pass));
  return bump * (top + (d.passHeight - top) * pass);
}

/** Adds the divides and blends each region's real heights in (before the shared small-scale relief). */
export function shapeRegions(x: number, z: number, h: number): number {
  for (const r of REGIONS) {
    h += divideHeight(r.divide, x, z);
    if (!r.region.contains(x, z)) continue;
    const w = r.region.weight(x, z);
    if (w > 0) h += (r.region.height(x, z) - h) * w;
  }
  return h;
}

/** 0 in the monsoon-green Ghats, 1 in the dry-winter Deccan regions; fades over ~1.3 km outside each region. */
export function dryness(x: number, z: number): number {
  let best = 0;
  for (const { region } of REGIONS) {
    const b = region.b;
    const dx = Math.max(b.x0 - x, 0, x - b.x1);
    const dz = Math.max(b.z0 - z, 0, z - b.z1);
    best = Math.max(best, 1 - smoothstep(0, 1300, Math.hypot(dx, dz)));
  }
  return best;
}

const HOMES = REGIONS.flatMap((r) => r.region.data.places.filter((p) => p.id === r.guide.home));

/** Each planned village with a circle round everything it touches. */
const PLANNED = REGIONS.flatMap((r) => r.villages).map((spec) => ({
  spec,
  reach: Math.max(...spec.earth.map(([x, z, r]) => Math.hypot(x - spec.x, z - spec.z) + earthEdge(r)), ...spec.lanes.flat().map(([x, z]) => Math.hypot(x - spec.x, z - spec.z) + LANE_EDGE)),
}));

function earthEdge(r: number): number {
  return r * 1.4 + 8;
}

/** 1 in the built-up lanes of a village, fading to 0 in the fields around it. */
export function gaothanWeight(x: number, z: number): number {
  let best = 0;
  for (const p of HOMES) best = Math.max(best, 1 - smoothstep(190, 290, Math.hypot(x - p.x, z - p.z)));
  for (const { spec, reach } of PLANNED) {
    if (Math.hypot(x - spec.x, z - spec.z) > reach) continue;
    for (const [ex, ez, r] of spec.earth) best = Math.max(best, 1 - smoothstep(r, earthEdge(r), Math.hypot(x - ex, z - ez)));
  }
  return best;
}

/** 1 on a village footpath, 0 off it. */
export function laneWeight(x: number, z: number): number {
  let nearest = Infinity;
  for (const { spec, reach } of PLANNED) {
    if (Math.hypot(x - spec.x, z - spec.z) > reach) continue;
    for (const lane of spec.lanes)
      for (let k = 1; k < lane.length; k++) {
        const [ax, az] = lane[k - 1];
        const [dx, dz] = [lane[k][0] - ax, lane[k][1] - az];
        const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
        nearest = Math.min(nearest, Math.hypot(x - ax - dx * t, z - az - dz * t));
      }
  }
  return 1 - smoothstep(2.2, LANE_EDGE, nearest);
}

export function regionAt(x: number, z: number): RealRegion | null {
  for (const { region } of REGIONS) if (region.contains(x, z)) return region;
  return null;
}

export function regionWeight(x: number, z: number): number {
  const r = regionAt(x, z);
  return r ? r.weight(x, z) : 0;
}

export function nalaAt(x: number, z: number): NalaHit | null {
  return regionAt(x, z)?.nala(x, z) ?? null;
}

export function fieldAt(x: number, z: number): Field | null {
  return regionAt(x, z)?.field(x, z) ?? null;
}

export function regionPlaces(): Place[] {
  return REGIONS.flatMap((r) => [
    ...r.region.data.places.map((p): Place => {
      const { x, z } = r.villages.find((v) => v.id === p.id) ?? p;
      return { id: p.id, name: p.name, marathi: p.marathi, kind: p.kind, x, z, r: p.kind === "town" ? 240 : 190 };
    }),
    ...r.extraPlaces,
  ]);
}

export function regionProgram(placeId: string): SiteKind[] | undefined {
  for (const r of REGIONS) if (r.programs[placeId]) return r.programs[placeId];
  return undefined;
}

export function regionVillage(placeId: string): VillageSpec | undefined {
  return PLANNED.find(({ spec }) => spec.id === placeId)?.spec;
}

export function regionServices(): ServiceDef[] {
  return REGIONS.flatMap((r) => r.services);
}

/** Baked roads as road defs, with their own carriageway widths. */
export function regionRoadDefs(r: RegionDef): RoadDef[] {
  const lines = r.region.data.roads.map((road) => {
    const pts: { x: number; z: number }[] = [];
    for (let i = 0; i < road.pts.length; i += 2) pts.push({ x: road.pts[i], z: road.pts[i + 1] });
    return pts;
  });
  const smooth = smoothRoads(lines);
  return r.region.data.roads.map((road, k) => ({
    name: road.name,
    kind: road.kind,
    pts: smooth[k],
    to: road.to,
    from: "",
    spec: { hw: road.hw, parapets: road.cls !== "track" },
  }));
}

/** First point of the region's first (highest class) road, where the connector lands. */
export function connectorEnd(r: RegionDef): { x: number; z: number } {
  const p = r.region.data.roads[0].pts;
  return { x: p[0], z: p[1] };
}
