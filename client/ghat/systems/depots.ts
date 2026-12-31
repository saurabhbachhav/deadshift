import type { Road, RoadNet } from "../roads/network";
import { allPlaces } from "../world/places";
import type { Site, SiteKind } from "../world/settlements";

export type DepotKind = "stand" | "pump" | "garage" | "checkpost";

/** A place the bus stops at: a point in the near lane in front of the building. */
export interface Depot {
  id: string;
  kind: DepotKind;
  /** Settlement id for stands; a readable label otherwise. */
  place: string;
  name: string;
  x: number;
  z: number;
  y: number;
  /** Road heading at the stop. */
  h: number;
  road: number;
  i: number;
  /** +1 if the building is left of the road's direction. */
  side: number;
  site: Site;
}

const KINDS: Partial<Record<SiteKind, DepotKind>> = {
  busStand: "stand",
  petrolPump: "pump",
  garage: "garage",
  policeChowki: "checkpost",
};

const LABEL: Record<DepotKind, string> = {
  stand: "bus stand",
  pump: "petrol pump",
  garage: "garage",
  checkpost: "police checkpost",
};

/** Which side of road r, at sample i, the point lies on (+1 left). */
export function sideOf(r: Road, i: number, x: number, z: number): number {
  const h = r.h[i];
  return (x - r.x[i]) * Math.cos(h) - (z - r.z[i]) * Math.sin(h) >= 0 ? 1 : -1;
}

export function buildDepots(sites: readonly Site[], net: RoadNet): Depot[] {
  const places = allPlaces();
  const out: Depot[] = [];
  for (const s of sites) {
    const kind = KINDS[s.kind];
    if (!kind) continue;
    const r = net.roads[s.road];
    if (!r) continue;
    const i = Math.max(1, Math.min(r.n - 2, s.i));
    const side = sideOf(r, i, s.x, s.z);
    const p = r.point(i, side * Math.max(1.2, r.spec.hw - 1.4));
    const near = places.find((q) => q.id === s.place);
    const town = near ? near.name : r.name;
    out.push({
      id: `${kind}:${s.place}:${s.road}:${s.i}`,
      kind,
      place: s.place,
      name: `${town} ${LABEL[kind]}`,
      x: p.x,
      z: p.z,
      y: p.y,
      h: p.h,
      road: s.road,
      i,
      side,
      site: s,
    });
  }
  return out;
}

export function nearestDepot(depots: readonly Depot[], kind: DepotKind, x: number, z: number): { d: Depot; dist: number } | null {
  let best: Depot | null = null;
  let bd = Infinity;
  for (const d of depots) {
    if (d.kind !== kind) continue;
    const dist = Math.hypot(d.x - x, d.z - z);
    if (dist < bd) {
      bd = dist;
      best = d;
    }
  }
  return best ? { d: best, dist: bd } : null;
}
