// The seven-floor building. Its outline is a real one from OpenStreetMap; the interiors are
// invented, because OpenStreetMap has no data about them. Built identically on the server and
// in every browser, so nothing here may be random.

import { AREA, AreaData, Point } from "./area";
import raw from "./area-data.json";

const DATA = raw as unknown as AreaData;
if (DATA.lat !== AREA.lat || DATA.lon !== AREA.lon || DATA.radius !== AREA.radius) {
  throw new Error("shared/area.ts has changed since the map was downloaded. Run `npm run map`.");
}

export const FLOORS = 7;
export const TOP = FLOORS - 1;
export const FLOOR_HEIGHT = 3.6;

/** Index 0 is the ground floor, shown to players as floor 1. */
export const COMPANIES = [
  { name: "Kulhad Corner Cafe", line: "Chai, snacks, reception", accent: "#e08a3c" },
  { name: "Black Lotus Bank", line: "Your money sleeps with us", accent: "#d4af4a" },
  { name: "Namaste Hold Line", line: "Your call is important", accent: "#4aa3e0" },
  { name: "Pixel Pataka Games", line: "We never ship on time", accent: "#c65be0" },
  { name: "Vakil & Daughters", line: "Advocates since forever", accent: "#8fae6a" },
  { name: "Tadka & Tonic Ads", line: "Everything needs more spice", accent: "#ef4f77" },
  { name: "Nagin BioLabs", line: "Side effects are features", accent: "#46d6a0" },
] as const;

// ---- Outline ----

const MARGIN = 1;
interface Shell { outline: Point[]; w: number; h: number; toGrid: (p: Point) => Point; source: number | null }

/** Finds the mapped building closest to a full 44 by 28 metre office floor and squares it up to the grid. */
function pickShell(): Shell {
  let best: (Shell & { area: number }) | null = null;
  DATA.buildings.forEach(({ rings }, source) => {
    if (rings.length > 1) return;
    const ring = rings[0];
    const area = Math.abs(ring.reduce((s, [x, z], i) => {
      const [nx, nz] = ring[(i + 1) % ring.length];
      return s + x * nz - nx * z;
    }, 0)) / 2;
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length];
      const turn = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const [c, s] = [Math.cos(turn), Math.sin(turn)];
      const spin = ([x, z]: Point): Point => [x * c + z * s, z * c - x * s];
      const pts = ring.map(spin);
      const x0 = Math.min(...pts.map((p) => p[0]));
      const z0 = Math.min(...pts.map((p) => p[1]));
      const w = Math.max(...pts.map((p) => p[0])) - x0;
      const h = Math.max(...pts.map((p) => p[1])) - z0;
      if (w < 43 || w > 50 || h < 27 || h > 32 || area / (w * h) < 0.84) return;
      if (best && area / (w * h) <= best.area / (best.w * best.h)) return;
      const toGrid = (p: Point): Point => {
        const [x, z] = spin(p);
        return [x - x0 + MARGIN, z - z0 + MARGIN];
      };
      best = { outline: ring.map(toGrid), w, h, area, toGrid, source };
    });
  });
  if (best) return best;
  // No suitable building in this area: a plain block instead.
  const [w, h] = [44, 28];
  const toGrid = ([x, z]: Point): Point => [x + w / 2 + MARGIN, z + h / 2 + MARGIN];
  return { outline: [[1, 1], [45, 1], [45, 29], [1, 29]], w, h, toGrid, source: null };
}

const shell = pickShell();
export const REAL_OUTLINE = shell.source !== null;
export const MAP_W = Math.ceil(shell.w) + MARGIN * 2;
export const MAP_H = Math.ceil(shell.h) + MARGIN * 2;

/** The real streets and buildings around ours, in the same coordinates. Scenery only. */
export const NEIGHBOURS = DATA.buildings
  .filter((_, i) => i !== shell.source)
  .map((b) => ({ levels: b.levels, rings: b.rings.map((r) => r.map(shell.toGrid)) }))
  .filter((b) => !b.rings[0].some(([x, z]) => inside(x, z)));
export const STREETS = DATA.roads.map((r) => ({ ...r, line: r.line.map(shell.toGrid) }));
export const PARKS = DATA.parks.map((p) => p.map(shell.toGrid));

function inside(x: number, z: number) {
  const ring = shell.outline;
  let is = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[j];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) is = !is;
  }
  return is;
}

// ---- Floor plans. One letter per square metre: ----
// space: outside   .: floor   #: wall   W: window   G: glass wall
// tall:  S shelves or racks   V vault lockers   A arcade cabinet   M vending machine   K specimen tank   Z backdrop
// low:   D desk   T table   C counter   B lab bench   F sofa   P plant   R file boxes   Q mannequin
const TALL = "#WGSVAMKZ";

export const CORE = { x0: 19, z0: 12, x1: 26, z1: 16 };
export const STREET_F = -1;
export type Station =
  | "up" | "down" | "lift" | "exit" | "fuse"
  | "street" | "streetWest" | "streetEast"
  | "enter" | "enterWest" | "enterEast";
export type Cell = [number, number];

/** The open cell nearest the wall when walking straight north or south from the middle. */
function edgeCell(x: number, step: 1 | -1): Cell {
  let z = Math.floor(MAP_H / 2);
  while (inside(x + 0.5, z + step + 0.5)) z += step;
  return [x, z];
}

/** First cell just outside the shell along a horizontal face. */
function outerCell(x: number, z: number, dx: -1 | 1): Cell {
  let cx = x;
  while (inside(cx + 0.5, z + 0.5)) cx += dx;
  return [cx, z];
}

/** Lobby cell one metre inside from an outer courtyard door. */
function lobbyFromCourtyard([cx, cz]: Cell, dx: -1 | 1): Cell {
  return [cx - dx, cz];
}

/** The open cell nearest the wall when walking straight north or south from the middle. */
const EXIT_CELL = edgeCell(23, 1);

const EXTRA_STREET: Partial<Record<Station, { cell: Cell; yaw: number }>> = (() => {
  const out: Partial<Record<Station, { cell: Cell; yaw: number }>> = {};
  const zMid = 14;
  const westOut = outerCell(CORE.x0, zMid, -1);
  if (westOut) {
    out.streetWest = { cell: lobbyFromCourtyard(westOut, -1), yaw: -Math.PI / 2 };
    out.enterWest = { cell: westOut, yaw: Math.PI / 2 };
  }
  const eastOut = outerCell(CORE.x1 + 1, zMid, 1);
  if (eastOut) {
    out.streetEast = { cell: lobbyFromCourtyard(eastOut, 1), yaw: Math.PI / 2 };
    out.enterEast = { cell: eastOut, yaw: -Math.PI / 2 };
  }
  return out;
})();

/** Extra street exits (west/east lobby doors) when the footprint allows. */
export const EXTRA_STREET_STATIONS = Object.keys(EXTRA_STREET) as Station[];

/** Where you stand to use each thing, and which way you face when you arrive there. */
export const STATIONS: Record<Station, { cell: Cell; yaw: number }> = {
  up: { cell: [CORE.x0 - 1, 14], yaw: Math.PI / 2 },
  down: { cell: [CORE.x1 + 1, 14], yaw: -Math.PI / 2 },
  lift: { cell: [22, CORE.z1 + 1], yaw: Math.PI },
  exit: { cell: EXIT_CELL, yaw: 0 },
  fuse: { cell: edgeCell(23, -1), yaw: Math.PI },
  /** Lobby — step into the courtyard (Connaught-style streets). */
  street: { cell: [EXIT_CELL[0], EXIT_CELL[1] - 1], yaw: 0 },
  streetWest: EXTRA_STREET.streetWest ?? { cell: [0, 0], yaw: 0 },
  streetEast: EXTRA_STREET.streetEast ?? { cell: [0, 0], yaw: 0 },
  /** Courtyard — re-enter the building lobby. */
  enter: { cell: [EXIT_CELL[0], EXIT_CELL[1] + 1], yaw: Math.PI },
  enterWest: EXTRA_STREET.enterWest ?? { cell: [0, 0], yaw: 0 },
  enterEast: EXTRA_STREET.enterEast ?? { cell: [0, 0], yaw: 0 },
};

export const STREET_TO_ENTER: Partial<Record<Station, Station>> = {
  street: "enter",
  streetWest: "enterWest",
  streetEast: "enterEast",
  enter: "street",
  enterWest: "streetWest",
  enterEast: "streetEast",
};

export const LOBBY_STREET_EXITS: Station[] = ["street", "streetWest", "streetEast"].filter(
  (s) => hasStation(0, s as Station),
) as Station[];

export function hasStation(f: number, s: Station) {
  if (s === "streetWest" || s === "streetEast") return f === 0 && !!EXTRA_STREET[s];
  if (s === "enterWest" || s === "enterEast") return f === STREET_F && !!EXTRA_STREET[s];
  if (s === "street" || s === "enter") return f === (s === "street" ? 0 : STREET_F);
  if (s === "up") return f >= 0 && f < TOP;
  if (s === "down") return f > 0;
  if (s === "lift") return f >= 0;
  return s === "exit" ? f === 0 : f === TOP;
}

function distToSeg(px: number, pz: number, a: Point, b: Point) {
  const [ax, az] = a;
  const [bx, bz] = b;
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  if (len2 < 1e-6) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2));
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

function inPark(px: number, pz: number) {
  for (const park of PARKS) {
    let insidePark = false;
    for (let i = 0, j = park.length - 1; i < park.length; j = i++) {
      const [xi, zi] = park[i];
      const [xj, zj] = park[j];
      if (zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi) + xi) insidePark = !insidePark;
    }
    if (insidePark) return true;
  }
  return false;
}

/** Walkable courtyard + real OSM roads around the building footprint. */
export function streetWalkable(cx: number, cz: number): boolean {
  if (cx < 0 || cz < 0 || cx >= MAP_W || cz >= MAP_H) return false;
  if (inside(cx + 0.5, cz + 0.5)) return false;
  const px = cx + 0.5;
  const pz = cz + 0.5;
  for (const r of STREETS) {
    for (let i = 1; i < r.line.length; i++) {
      if (distToSeg(px, pz, r.line[i - 1], r.line[i]) < r.width / 2 + STREET_ROAD_PAD) return true;
    }
  }
  if (inPark(px, pz)) return true;
  for (const door of ["enter", "enterWest", "enterEast"] as Station[]) {
    if (!EXTRA_STREET[door] && door !== "enter") continue;
    const [ex, ez] = STATIONS[door].cell;
    if (Math.hypot(px - toWorld(ex), pz - toWorld(ez)) < STREET_DOOR_PAD) return true;
  }
  return false;
}

/** Half-width padding added to OSM roads for walkable pavement (metres). */
export const STREET_ROAD_PAD = 2.15;
/** Soft walkable disk around each courtyard door (metres). */
export const STREET_DOOR_PAD = 30;

class Plan {
  cells: string[][];
  constructor() {
    this.cells = Array.from({ length: MAP_H }, (_, z) =>
      Array.from({ length: MAP_W }, (_, x) => {
        const near = (dx: number, dz: number) => inside(x + dx + 0.5, z + dz + 0.5);
        if (near(0, 0)) return ".";
        const straight = near(1, 0) || near(-1, 0) || near(0, 1) || near(0, -1);
        const door = x >= 22 && x <= 24; // solid wall behind the exit and the fuse box
        if (straight) return (x + z) % 5 < 3 && !door ? "W" : "#";
        return near(1, 1) || near(-1, 1) || near(1, -1) || near(-1, -1) ? "#" : " ";
      }));
    this.wall(CORE.x0, CORE.z0, CORE.x1, CORE.z1);
  }
  private open = (x: number, z: number) => this.cells[z]?.[x] === ".";
  wall(x0: number, z0: number, x1: number, z1: number, kind = "#") {
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) if (this.open(x, z)) this.cells[z][x] = kind;
  }
  /** Four walls with two-metre doorways. A doorway is given by its first cell. */
  room(x0: number, z0: number, x1: number, z1: number, doors: Cell[], kind = "#") {
    this.wall(x0, z0, x1, z0, kind);
    this.wall(x0, z1, x1, z1, kind);
    this.wall(x0, z0, x0, z1, kind);
    this.wall(x1, z0, x1, z1, kind);
    for (const [x, z] of doors) {
      const across = z === z0 || z === z1;
      for (const [cx, cz] of [[x, z], across ? [x + 1, z] : [x, z + 1]]) if (this.cells[cz][cx] === kind) this.cells[cz][cx] = ".";
    }
  }
  /** Repeats a w by h prop at every combination of the given positions. */
  put(kind: string, xs: number[], zs: number[], w = 1, h = 1) {
    for (const z of zs) for (const x of xs) this.wall(x, z, x + w - 1, z + h - 1, kind);
  }
}

const range = (from: number, to: number, step: number) =>
  Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

const LAYOUTS: ((p: Plan) => void)[] = [
  (p) => { // Cafe and reception
    p.room(31, 2, 41, 10, [[31, 6], [35, 10]]);
    p.put("B", [33], [4], 6);
    p.put("V", [33, 38], [7]);
    p.put("C", [11], [8], 5);
    p.put("C", [19], [8], 8);
    p.put("S", [11, 16, 22], [4], 3);
    p.put("T", range(5, 14, 3), range(11, 23, 3));
    p.put("F", [32, 37], [13, 17, 21], 2);
    p.put("C", [28], [24], 5);
    p.put("M", [4, 5], [8]);
    p.put("P", [17, 29, 41], [20, 26]);
  },
  (p) => { // Bank
    p.wall(2, 20, 43, 20, "G");
    for (const x of [8, 9, 22, 23, 36, 37]) p.cells[20][x] = ".";
    p.put("C", [4, 12, 27, 32], [19], 4);
    p.room(3, 7, 13, 15, [[13, 11]]);
    p.put("V", range(5, 11, 1), [9, 13]);
    p.room(31, 7, 41, 15, [[31, 11]]);
    p.put("D", [35], [10, 13], 3);
    p.put("D", range(12, 32, 5), [4], 2);
    p.put("R", [15, 16, 29], [8, 10]);
    p.put("F", range(5, 40, 7), [24], 2);
    p.put("P", [4, 15, 30, 41], [26]);
  },
  (p) => { // Call centre
    p.room(16, 2, 29, 8, [[22, 8]], "G");
    p.put("T", [20], [5], 5);
    p.put("D", [4, 9, 31, 36], [10, 13, 16, 19, 22, 25], 3);
    p.put("D", [15, 20, 25], [22, 25], 3);
    p.put("M", [11, 12], [4]);
    p.put("F", [32], [4], 3);
    p.put("P", [14, 29], [10, 19]);
  },
  (p) => { // Game studio
    p.put("A", range(4, 14, 2), [9, 13]);
    p.put("F", [5, 10], [17], 3);
    p.put("T", [5, 11], [21], 3, 2);
    p.room(16, 20, 30, 27, [[22, 20]]);
    p.put("Q", [18, 28], [23, 25]);
    p.put("A", [21, 23, 25], [25]);
    p.put("D", [31, 35, 39], [9, 12, 15, 18, 22], 2);
    p.put("T", [18], [4], 4, 2);
    p.put("S", [28, 32], [3], 2);
    p.put("M", [13, 14], [4]);
  },
  (p) => { // Law firm
    for (const x of [9, 16, 23, 30]) {
      p.room(x, 2, x + 7, 8, [[x + 3, 8]]);
      p.put("D", [x + 3], [4], 2);
      p.put("S", [x + 1], [6]);
    }
    p.put("S", [4, 7, 10, 13], [11], 1, 6);
    p.put("S", [4, 7, 10, 13], [19], 1, 6);
    p.room(31, 11, 41, 22, [[31, 16]]);
    p.put("T", [34], [15], 5, 3);
    p.put("P", [33, 40], [13, 20]);
    p.put("R", [17, 20, 25, 28], [21, 24], 2);
    p.put("R", [33, 37], [25], 2);
  },
  (p) => { // Ad agency
    p.put("Q", range(4, 14, 3), [9, 13, 17]);
    p.put("F", [5, 10], [21, 25], 3);
    p.room(30, 8, 41, 20, [[30, 13]]);
    p.put("Z", [39], [11], 1, 7);
    p.put("Q", [33, 36], [11, 17]);
    p.put("T", [12, 18, 24, 30], [4], 4);
    p.put("D", [17, 22, 27, 32, 37], [23], 3);
    p.put("P", [16, 29], [9, 20]);
  },
  (p) => { // Biotech lab
    p.room(3, 9, 14, 18, [[14, 13]], "G");
    p.put("B", [5], [11, 14, 16], 7);
    p.room(31, 9, 41, 18, [[31, 13]], "G");
    p.put("B", [34], [11, 14, 16], 5);
    p.put("K", range(5, 40, 5), [22]);
    p.put("B", [12, 25], [25], 6);
    p.put("S", [11, 14, 17, 28, 31, 34], [4], 1, 3);
    p.put("V", [17, 28], [9]);
  },
];

/** PLANS[floor][z][x] */
export const PLANS: string[][][] = LAYOUTS.map((draw, f) => {
  const plan = new Plan();
  draw(plan);
  // Keep furniture away from doors and lifts.
  for (const [name, { cell: [cx, cz] }] of Object.entries(STATIONS)) {
    if (!hasStation(f, name as Station)) continue;
    for (let z = cz - 2; z <= cz + 2; z++) {
      for (let x = cx - 2; x <= cx + 2; x++) if (/[A-Z]/.test(plan.cells[z]?.[x] ?? "") && plan.cells[z][x] !== "W") plan.cells[z][x] = ".";
    }
  }
  return plan.cells;
});

export const toCell = Math.floor;
export const toWorld = (c: number) => c + 0.5;
const at = (f: number, cx: number, cz: number) => (f < 0 ? " " : PLANS[f]?.[cz]?.[cx] ?? " ");
export const solid = (f: number, cx: number, cz: number) => {
  if (f === STREET_F) return !streetWalkable(cx, cz);
  return at(f, cx, cz) !== ".";
};
/** Walls and tall things stop bullets and sight; you can shoot over desks. */
export const opaque = (f: number, cx: number, cz: number) => {
  if (f === STREET_F) return !streetWalkable(cx, cz);
  const c = at(f, cx, cz);
  return c === " " || TALL.includes(c);
};

export function blocked(f: number, x: number, z: number, r: number): boolean {
  return (
    solid(f, toCell(x - r), toCell(z - r)) || solid(f, toCell(x + r), toCell(z - r)) ||
    solid(f, toCell(x - r), toCell(z + r)) || solid(f, toCell(x + r), toCell(z + r))
  );
}

/** Moves on each axis separately so characters slide along walls. */
export function slide(f: number, x: number, z: number, dx: number, dz: number, r: number) {
  if (!blocked(f, x + dx, z, r)) x += dx;
  if (!blocked(f, x, z + dz, r)) z += dz;
  return { x, z };
}

function walkLine(ax: number, az: number, bx: number, bz: number, step: number, hit: (x: number, z: number) => boolean) {
  const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / step);
  for (let i = 1; i < steps; i++) if (hit(ax + ((bx - ax) * i) / steps, az + ((bz - az) * i) / steps)) return false;
  return true;
}
export const lineOfSight = (f: number, ax: number, az: number, bx: number, bz: number) =>
  walkLine(ax, az, bx, bz, 0.2, (x, z) => opaque(f, toCell(x), toCell(z)));
/** True when a character can walk straight there without bumping into anything. */
export const clearPath = (f: number, ax: number, az: number, bx: number, bz: number) =>
  walkLine(ax, az, bx, bz, 0.3, (x, z) => blocked(f, x, z, 0.32));

/** Walking distance from the given cells to every cell of a floor; -1 where nobody can walk. */
export function distances(f: number, from: Cell[], out = new Int16Array(MAP_W * MAP_H)) {
  out.fill(-1);
  const open: number[] = [];
  const visit = (cx: number, cz: number, d: number) => {
    const i = cz * MAP_W + cx;
    if (solid(f, cx, cz) || out[i] !== -1) return;
    out[i] = d;
    open.push(i);
  };
  for (const [cx, cz] of from) visit(cx, cz, 0);
  for (let head = 0; head < open.length; head++) {
    const cx = open[head] % MAP_W;
    const cz = Math.floor(open[head] / MAP_W);
    const d = out[open[head]] + 1;
    visit(cx + 1, cz, d);
    visit(cx - 1, cz, d);
    visit(cx, cz + 1, d);
    visit(cx, cz - 1, d);
  }
  return out;
}

/** Checked places for items and zombies: reachable, beside furniture or a wall, clear of the stairs. */
export function spotsFor(f: number): Cell[] {
  return f === STREET_F ? STREET_SPOTS : SPOTS[f];
}

const STREET_SPOTS: Cell[] = (() => {
  const walk = distances(STREET_F, [STATIONS.enter.cell, STATIONS.street.cell]);
  const spots: Cell[] = [];
  for (let z = 0; z < MAP_H; z++) {
    for (let x = 0; x < MAP_W; x++) {
      if (walk[z * MAP_W + x] < 4) continue;
      if (!streetWalkable(x, z)) continue;
      spots.push([x, z]);
    }
  }
  if (spots.length < 12) throw new Error("Courtyard is too small for street play");
  return spots;
})();

export const SPOTS: Cell[][] = PLANS.map((_, f) => {
  const walk = distances(f, [STATIONS.lift.cell]);
  for (const [name, { cell }] of Object.entries(STATIONS)) {
    if (!hasStation(f, name as Station)) continue;
    if (walk[cell[1] * MAP_W + cell[0]] < 0) throw new Error(`Floor ${f + 1}: ${name} is cut off`);
  }
  const spots: Cell[] = [];
  for (let z = 0; z < MAP_H; z++) {
    for (let x = 0; x < MAP_W; x++) {
      if (walk[z * MAP_W + x] < 7) continue;
      if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => solid(f, x + dx, z + dz))) spots.push([x, z]);
    }
  }
  if (spots.length < 40) throw new Error(`Floor ${f + 1} is too cramped`);
  return spots;
});

/** Players start on the ground floor, just inside the sealed exit. */
export const STARTS: Cell[] = (() => {
  const walk = distances(0, [STATIONS.exit.cell]);
  const cells: Cell[] = [];
  for (let z = 0; z < MAP_H; z++) for (let x = 0; x < MAP_W; x += 2) if (walk[z * MAP_W + x] >= 3) cells.push([x, z]);
  return cells.sort((a, b) => walk[a[1] * MAP_W + a[0]] - walk[b[1] * MAP_W + b[0]]).slice(0, 6);
})();
