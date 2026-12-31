import { SHOP_SIGNS, WINDOW_TILES, type TileName } from "./atlas";
import { Builder, METAL, VCOL, shade, type Paint } from "./builder";
import { RURAL_BUILDERS } from "./rural";
import { RURAL_FOOTPRINTS } from "./ruralFootprints";
import { VILLAGE_BUILDERS } from "./villages";
import { VINCHURE_BUILDERS } from "./vinchure";

export type BuildingKind =
  | keyof typeof RURAL_FOOTPRINTS
  | "house"
  | "house2"
  | "shop"
  | "chaiTapri"
  | "temple"
  | "shrine"
  | "busStand"
  | "petrolPump"
  | "garage"
  | "viewpointParking"
  | "policeChowki"
  | "waterTank";

/** Footprint half extents in the local frame (x across, z depth) and overall height, for colliders and spacing. */
export const FOOTPRINTS: Record<BuildingKind, { halfW: number; halfD: number; height: number }> = {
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
};

const WALLS = [0xa9c8dc, 0xe8b4c0, 0xdcae5a, 0xefebe0, 0xa9d9bd, 0xe9d98a, 0xc9b6dc];
const SHOP_WALLS = [0xefebe0, 0xa9c8dc, 0xa9d9bd, 0xe9d98a, 0xdcae5a];
const TINS = [0xa3302a, 0x2f62a8, 0x8b4a2b, 0x8f969b];
const TRIMS = [0x3b2a1e, 0x1f3f63, 0x2e5b45, 0x5a2320];
const DOORS = [0x6b4a2e, 0x2f6b5a, 0x2b4a7a, 0x7a2e2a];
const TARPS = [0x2a6fd0, 0x2f8f4a, 0xe0782a, 0x3a5fa8];
const CRATES = [0xc0302a, 0x2a5fb0, 0xe8b820, 0x2f8f4a];
const MANGALORE = 0xb04a2a;
const LATERITE = 0x8e4b34;
const OXIDE = 0x9a3b2c;
const STONE = 0x6f6b66;
const BASALT = 0x2f2d2b;
const CONCRETE = 0xa8a49c;
const PAVING = 0x8f8a80;
const WOOD = 0x6b4a2e;
const WHITE = 0xf0eee8;
const CREAM = 0xefe6d2;
const SAFFRON = 0xf07c12;
const OCHRE = 0xd9a53a;
const MSRTC_RED = 0xc8102e;
const POLICE_BLUE = 0x1d3f91;
const YELLOW = 0xf2c200;
const DARK = 0x1e1c1b;
const STEEL = 0x9aa0a4;
const BRASS = 0xb8892e;
const LEAF = 0x3d7a1e;
const BAMBOO = 0x9b7d4a;
const TYRE = 0x1b1b1b;

interface Roof {
  isTin: boolean;
  hex: number;
}

const pickRoof = (b: Builder, tileChance: number): Roof =>
  b.chance(tileChance) ? { isTin: false, hex: MANGALORE } : { isTin: true, hex: b.pick(TINS) };

/** Roof plane: top edge centred at (x, y, z) along local x, descending toward +z after yaw ry. */
function slope(b: Builder, roof: Roof, width: number, run: number, drop: number, x: number, y: number, z: number, ry: number): void {
  const length = Math.hypot(run, drop);
  b.push(x, y, z, ry, Math.atan2(drop, run));
  if (roof.isTin) b.corrugated(METAL, b.color(roof.hex, 0.12), width, length);
  else {
    const rows = Math.max(2, Math.round(length / 0.34));
    const step = length / rows;
    for (let i = 0; i < rows; i++) b.box(VCOL, b.color(roof.hex, 0.22), width, 0.06, step * 1.15, 0, 0.03, (i + 0.5) * step, 0, -0.12);
  }
  b.pop();
}

function gable(b: Builder, roof: Roof, x0: number, x1: number, zB: number, zF: number, eave: number, rise: number, frontOverhang: number, backOverhang: number): void {
  const half = (zF - zB) / 2;
  const pitch = rise / half;
  const width = x1 - x0 + 0.7;
  const ridgeY = eave + rise + 0.05;
  const ridgeZ = (zB + zF) / 2;
  slope(b, roof, width, half + frontOverhang, (half + frontOverhang) * pitch, (x0 + x1) / 2, ridgeY, ridgeZ, 0);
  slope(b, roof, width, half + backOverhang, (half + backOverhang) * pitch, (x0 + x1) / 2, ridgeY, ridgeZ, Math.PI);
  b.box(roof.isTin ? METAL : VCOL, shade(roof.hex, 0.75), width, 0.12, 0.34, (x0 + x1) / 2, ridgeY + 0.05, ridgeZ);
}

function parapet(b: Builder, paint: Paint, x0: number, x1: number, z0: number, z1: number, y: number, height: number): void {
  b.block(VCOL, paint, x0, x1, y, y + height, z1 - 0.15, z1);
  b.block(VCOL, paint, x0, x1, y, y + height, z0, z0 + 0.15);
  b.block(VCOL, paint, x0, x0 + 0.15, y, y + height, z0, z1);
  b.block(VCOL, paint, x1 - 0.15, x1, y, y + height, z0, z1);
}

/** Wall-mounted window centred at (x, y) on the wall face at z, facing local +z after yaw ry. */
function windowAt(b: Builder, x: number, y: number, z: number, ry: number, w: number, h: number, frame: Paint, tile: TileName = b.pick(WINDOW_TILES)): void {
  b.push(x, y, z, ry);
  b.box(VCOL, frame, w + 0.16, h + 0.16, 0.1, 0, 0, 0);
  b.box(VCOL, frame, w + 0.3, 0.06, 0.2, 0, -h / 2 - 0.1, 0.05);
  b.quad(tile, w, h, 0, 0, 0.052);
  b.pop();
}

function doorAt(b: Builder, x: number, y0: number, z: number, ry: number, w: number, h: number, leaf: Paint, frame: Paint): void {
  b.push(x, y0, z, ry);
  b.box(VCOL, frame, w + 0.18, h + 0.09, 0.1, 0, (h + 0.09) / 2, 0);
  b.box(VCOL, leaf, w, h, 0.04, 0, h / 2, 0.06);
  b.pop();
}

/** Vertical corrugated wall facing (nx, 0, nz), centred on (x, z), rising from y0. */
function sheetWall(b: Builder, paint: Paint, x: number, y0: number, z: number, nx: number, nz: number, width: number, height: number): void {
  b.pushBasis(x, y0, z, [-nz, 0, nx], [nx, 0, nz], [0, 1, 0]);
  b.corrugated(METAL, paint, width, height);
  b.pop();
}

/** Rolling shutter (horizontal slats) on a +z facing wall, bottom-centre at (x, y0, z). */
function shutter(b: Builder, paint: Paint, x: number, y0: number, z: number, width: number, height: number): void {
  b.pushBasis(x - width / 2, y0 + height / 2, z, [0, 1, 0], [0, 0, 1], [1, 0, 0]);
  b.corrugated(METAL, paint, height, width);
  b.pop();
}

function tubeLight(b: Builder, x: number, y: number, z: number, length: number): void {
  b.block(VCOL, WHITE, x - length / 2 - 0.04, x + length / 2 + 0.04, y - 0.06, y + 0.06, z, z + 0.04);
  b.quad("tube", length, 0.07, x, y, z + 0.045);
}

function signBoard(b: Builder, tile: TileName, w: number, h: number, x: number, y: number, z: number, frame: Paint = DARK, ry = 0): void {
  b.push(x, y, z, ry);
  b.box(VCOL, frame, w + 0.12, h + 0.12, 0.08, 0, 0, 0.04);
  b.quad(tile, w, h, 0, 0, 0.085);
  b.pop();
}

function house(b: Builder): void {
  const wall = b.color(b.pick(WALLS), 0.08);
  const trim = b.pick(TRIMS);
  const roof = pickRoof(b, 0.45);
  const hw = b.range(2.6, 2.95);
  const zB = -2.6, zF = 1.2, pt = 0.45, eave = pt + 2.7, rise = 1.45, front = 2.95;
  b.block(VCOL, LATERITE, -hw - 0.15, hw + 0.15, -0.8, pt, zB - 0.15, front + 0.25, 0.8);
  b.block(VCOL, OXIDE, -hw, hw, pt, pt + 0.02, zF, front + 0.2);
  b.block(VCOL, STONE, -0.7, 0.7, -0.8, pt / 2, front + 0.25, front + 0.6);
  b.block(VCOL, wall, -hw, hw, pt, eave, zB, zF, 0.75);
  b.block(VCOL, shade(wall, 0.62), -hw - 0.02, hw + 0.02, pt, pt + 0.45, zB - 0.02, zF + 0.02);
  b.prism(VCOL, wall, -hw, hw, eave, eave + rise, zB, zF);
  gable(b, roof, -hw, hw, zB, zF, eave, rise, 0.12, 0.45);

  const verandaTop = eave - 0.22, verandaRun = front + 0.3 - zF, verandaDrop = 0.55;
  slope(b, roof, 2 * hw + 0.5, verandaRun, verandaDrop, 0, verandaTop, zF, 0);
  const beamTop = verandaTop - (verandaDrop * (front - zF)) / verandaRun - 0.03;
  const postPaint = b.chance(0.5) ? WOOD : WHITE;
  const posts = b.chance(0.5) ? 3 : 4;
  for (let i = 0; i < posts; i++) {
    const x = -hw + 0.15 + (i * (2 * hw - 0.3)) / (posts - 1);
    b.block(VCOL, postPaint, x - 0.08, x + 0.08, pt, beamTop - 0.14, front - 0.08, front + 0.08);
  }
  b.block(VCOL, postPaint, -hw, hw, beamTop - 0.14, beamTop, front - 0.1, front + 0.1);
  if (b.chance(0.5)) for (const s of [-1, 1]) b.block(VCOL, wall, s > 0 ? hw - 0.25 : -hw, s > 0 ? hw : -hw + 0.25, pt, pt + 0.5, zF, front - 0.1);

  const doorX = b.pick([0, -hw * 0.35, hw * 0.35]);
  doorAt(b, doorX, pt, zF, 0, 0.95, 2.05, b.pick(DOORS), trim);
  for (const x of [-hw * 0.68, hw * 0.68]) if (Math.abs(x - doorX) > 1.1) windowAt(b, x, pt + 1.5, zF, 0, 0.85, 1.0, trim);
  windowAt(b, 0, pt + 1.5, zB, Math.PI, 0.85, 1.0, trim);
  const leanSide = b.chance(0.4) ? (b.chance(0.5) ? 1 : -1) : 0;
  for (const s of [1, -1]) if (s !== leanSide) windowAt(b, s * hw, pt + 1.5, -0.7, (s * Math.PI) / 2, 0.85, 1.0, trim);
  if (leanSide) {
    const xa = leanSide * hw, xb = leanSide * (hw + 1.2), z0 = zB + 0.3, z1 = zF - 0.6;
    b.block(VCOL, LATERITE, Math.min(xa, xb), Math.max(xa, xb), -0.8, pt, z0 - 0.1, z1 + 0.1, 0.8);
    b.block(VCOL, shade(wall, 0.9), Math.min(xa, xb), Math.max(xa, xb), pt, pt + 2.15, z0, z1, 0.75);
    slope(b, { isTin: true, hex: b.pick(TINS) }, z1 - z0 + 0.4, 1.45, 0.4, xa, pt + 2.5, (z0 + z1) / 2, (leanSide * Math.PI) / 2);
    doorAt(b, (xa + xb) / 2, pt, z1, 0, 0.7, 1.8, WOOD, trim);
  }
  if (b.chance(0.4)) {
    const x = b.pick([-1.7, 1.7]), z = front + 0.75;
    b.block(VCOL, LATERITE, x - 0.3, x + 0.3, -0.8, 0.15, z - 0.3, z + 0.3);
    b.block(VCOL, b.pick([WHITE, OCHRE, SAFFRON]), x - 0.22, x + 0.22, 0.15, 0.95, z - 0.22, z + 0.22);
    b.ball(VCOL, LEAF, 0.28, x, 1.15, z, 0.9);
  }
}

function house2(b: Builder): void {
  const wall = b.color(b.pick(WALLS), 0.08);
  const trim = b.pick(TRIMS);
  const hw = 3.0, zB = -2.6, zF = 1.6, pt = 0.4, floor = pt + 2.9, top = floor + 2.8;
  b.block(VCOL, LATERITE, -hw - 0.15, hw + 0.15, -0.8, pt, zB - 0.15, zF + 0.6, 0.8);
  b.block(VCOL, STONE, -0.7, 0.7, -0.8, pt / 2, zF + 0.6, zF + 0.95);
  b.block(VCOL, wall, -hw, hw, pt, top, zB, zF, 0.8);
  b.block(VCOL, shade(wall, 0.62), -hw - 0.02, hw + 0.02, pt, pt + 0.45, zB - 0.02, zF + 0.02);
  b.block(VCOL, WHITE, -hw - 0.06, hw + 0.06, floor - 0.12, floor + 0.1, zB - 0.06, zF + 0.06);

  if (b.chance(0.3)) {
    b.block(VCOL, DARK, -1.7, 1.7, pt, pt + 2.25, zF, zF + 0.03);
    shutter(b, b.pick([STEEL, 0x4f7a5a, 0x3a5f8a]), 0, pt, zF + 0.06, 3.2, 2.15);
    b.block(METAL, STEEL, -1.75, 1.75, pt + 2.15, pt + 2.45, zF, zF + 0.22);
  } else {
    const doorX = b.pick([-0.9, 0.9]);
    doorAt(b, doorX, pt, zF, 0, 0.95, 2.1, b.pick(DOORS), trim);
    windowAt(b, -doorX * 1.9, pt + 1.5, zF, 0, 0.9, 1.0, trim);
  }

  const balcony = b.chance(0.65);
  if (balcony) {
    const x0 = -hw + 0.4, x1 = hw - 0.4, zEdge = zF + 1.1, rail = b.pick([DARK, 0x2a5fb0, 0x2e5b45]);
    b.block(VCOL, WHITE, x0, x1, floor - 0.12, floor + 0.08, zF, zEdge);
    for (const y of [floor + 0.5, floor + 0.95]) {
      b.block(VCOL, rail, x0, x1, y, y + 0.05, zEdge - 0.05, zEdge);
      b.block(VCOL, rail, x0, x0 + 0.05, y, y + 0.05, zF, zEdge);
      b.block(VCOL, rail, x1 - 0.05, x1, y, y + 0.05, zF, zEdge);
    }
    for (let i = 0; i <= 6; i++) {
      const x = x0 + 0.03 + (i * (x1 - x0 - 0.06)) / 6;
      b.block(VCOL, rail, x - 0.025, x + 0.025, floor + 0.08, floor + 0.95, zEdge - 0.05, zEdge);
    }
    doorAt(b, 0, floor + 0.08, zF, 0, 0.9, 2.0, b.pick(DOORS), trim);
    for (const x of [-1.9, 1.9]) windowAt(b, x, floor + 1.5, zF, 0, 0.9, 1.0, trim);
  } else for (const x of [-1.9, 0, 1.9]) windowAt(b, x, floor + 1.5, zF, 0, 0.9, 1.0, trim);

  const stairSide = b.chance(0.45) ? (b.chance(0.5) ? 1 : -1) : 0;
  for (const s of [1, -1]) {
    if (s === stairSide) continue;
    windowAt(b, s * hw, pt + 1.5, -0.5, (s * Math.PI) / 2, 0.85, 1.0, trim);
    windowAt(b, s * hw, floor + 1.5, -0.5, (s * Math.PI) / 2, 0.85, 1.0, trim);
  }
  windowAt(b, 0, floor + 1.5, zB, Math.PI, 0.85, 1.0, trim);
  if (stairSide) {
    const s = stairSide, xa = s > 0 ? hw : -hw - 0.95, xb = xa + 0.95, outer = s * (hw + 0.92);
    const steps = 12, rise = (floor + 0.08 - pt) / steps, tread = 0.233, landingZ = zB + 1.4;
    b.block(VCOL, LATERITE, xa, xb, -0.8, pt, zF - 0.4, zF + 0.1);
    for (let i = 0; i < steps; i++) {
      const stepTop = pt + (i + 1) * rise, z1 = zF - i * tread;
      b.block(VCOL, CONCRETE, xa, xb, stepTop - 0.35, stepTop, z1 - tread, z1);
    }
    b.block(VCOL, CONCRETE, xa, xb, floor - 0.12, floor + 0.08, zB, landingZ);
    b.block(VCOL, CONCRETE, s > 0 ? xb - 0.25 : xa, s > 0 ? xb : xa + 0.25, -0.8, floor - 0.12, zB, zB + 0.25);
    b.rod(VCOL, DARK, [outer, pt + 1.0, zF], [outer, floor + 1.0, landingZ], 0.03, 4);
    b.block(VCOL, DARK, outer - 0.03, outer + 0.03, floor + 0.95, floor + 1.0, zB, landingZ);
    doorAt(b, s * hw, floor + 0.08, zB + 0.7, (s * Math.PI) / 2, 0.85, 2.0, b.pick(DOORS), trim);
  }

  if (b.chance(0.5)) {
    b.block(VCOL, WHITE, -hw - 0.1, hw + 0.1, top - 0.1, top + 0.1, zB - 0.1, zF + 0.1);
    parapet(b, wall, -hw, hw, zB, zF, top + 0.1, 0.8);
    const tankX = b.pick([-1.8, 1.8]);
    b.block(VCOL, CONCRETE, tankX - 0.5, tankX + 0.5, top + 0.1, top + 0.5, -1.7, -0.7);
    b.cyl(VCOL, 0x1a1a1a, 0.55, tankX, top + 0.5, top + 1.6, -1.2, 12, 0.92);
    b.cyl(VCOL, 0x1a1a1a, 0.2, tankX, top + 1.6, top + 1.7, -1.2, 8);
  } else {
    const roof = pickRoof(b, 0.5);
    b.prism(VCOL, wall, -hw, hw, top, top + 1.3, zB, zF);
    gable(b, roof, -hw, hw, zB, zF, top, 1.3, 0.4, 0.4);
  }
}

function shop(b: Builder): void {
  const wall = b.color(b.pick(SHOP_WALLS), 0.08);
  const hw = 2.2, zB = -2.4, zF = 1.4, pt = 0.3, top = pt + 3.0, openW = 3.6, openH = 2.2;
  b.block(VCOL, CONCRETE, -hw - 0.1, hw + 0.1, -0.8, pt, zB - 0.1, zF + 0.9, 0.85);
  b.block(VCOL, wall, -hw, hw, pt, top, zB, zF, 0.75);
  b.block(VCOL, WHITE, -hw - 0.08, hw + 0.08, top - 0.12, top + 0.06, zB - 0.08, zF + 0.08);
  parapet(b, wall, -hw, hw, zB, zF, top + 0.06, 0.45);
  b.block(VCOL, DARK, -openW / 2 - 0.1, openW / 2 + 0.1, pt, pt + openH + 0.08, zF, zF + 0.03);
  if (b.chance(0.25)) shutter(b, b.pick([STEEL, 0x4f7a5a, 0x3a5f8a]), 0, pt, zF + 0.06, openW, openH);
  else {
    b.quad("shopInside", openW, openH, 0, pt + openH / 2, zF + 0.035);
    b.block(VCOL, b.pick([WOOD, 0x3a5f8a]), -openW / 2 + 0.1, -0.2, pt, pt + 0.95, zF + 0.05, zF + 0.55);
    b.block(VCOL, 0xd8d4c8, -openW / 2 + 0.05, -0.15, pt + 0.95, pt + 1.0, zF + 0.03, zF + 0.6);
  }
  b.block(METAL, STEEL, -openW / 2 - 0.1, openW / 2 + 0.1, pt + openH + 0.08, pt + openH + 0.38, zF, zF + 0.22);
  signBoard(b, b.pick(SHOP_SIGNS), 4.0, 1.0, 0, pt + openH + 0.95, zF + 0.08);

  const tarp = b.pick(TARPS), awningY = pt + openH + 0.38, awningZ = zF + 0.22;
  b.push(0, awningY, awningZ, 0, Math.atan2(0.5, 1.5));
  b.box(VCOL, tarp, 2 * hw + 0.2, 0.03, 1.58, 0, 0, 0.79);
  b.pop();
  b.block(VCOL, tarp, -hw - 0.1, hw + 0.1, awningY - 0.7, awningY - 0.48, awningZ + 1.47, awningZ + 1.5);
  for (const x of [-hw, hw]) b.cyl(VCOL, BAMBOO, 0.04, x, -0.5, awningY - 0.5, awningZ + 1.46, 5);

  const crates = 2 + Math.floor(b.rand() * 3);
  for (let i = 0; i < crates; i++) b.box(VCOL, b.pick(CRATES), 0.5, 0.3, 0.38, 1.2 + (i % 2) * 0.55, pt + 0.15 + Math.floor(i / 2) * 0.31, zF + 0.55);
  if (b.chance(0.5)) b.ball(VCOL, 0xb59a6a, 0.26, -hw + 0.2, pt + 0.2, zF + 0.7, 0.8);
}

function chaiTapri(b: Builder): void {
  const tin = b.color(b.pick([0x2f62a8, 0x3f7a4a, 0x8f969b, 0xa3302a]), 0.1);
  b.block(VCOL, CONCRETE, -1.15, 1.15, -0.8, 0.12, -1.1, 0.7, 0.85);
  b.block(VCOL, 0x7a6a58, -1.4, 1.4, -0.8, 0.04, 0.7, 2.3);
  b.block(METAL, tin, -1.0, 1.0, 0.12, 2.2, -1.0, 0.45);
  slope(b, { isTin: true, hex: 0x8b4a2b }, 2.3, 1.75, 0.06, 0, 2.27, 0.55, Math.PI);
  b.block(VCOL, WOOD, -0.95, 0.95, 0.12, 1.0, 0.45, 0.8);
  b.block(VCOL, 0xc9c3b5, -1.0, 1.0, 1.0, 1.05, 0.42, 0.85);
  b.block(VCOL, DARK, 0.25, 0.6, 1.05, 1.15, 0.5, 0.75);
  b.cyl(VCOL, STEEL, 0.11, 0.42, 1.15, 1.37, 0.62, 10, 0.75);
  b.ball(VCOL, STEEL, 0.05, 0.42, 1.39, 0.62);
  b.rod(VCOL, STEEL, [0.5, 1.22, 0.62], [0.61, 1.33, 0.62], 0.018, 4);
  for (let i = 0; i < 3; i++) b.cyl(VCOL, b.pick(CRATES), 0.08, -0.75 + i * 0.2, 1.05, 1.3, 0.6, 6);

  const tarpLength = Math.hypot(1.8, 0.35);
  b.push(0, 2.25, 0.5, 0, Math.atan2(0.35, 1.8));
  b.box(VCOL, 0x2a6fd0, 2.6, 0.025, tarpLength, 0, 0, tarpLength / 2);
  b.pop();
  for (const x of [-1.25, 1.25]) b.cyl(VCOL, BAMBOO, 0.035, x, -0.3, 1.92, 2.25, 5);
  b.block(VCOL, WHITE, -0.48, 0.48, 2.13, 2.17, 0.87, 0.93);
  b.quad("tube", 0.9, 0.06, 0, 2.125, 0.9, 0, Math.PI / 2);

  b.block(VCOL, DARK, -1.0, 1.0, 2.3, 2.88, 0.42, 0.5);
  b.quad(b.chance(0.6) ? "chaiMr" : "chaiEn", 1.9, 0.5, 0, 2.59, 0.505);

  const benchX = b.range(-0.6, -0.2);
  b.block(VCOL, WOOD, benchX - 0.8, benchX + 0.8, 0.42, 0.48, 1.75, 2.05);
  for (const dx of [-0.7, 0.7]) b.block(VCOL, shade(WOOD, 0.7), benchX + dx - 0.04, benchX + dx + 0.04, 0.04, 0.42, 1.78, 2.02);
}

function temple(b: Builder): void {
  const pt = 0.6;
  const body = b.chance(0.6) ? WHITE : 0xe9d6a8;
  const accent = b.pick([SAFFRON, OCHRE, 0xb0302a]);
  b.block(VCOL, STONE, -3.0, 3.0, -0.8, pt, -3.5, 3.4, 0.85);
  for (let i = 0; i < 3; i++) b.block(VCOL, STONE, -1.1, 1.1, -0.8, (pt * (3 - i)) / 4, 3.4, 3.4 + 0.3 * (i + 1));

  const sanctumZ = -1.8;
  b.block(VCOL, body, -1.5, 1.5, pt, pt + 3.0, -3.3, -0.3, 0.85);
  b.block(VCOL, accent, -1.53, 1.53, pt + 2.6, pt + 3.0, -3.33, -0.27);
  b.block(VCOL, accent, -0.62, 0.62, pt, pt + 2.15, -0.3, -0.26);
  b.block(VCOL, DARK, -0.45, 0.45, pt, pt + 1.95, -0.26, -0.24);
  let y = pt + 3.0;
  for (let i = 0; i < 5; i++) {
    const half = 1.6 - i * 0.26;
    b.cyl(VCOL, i % 2 ? accent : body, half * Math.SQRT2, 0, y, y + 0.75, sanctumZ, 4, (half - 0.13) / half, Math.PI / 4);
    if (i === 0) for (const [cx, cz] of [[-1.3, -1.3], [1.3, -1.3], [-1.3, 1.3], [1.3, 1.3]]) b.cyl(VCOL, accent, 0.25, cx, y + 0.75, y + 1.4, sanctumZ + cz, 4, 0.2, Math.PI / 4);
    y += 0.75;
  }
  b.cyl(VCOL, body, 0.5, 0, y, y + 0.25, sanctumZ, 12);
  b.ball(VCOL, BRASS, 0.17, 0, y + 0.4, sanctumZ, 1.3);
  b.cyl(VCOL, BRASS, 0.06, 0, y + 0.58, y + 0.8, sanctumZ, 6, 0);
  b.rod(VCOL, WOOD, [0.12, y + 0.2, sanctumZ], [0.12, y + 1.75, sanctumZ], 0.025, 4);
  b.pennant(SAFFRON, 0.12, y + 1.45, sanctumZ, 0.9, 0.55);

  for (const x of [-1.7, 1.7]) {
    for (const z of [0.2, 1.6, 3.0]) {
      b.block(VCOL, body, x - 0.14, x + 0.14, pt, pt + 2.5, z - 0.14, z + 0.14);
      b.block(VCOL, accent, x - 0.22, x + 0.22, pt + 2.35, pt + 2.5, z - 0.22, z + 0.22);
      b.block(VCOL, accent, x - 0.2, x + 0.2, pt, pt + 0.3, z - 0.2, z + 0.2);
    }
  }
  b.block(VCOL, body, -2.1, 2.1, pt + 2.5, pt + 2.75, -0.4, 3.35);
  b.block(VCOL, accent, -2.13, 2.13, pt + 2.75, pt + 2.85, -0.4, 3.38);
  b.block(VCOL, body, -2.1, 2.1, pt + 2.85, pt + 3.15, 3.2, 3.35);
  for (const s of [-1, 1]) b.block(VCOL, body, s > 0 ? 1.95 : -2.1, s > 0 ? 2.1 : -1.95, pt + 2.85, pt + 3.15, -0.3, 3.2);
  b.cyl(VCOL, body, 1.2 * Math.SQRT2, 0, pt + 2.85, pt + 3.45, 1.4, 4, 0.5, Math.PI / 4);
  b.ball(VCOL, BRASS, 0.12, 0, pt + 3.55, 1.4);
  signBoard(b, "templeSign", 1.6, 0.8, 0, pt + 3.6, 3.27, accent);
  b.rod(VCOL, DARK, [0, pt + 2.5, 2.9], [0, pt + 2.25, 2.9], 0.012, 3);
  b.cyl(VCOL, BRASS, 0.13, 0, pt + 1.95, pt + 2.25, 2.9, 8, 0.45);

  if (b.chance(0.55)) {
    const x = 2.55, z = 2.8;
    b.block(VCOL, BASALT, x - 0.3, x + 0.3, pt, pt + 0.3, z - 0.3, z + 0.3);
    b.cyl(VCOL, BASALT, 0.22, x, pt + 0.3, pt + 3.6, z, 8, 0.6);
    for (let i = 0; i < 5; i++) b.cyl(VCOL, BASALT, 0.36 - i * 0.04, x, pt + 0.8 + i * 0.6, pt + 0.87 + i * 0.6, z, 8);
    b.ball(VCOL, BRASS, 0.1, x, pt + 3.7, z);
  }
}

function shrine(b: Builder): void {
  b.block(VCOL, STONE, -0.7, 0.7, -0.8, 0.35, -0.7, 0.7, 0.85);
  b.block(VCOL, b.color(SAFFRON, 0.15), -0.5, 0.5, 0.35, 1.35, -0.5, 0.5, 0.8);
  b.block(VCOL, 0x5a1a10, -0.27, 0.27, 0.5, 1.1, 0.5, 0.53);
  b.ball(VCOL, 0xe8541a, 0.14, 0, 0.72, 0.5, 1.3);
  b.block(VCOL, WHITE, -0.6, 0.6, 1.35, 1.45, -0.6, 0.6);
  b.cyl(VCOL, SAFFRON, 0.45 * Math.SQRT2, 0, 1.45, 2.15, 0, 4, 0.25, Math.PI / 4);
  b.ball(VCOL, BRASS, 0.08, 0, 2.22, 0);
  b.rod(VCOL, WOOD, [0.45, 1.45, 0.45], [0.45, 2.7, 0.45], 0.015, 4);
  b.pennant(SAFFRON, 0.45, 2.45, 0.45, 0.42, 0.3);
}

function busStand(b: Builder): void {
  const pt = 0.25;
  const isWhiteRoof = b.chance(0.3);
  b.block(VCOL, CONCRETE, -6.3, 6.3, -0.8, pt, -2.1, 2.0, 0.85);
  for (let i = 0; i < 8; i++) b.block(VCOL, i % 2 ? DARK : WHITE, -6.3 + i * 1.575, -6.3 + (i + 1) * 1.575, pt - 0.4, pt + 0.03, 1.85, 2.05);
  b.block(VCOL, CREAM, -6.0, 6.0, pt, pt + 2.65, -2.0, -1.8, 0.85);
  b.block(VCOL, MSRTC_RED, -6.02, 6.02, pt, pt + 1.0, -2.02, -1.78);
  for (const s of [-1, 1]) {
    const x0 = s > 0 ? 5.8 : -6.0;
    b.block(VCOL, CREAM, x0, x0 + 0.2, pt, pt + 2.65, -2.0, 0.3, 0.85);
    b.block(VCOL, MSRTC_RED, x0 - 0.02, x0 + 0.22, pt, pt + 1.0, -2.0, 0.32);
  }
  for (const x of [-5.9, -2.0, 2.0, 5.9]) {
    b.block(VCOL, CREAM, x - 0.15, x + 0.15, pt, pt + 2.75, 1.4, 1.7);
    b.block(VCOL, MSRTC_RED, x - 0.17, x + 0.17, pt, pt + 0.6, 1.38, 1.72);
  }
  slope(b, { isTin: true, hex: isWhiteRoof ? WHITE : MSRTC_RED }, 12.8, 4.2, 0.55, 0, pt + 3.45, 1.95, Math.PI);
  b.block(VCOL, isWhiteRoof ? MSRTC_RED : WHITE, -6.4, 6.4, pt + 2.75, pt + 3.45, 1.7, 1.95);
  b.block(VCOL, isWhiteRoof ? WHITE : MSRTC_RED, -6.42, 6.42, pt + 2.75, pt + 2.87, 1.68, 1.97);
  signBoard(b, "busStand", 2.8, 0.7, 0, pt + 3.14, 1.95, MSRTC_RED);

  for (const x of [-3.8, 0, 3.8]) {
    b.block(VCOL, CONCRETE, x - 1.3, x + 1.3, pt + 0.38, pt + 0.46, -1.8, -1.35);
    for (const dx of [-1.0, 1.0]) b.block(VCOL, shade(CONCRETE, 0.8), x + dx - 0.1, x + dx + 0.1, pt, pt + 0.38, -1.75, -1.4);
  }
  signBoard(b, "timetable", 1.6, 0.8, 3.0, pt + 1.75, -1.8, DARK);
  for (const x of [-3.0, 1.0]) tubeLight(b, x, pt + 2.4, -1.8, 1.2);
}

function petrolPump(b: Builder): void {
  const band = b.pick([0x1d7a3a, MSRTC_RED, 0x1d4f9c]);
  b.block(VCOL, 0xb9b5ad, -7, 7, -0.8, 0.12, -6, 6, 0.9);
  for (const s of [-1, 1]) {
    const x0 = s > 0 ? 6.8 : -7.0;
    for (let i = 0; i < 8; i++) b.block(VCOL, i % 2 ? DARK : YELLOW, x0, x0 + 0.2, 0.0, 0.3, -6 + i * 1.5, -6 + (i + 1) * 1.5);
  }
  b.block(VCOL, YELLOW, -3.9, 3.9, 0.12, 0.32, -0.65, 0.65);
  b.block(VCOL, CONCRETE, -3.8, 3.8, 0.32, 0.34, -0.55, 0.55);
  for (const x of [-3.5, 3.5]) {
    b.block(VCOL, WHITE, x - 0.22, x + 0.22, 0.34, 4.95, -0.22, 0.22);
    b.block(VCOL, band, x - 0.24, x + 0.24, 0.34, 1.2, -0.24, 0.24);
  }
  b.block(VCOL, WHITE, -5.2, 5.2, 4.95, 5.2, -3.3, 3.3);
  b.block(VCOL, band, -5.23, 5.23, 5.2, 5.85, -3.33, 3.33);
  b.block(VCOL, WHITE, -5.25, 5.25, 5.75, 5.8, -3.35, 3.35);
  b.quad("fuels", 2.4, 0.6, 0, 5.5, 3.335);
  b.quad("fuels", 2.4, 0.6, 0, 5.5, -3.335, Math.PI);
  for (const x of [-2.2, 2.2]) for (const z of [-1.8, 1.8]) b.quad("tube", 1.4, 0.12, x, 4.94, z, 0, Math.PI / 2);

  for (const x of [-1.6, 1.6]) {
    b.block(VCOL, WHITE, x - 0.4, x + 0.4, 0.34, 2.0, -0.25, 0.25);
    b.block(VCOL, band, x - 0.41, x + 0.41, 1.78, 2.02, -0.26, 0.26);
    b.quad("dispenser", 0.45, 0.9, x, 1.25, 0.255);
    b.quad("dispenser", 0.45, 0.9, x, 1.25, -0.255, Math.PI);
    for (const s of [-1, 1]) {
      b.block(VCOL, DARK, x + s * 0.4 - 0.04, x + s * 0.4 + 0.04, 1.3, 1.6, -0.08, 0.08);
      b.rod(VCOL, DARK, [x + s * 0.44, 1.45, 0], [x + s * 0.5, 0.5, 0.25], 0.02, 4);
    }
  }

  b.block(VCOL, band, 5.4, 6.6, 0.12, 6.0, 4.8, 5.2);
  b.block(VCOL, WHITE, 5.35, 6.65, 6.0, 6.15, 4.75, 5.25);
  b.quad("totem", 1.0, 2.0, 6.0, 4.7, 5.205);
  b.quad("totem", 1.0, 2.0, 6.0, 4.7, 4.795, Math.PI);

  const x0 = -6.2, x1 = -2.6, z0 = -5.7, z1 = -3.4;
  b.block(VCOL, WHITE, x0, x1, 0.12, 2.9, z0, z1, 0.85);
  b.block(VCOL, band, x0 - 0.02, x1 + 0.02, 2.5, 2.9, z0 - 0.02, z1 + 0.02);
  b.block(VCOL, WHITE, x0 - 0.25, x1 + 0.25, 2.9, 3.05, z0 - 0.25, z1 + 0.35);
  doorAt(b, -3.3, 0.12, z1, 0, 0.9, 2.1, 0x5a6a72, DARK);
  windowAt(b, -5.0, 1.45, z1, 0, 1.4, 1.0, DARK, "winBars");
}

function garage(b: Builder): void {
  const pt = 0.15;
  const wallTin = b.color(b.pick([0x8f969b, 0x2f62a8, 0x6d7a5a]), 0.1);
  b.block(VCOL, 0x5d5a55, -3.2, 3.2, -0.8, pt, -2.8, 2.9, 0.9);
  sheetWall(b, wallTin, 0, pt, -2.6, 0, -1, 6.0, 2.85);
  for (const s of [-1, 1]) sheetWall(b, wallTin, s * 3.0, pt, -0.6, s, 0, 4.0, 2.85);
  slope(b, { isTin: true, hex: b.pick(TINS) }, 6.6, 5.3, 0.6, 0, 3.6, 2.2, Math.PI);
  for (const x of [-2.9, 2.9]) b.block(VCOL, DARK, x - 0.07, x + 0.07, pt, 3.5, 1.83, 1.97);
  b.block(VCOL, DARK, -3.0, 3.0, 3.38, 3.52, 1.83, 1.97);
  signBoard(b, "garage", 4.0, 1.0, 0, 4.2, 2.1);

  const stacks = 2 + Math.floor(b.rand() * 2);
  for (let s = 0; s < stacks; s++) {
    const x = 2.4 - s * 0.75, z = 2.45, count = 3 + Math.floor(b.rand() * 4);
    for (let i = 0; i < count; i++) b.cyl(VCOL, TYRE, 0.33, x, pt + i * 0.2, pt + i * 0.2 + 0.19, z, 10);
    b.cyl(VCOL, 0x444444, 0.17, x, pt + count * 0.2 - 0.01, pt + count * 0.2, z, 8);
  }
  b.rod(VCOL, TYRE, [-2.6, pt + 0.33, -2.45], [-2.6, pt + 0.4, -2.25], 0.33, 10);
  b.cyl(VCOL, 0x2a5aa8, 0.29, -2.4, pt, pt + 0.88, -1.4, 10);
  b.cyl(VCOL, 0xa3302a, 0.29, -2.4, pt, pt + 0.88, -0.75, 10);
  b.block(VCOL, WOOD, -1.5, 0.5, pt + 0.8, pt + 0.88, -2.5, -1.9);
  for (const x of [-1.4, 0.4]) b.block(VCOL, shade(WOOD, 0.7), x - 0.04, x + 0.04, pt, pt + 0.8, -2.45, -1.95);
  b.block(VCOL, 0x3a3a3a, -1.4, 0.4, pt + 1.2, pt + 2.0, -2.58, -2.55);
  b.rod(VCOL, 0xc0302a, [1.8, pt + 0.35, -2.0], [2.6, pt + 0.35, -2.0], 0.25, 8);
  tubeLight(b, 1.6, 2.55, -2.58, 1.2);
}

function viewpointParking(b: Builder): void {
  b.block(VCOL, PAVING, -6, 6, -0.8, 0.1, -2.8, 2.8, 0.9);
  b.block(VCOL, STONE, -6, 6, 0.1, 0.45, -2.8, -2.55);
  for (let i = 0; i <= 8; i++) {
    const x = Math.min(5.95, -5.95 + i * 1.5);
    b.block(VCOL, i % 2 ? DARK : YELLOW, x - 0.05, x + 0.05, 0.45, 1.05, -2.72, -2.62);
  }
  for (const y of [0.7, 0.98]) b.block(VCOL, WHITE, -6, 6, y, y + 0.06, -2.7, -2.64);
  for (let i = 0; i < 6; i++) {
    const x = -5 + i * 2;
    b.cyl(VCOL, WHITE, 0.12, x, 0.1, 0.85, 2.5, 6);
    b.cyl(VCOL, DARK, 0.125, x, 0.55, 0.7, 2.5, 6);
  }
  for (const x of [-5.7, -3.9]) b.block(VCOL, DARK, x - 0.05, x + 0.05, 0.1, 2.2, -1.62, -1.52);
  signBoard(b, "viewPoint", 2.0, 1.0, -4.8, 1.6, -1.52, 0x3b2a1e);
  const benchX = b.range(0.5, 3.0);
  b.block(VCOL, CONCRETE, benchX - 1.1, benchX + 1.1, 0.42, 0.5, -2.2, -1.8);
  b.block(VCOL, CONCRETE, benchX - 1.1, benchX + 1.1, 0.5, 0.95, -1.8, -1.7);
  for (const dx of [-0.9, 0.9]) b.block(VCOL, shade(CONCRETE, 0.8), benchX + dx - 0.08, benchX + dx + 0.08, 0.1, 0.42, -2.15, -1.75);
  b.cyl(VCOL, 0x2f8f4a, 0.2, 4.6, 0.1, 0.8, -2.0, 8);
}

function policeChowki(b: Builder): void {
  b.block(VCOL, CONCRETE, -1.25, 1.25, -0.8, 0.2, -1.25, 1.25, 0.85);
  b.block(VCOL, POLICE_BLUE, -1, 1, 0.2, 1.15, -1, 1, 0.8);
  b.block(VCOL, WHITE, -1, 1, 1.15, 2.5, -1, 1);
  b.block(VCOL, POLICE_BLUE, -1.3, 1.3, 2.5, 2.65, -1.3, 1.3);
  doorAt(b, 0.5, 0.2, 1, 0, 0.75, 2.0, POLICE_BLUE, DARK);
  windowAt(b, -0.45, 1.65, 1, 0, 0.7, 0.75, DARK);
  for (const s of [-1, 1]) windowAt(b, s, 1.65, 0, (s * Math.PI) / 2, 1.0, 0.75, DARK);
  signBoard(b, "police", 2.2, 0.55, 0, 2.95, 1.1);
  b.block(VCOL, 0xd01818, -0.3, 0, 2.65, 2.8, -0.6, -0.4);
  b.block(VCOL, 0x1840d0, 0, 0.3, 2.65, 2.8, -0.6, -0.4);
}

function waterTank(b: Builder): void {
  const concrete = b.color(0x9d9890, 0.08);
  b.block(VCOL, CONCRETE, -2.2, 2.2, -0.8, 0.25, -2.2, 2.2, 0.85);
  for (const x of [-1.5, 1.5]) for (const z of [-1.5, 1.5]) b.block(VCOL, concrete, x - 0.18, x + 0.18, 0.25, 8.2, z - 0.18, z + 0.18, 0.85);
  for (const y of [3.0, 5.7]) {
    for (const s of [-1.5, 1.5]) {
      b.block(VCOL, concrete, -1.5, 1.5, y - 0.12, y + 0.12, s - 0.1, s + 0.1);
      b.block(VCOL, concrete, s - 0.1, s + 0.1, y - 0.12, y + 0.12, -1.5, 1.5);
    }
  }
  b.cyl(VCOL, concrete, 2.4, 0, 8.2, 8.5, 0, 16);
  b.cyl(VCOL, b.color(0xd8d2c4, 0.08), 2.3, 0, 8.5, 11.0, 0, 16);
  b.cyl(VCOL, b.pick([0x2f62a8, SAFFRON, 0x2f8f4a]), 2.32, 0, 10.2, 10.55, 0, 16);
  b.cyl(VCOL, 0xcfc9bb, 2.35, 0, 11.0, 11.8, 0, 16, 0.18);
  b.cyl(VCOL, DARK, 0.25, 0, 11.8, 11.85, 0, 8);
  for (const z of [1.3, 1.7]) b.block(VCOL, STEEL, 1.76, 1.8, 0.25, 8.2, z - 0.02, z + 0.02);
  for (let y = 0.6; y < 8.1; y += 0.6) b.block(VCOL, STEEL, 1.765, 1.795, y, y + 0.03, 1.3, 1.7);
  b.rod(VCOL, DARK, [0.6, 0.25, 0.6], [0.6, 8.5, 0.6], 0.09, 6);
}

export const BUILDERS: Record<BuildingKind, (b: Builder) => void> = {
  house,
  house2,
  shop,
  chaiTapri,
  temple,
  shrine,
  busStand,
  petrolPump,
  garage,
  viewpointParking,
  policeChowki,
  waterTank,
  ...RURAL_BUILDERS,
  ...VINCHURE_BUILDERS,
  ...VILLAGE_BUILDERS,
};

export const KIND_INDEX = Object.fromEntries(Object.keys(BUILDERS).map((kind, i) => [kind, i])) as Record<BuildingKind, number>;
