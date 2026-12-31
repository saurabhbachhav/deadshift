import { mulberry32 } from "../core/noise";
import { type Road, type RoadNet, SPACING, STRUCT_NONE } from "../roads/network";
import type { TileName } from "./kit/atlas";
import type { Site, SiteKind } from "./settlements";

export type Point = readonly [x: number, z: number];

/** A stretch of a real road (metres either side of its sample nearest `near`) or one of the village's lanes (metres from its start). */
export type Along = ({ road: string; near: Point } | { lane: number }) & { from?: number; to?: number };

/** Plots side by side along a road or lane, each fronting it. */
export interface Row {
  along: Along;
  /** +1 left of travel, -1 right; both when absent. */
  side?: 1 | -1;
  /** Placed in this order before anything from `mix`. */
  first?: SiteKind[];
  mix?: SiteKind[];
  max?: number;
  gap?: number;
  /** Metres from the edge of the way to the front wall. */
  setback?: number;
  jitter?: number;
  /** Share of plots left empty. */
  vacancy?: number;
}

/** One building or prop at a point, turned to face another; moves up to `nudge` metres to find room. */
export interface Spot {
  at: Point;
  kind: SiteKind;
  face: Point;
  nudge?: number;
}

/** A line of electric poles along a way, wired to each other. */
export interface PoleLine {
  poles: Along;
  side: 1 | -1;
  every: number;
}

/** Village name board for traffic arriving `at` metres from the road's sample nearest `near`. */
export interface NameBoard {
  board: TileName;
  road: string;
  near: Point;
  at: number;
}

export type Part = Row | Spot | PoleLine | NameBoard;

/** A village's plan: pure data, so the ground colours, the physics and the buildings all agree. */
export interface VillageSpec {
  id: string;
  layout: "bazaar" | "crossroads" | "rings" | "farmsteads" | "terraces" | "ribbon";
  x: number;
  z: number;
  /** Bare trodden earth: centre and radius of each patch. Nothing is farmed here. */
  earth: readonly (readonly [x: number, z: number, r: number])[];
  /** Footpaths, painted on the ground only; they're not part of the road network. */
  lanes: readonly (readonly Point[])[];
  /** Earlier parts get their plots first. */
  parts: readonly Part[];
}

export interface PlotRequest {
  kind: SiteKind;
  x: number;
  z: number;
  rot: number;
  /** Floor height; the plot's own ground when absent. */
  y?: number;
  road: number;
  i: number;
  /** Clear metres to the next building. */
  gap: number;
  label?: TileName;
}

interface Station {
  x: number;
  z: number;
  /** Direction of travel; left of it is (cos h, -sin h). */
  h: number;
  y?: number;
  road: number;
  i: number;
}

interface Way {
  start: number;
  end: number;
  /** Half width kept clear. */
  half: number;
  at(s: number, side: number): Station | null;
}

const LANE_HALF = 2.2;
/** Free width kept each side of a lane's middle. */
const LANE_CLEAR = 1.6;
const ROAD_SETBACK = 4.5;
const LANE_SETBACK = 1.6;
const POLE_REACH = 1.7;

const idHash = (id: string) => id.split("").reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 16777619), 2166136261);

/** The road called `name` that passes closest to a point, and its closest sample. */
function findRoad(net: RoadNet, name: string, [x, z]: Point): { road: Road; i: number } | null {
  let best: { road: Road; i: number } | null = null;
  let bestDistance = Infinity;
  for (const road of net.roads) {
    if (road.name !== name) continue;
    for (let i = 0; i < road.n; i++) {
      const d = Math.hypot(road.x[i] - x, road.z[i] - z);
      if (d < bestDistance) [bestDistance, best] = [d, { road, i }];
    }
  }
  return best;
}

function roadWay(net: RoadNet, name: string, near: Point, from: number, to: number): Way | null {
  const found = findRoad(net, name, near);
  if (!found) return null;
  const { road, i: centre } = found;
  return {
    start: from,
    end: to,
    half: road.flat,
    at(s, side) {
      const i = centre + Math.round(s / SPACING);
      if (i < 3 || i > road.n - 4) return null;
      const parapet = side > 0 ? road.parL : road.parR;
      for (let k = i - 2; k <= i + 2; k++) if (road.struct[k] !== STRUCT_NONE || parapet[k]) return null;
      return { x: road.x[i], z: road.z[i], h: road.h[i], y: road.y[i] + 0.15, road: road.id, i };
    },
  };
}

function laneWay(points: readonly Point[], from: number, to: number): Way {
  const lengths = points.slice(1).map(([x, z], k) => Math.hypot(x - points[k][0], z - points[k][1]));
  const total = lengths.reduce((a, b) => a + b, 0);
  return {
    start: from,
    end: Math.min(to, total),
    half: LANE_HALF,
    at(s) {
      if (s < 0 || s > total) return null;
      let k = 0;
      while (k < lengths.length - 1 && s > lengths[k]) s -= lengths[k++];
      const [ax, az] = points[k];
      const [dx, dz] = [(points[k + 1][0] - ax) / lengths[k], (points[k + 1][1] - az) / lengths[k]];
      return { x: ax + dx * s, z: az + dz * s, h: Math.atan2(dx, dz), road: -1, i: 0 };
    },
  };
}

/** Points every metre or so along a lane. */
function walkLane(points: readonly Point[]): Point[] {
  return points.slice(1).flatMap(([x, z], k) => {
    const [ax, az] = points[k];
    const steps = Math.ceil(Math.hypot(x - ax, z - az));
    return Array.from({ length: steps + 1 }, (_, j): Point => [ax + ((x - ax) * j) / steps, az + ((z - az) * j) / steps]);
  });
}

/** Lays a village out plot by plot. `place` refuses plots that touch a road, junction, nala, steep ground or a neighbour. */
export function layVillage(
  spec: VillageSpec,
  net: RoadNet,
  footprints: Record<SiteKind, { halfW: number; halfD: number }>,
  tryPlot: (plot: PlotRequest) => Site | null,
): void {
  const rng = mulberry32(idHash(spec.id));
  const lanePoints = spec.lanes.flatMap(walkLane);
  /** Nothing is built across a footpath. */
  const place = (plot: PlotRequest): Site | null => {
    const { halfW, halfD } = footprints[plot.kind];
    const [c, s] = [Math.cos(plot.rot), Math.sin(plot.rot)];
    const blocksLane = lanePoints.some(([x, z]) => {
      const [dx, dz] = [x - plot.x, z - plot.z];
      return Math.abs(c * dx - s * dz) < halfW + LANE_CLEAR && Math.abs(s * dx + c * dz) < halfD + LANE_CLEAR;
    });
    return blocksLane ? null : tryPlot(plot);
  };
  const wayOf = (along: Along): Way | null => {
    const { from = 0, to = Infinity } = along;
    return "lane" in along ? laneWay(spec.lanes[along.lane], from, to) : roadWay(net, along.road, along.near, from, to);
  };

  /** Plot beside a way: `lateral` metres from its centre, front turned to it. */
  const beside = (station: Station, side: number, lateral: number) => ({
    x: station.x + Math.cos(station.h) * lateral * side,
    z: station.z - Math.sin(station.h) * lateral * side,
    rot: Math.atan2(-Math.cos(station.h) * side, Math.sin(station.h) * side),
    road: station.road,
    i: station.i,
  });

  const layRow = (row: Row) => {
    const way = wayOf(row.along);
    if (!way) return;
    const { mix = [], gap = 3, jitter = 1.5, vacancy = 0, max = Infinity } = row;
    const setback = row.setback ?? ("lane" in row.along ? LANE_SETBACK : ROAD_SETBACK);
    const isRoadFront = !("lane" in row.along) && setback <= ROAD_SETBACK;
    const queue = [...(row.first ?? [])];
    let placed = 0;
    for (const side of row.side ? [row.side] : [1, -1]) {
      let previous: SiteKind | null = null;
      let s = way.start;
      while (s < way.end && placed < max) {
        if (!queue.length && !mix.length) return;
        let kind = queue[0] ?? mix[Math.floor(rng() * mix.length)];
        if (!queue.length && kind === previous) kind = mix[Math.floor(rng() * mix.length)];
        const { halfW, halfD } = footprints[kind];
        if (!queue.length && rng() < vacancy) {
          s += 2 * halfW + gap;
          continue;
        }
        const station = way.at(s + halfW, side);
        const lateral = way.half + setback + halfD + rng() * jitter;
        const site = station && place({ kind, ...beside(station, side, lateral), y: isRoadFront ? station.y : undefined, gap });
        if (!site) {
          s += 3;
          continue;
        }
        if (queue.length) queue.shift();
        previous = kind;
        placed++;
        s += 2 * halfW + gap * (1 + 0.6 * rng());
      }
    }
  };

  const layPoles = ({ poles, side, every }: PoleLine) => {
    const way = wayOf(poles);
    if (!way) return;
    let previous: Site | null = null;
    for (let s = way.start; s <= way.end; ) {
      let pole: Site | null = null;
      for (let shift = 0; shift <= 12 && !pole; shift += 4) {
        const station = way.at(s + shift, side);
        if (station) pole = place({ kind: "vijKhamb", ...beside(station, side, way.half + 2.3), gap: 0.4 });
      }
      if (pole && previous) {
        const wire = [previous.x - pole.x, previous.y - pole.y, previous.z - pole.z] as const;
        if (Math.hypot(wire[0], wire[2]) < every * POLE_REACH) pole.wire = wire;
      }
      previous = pole ?? previous;
      s += every;
    }
  };

  const laySpot = ({ at: [x, z], kind, face, nudge = 9 }: Spot) => {
    for (let d = 0; d <= nudge; d += 3)
      for (let k = 0; k < (d ? 8 : 1); k++) {
        const px = x + d * Math.cos((k * Math.PI) / 4);
        const pz = z + d * Math.sin((k * Math.PI) / 4);
        if (place({ kind, x: px, z: pz, rot: Math.atan2(face[0] - px, face[1] - pz), road: -1, i: 0, gap: 1.5 })) return;
      }
  };

  const layBoard = ({ board, road, near, at }: NameBoard) => {
    const found = findRoad(net, road, near);
    if (!found) return;
    // Traffic keeps left, so each board stands on the arriving driver's left and faces back at them.
    const side = at < 0 ? 1 : -1;
    for (let shift = 0; shift <= 40; shift += 4) {
      const i = found.i + Math.round((at + side * shift) / SPACING);
      if (i < 3 || i > found.road.n - 4) continue;
      const p = found.road.point(i, side * (found.road.flat + 5.2));
      if (place({ kind: "gavFalak", x: p.x, z: p.z, rot: found.road.h[i] + (side > 0 ? Math.PI : 0), road: -1, i: 0, gap: 1, label: board })) return;
    }
  };

  for (const part of spec.parts) {
    if ("poles" in part) layPoles(part);
    else if ("board" in part) layBoard(part);
    else if ("kind" in part) laySpot(part);
    else layRow(part);
  }
}
