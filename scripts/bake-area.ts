// Downloads the area in shared/area.ts from OpenStreetMap. Run with `npm run map`.
import { writeFileSync } from "node:fs";
import { AREA, AreaData, Point } from "../shared/area";

const MAX_BUILDINGS = 400;
const MIN_BUILDING_M2 = 20;
const MARGIN = 70; // buildings just past the edge, so the streets don't end in nothing
const ROAD_WIDTH: Record<string, number> = {
  trunk: 14, primary: 13, secondary: 11, tertiary: 9, unclassified: 7, residential: 7, living_street: 6, service: 4,
};
const PATHS = ["footway", "pedestrian", "path"];

interface Geo { lat: number; lon: number }
interface Element {
  type: "way" | "relation";
  tags?: Record<string, string>;
  geometry?: Geo[];
  members?: { type: string; role: string; geometry?: Geo[] }[];
}

const round = (n: number) => Math.round(n * 10) / 10;
const toLocal = (g: Geo): Point => [
  round((g.lon - AREA.lon) * 111320 * Math.cos((AREA.lat * Math.PI) / 180)),
  round((AREA.lat - g.lat) * 110540),
];
const same = (a: Point, b: Point) => a[0] === b[0] && a[1] === b[1];

function area(ring: Point[]) {
  let sum = 0;
  ring.forEach(([x, z], i) => {
    const [nx, nz] = ring[(i + 1) % ring.length];
    sum += x * nz - nx * z;
  });
  return sum / 2;
}

/** Douglas-Peucker: drops points that barely change the shape. */
function simplify(line: Point[], tolerance: number): Point[] {
  if (line.length < 3) return line;
  const [a, b] = [line[0], line[line.length - 1]];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  let far = 0;
  let index = 0;
  for (let i = 1; i < line.length - 1; i++) {
    const [x, z] = line[i];
    const d = len
      ? Math.abs((b[0] - a[0]) * (a[1] - z) - (a[0] - x) * (b[1] - a[1])) / len
      : Math.hypot(x - a[0], z - a[1]);
    if (d > far) [far, index] = [d, i];
  }
  if (far <= tolerance) return [a, b];
  return [...simplify(line.slice(0, index + 1), tolerance).slice(0, -1), ...simplify(line.slice(index), tolerance)];
}

/** Returns an open ring, or null if it isn't a usable shape. */
function cleanRing(points: Point[]): Point[] | null {
  if (points.length < 4 || !same(points[0], points[points.length - 1])) return null;
  const ring = simplify(points, 0.4).slice(0, -1);
  return ring.length >= 3 ? ring : null;
}

/** Relations store outlines as loose pieces; this joins them end to end. */
function stitch(pieces: Point[][]): Point[][] {
  const left = pieces.map((p) => [...p]);
  const rings: Point[][] = [];
  while (left.length) {
    const ring = left.shift()!;
    while (!same(ring[0], ring[ring.length - 1])) {
      const end = ring[ring.length - 1];
      const i = left.findIndex((p) => same(p[0], end) || same(p[p.length - 1], end));
      if (i < 0) break;
      const next = left.splice(i, 1)[0];
      if (!same(next[0], end)) next.reverse();
      ring.push(...next.slice(1));
    }
    rings.push(ring);
  }
  return rings;
}

const buried = (t: Record<string, string>) =>
  Number(t.layer ?? 0) < 0 || t.location === "underground" || (t.tunnel !== undefined && t.tunnel !== "no");

function levelsOf(t: Record<string, string>): number | null {
  const levels = parseFloat(t["building:levels"] ?? "");
  if (levels > 0) return levels;
  const height = parseFloat(t.height ?? "");
  return height > 0 ? Math.max(1, Math.round(height / 3.5)) : null;
}

async function main() {
  const near = `(around:${AREA.radius + MARGIN},${AREA.lat},${AREA.lon})`;
  const query = `[out:json][timeout:60];(way["building"]${near};relation["building"]${near};way["highway"]${near};way["leisure"~"^(park|garden)$"]${near};way["landuse"="grass"]${near};);out geom;`;
  const res = await fetch("https://overpass-api.de/api/interpreter", {
    method: "POST",
    headers: { "User-Agent": "deadshift-game/1.0", "Content-Type": "application/x-www-form-urlencoded" },
    body: `data=${encodeURIComponent(query)}`,
  });
  if (!res.ok) throw new Error(`OpenStreetMap download failed with status ${res.status}. Try again in a minute.`);
  const body = (await res.json()) as { elements: Element[]; remark?: string };
  if (body.remark) throw new Error(`OpenStreetMap returned a partial result: ${body.remark}`);

  const data: AreaData = { lat: AREA.lat, lon: AREA.lon, radius: AREA.radius, buildings: [], roads: [], parks: [] };
  for (const e of body.elements) {
    const t = e.tags ?? {};
    if (buried(t)) continue;
    if (t.building) {
      if (t.building === "roof" || t["building:levels"] === "0") continue;
      const pieces = (role: string) =>
        (e.members ?? []).filter((m) => m.geometry && m.role === role).map((m) => m.geometry!.map(toLocal));
      const outers = e.type === "way" ? [e.geometry!.map(toLocal)] : stitch(pieces("outer"));
      const holes = e.type === "way" ? [] : stitch(pieces("inner")).map(cleanRing).filter((r) => r !== null);
      const usable = outers.map(cleanRing).filter((r) => r !== null);
      usable.forEach((outer) => {
        if (Math.abs(area(outer)) < MIN_BUILDING_M2) return;
        // Outlines run one way and courtyards the other, so walls always know which side faces out.
        if (area(outer) < 0) outer.reverse();
        const inner = usable.length === 1 ? holes : [];
        for (const h of inner) if (area(h) > 0) h.reverse();
        data.buildings.push({ rings: [outer, ...inner], levels: levelsOf(t) });
      });
    } else if (t.highway) {
      const isPath = PATHS.includes(t.highway);
      const base = isPath ? 2.4 : ROAD_WIDTH[t.highway];
      if (!base) continue;
      const lanes = parseFloat(t.lanes ?? "");
      const width = !isPath && lanes > 0 ? Math.max(base, lanes * 3.2) : base;
      let run: Point[] = [];
      const flush = () => {
        if (run.length > 1) data.roads.push({ kind: isPath ? "path" : "road", width, line: simplify(run, 0.3) });
        run = [];
      };
      for (const p of e.geometry!.map(toLocal)) {
        if (Math.hypot(...p) < AREA.radius + MARGIN + 30) run.push(p);
        else flush();
      }
      flush();
    } else {
      const ring = cleanRing(e.geometry!.map(toLocal));
      if (ring) data.parks.push(ring);
    }
  }
  data.buildings.sort((a, b) => Math.abs(area(b.rings[0])) - Math.abs(area(a.rings[0])));
  data.buildings = data.buildings.slice(0, MAX_BUILDINGS);
  if (!data.buildings.length || !data.roads.some((r) => r.kind === "road")) {
    throw new Error("OpenStreetMap has no buildings or roads here. Pick a busier spot.");
  }
  writeFileSync(new URL("../shared/area-data.json", import.meta.url), JSON.stringify(data));
  console.log(`${AREA.name}: ${data.buildings.length} buildings, ${data.roads.length} roads and paths, ${data.parks.length} parks`);
}

void main();
