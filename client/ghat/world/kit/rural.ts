import { WINDOW_TILES } from "./atlas";
import { Builder, METAL, VCOL, shade, type Paint } from "./builder";

/** Deccan village kit: brick and lime-plaster houses, a wada, the Maruti mandir, panchayat, Z.P. school, farm sheds. Front faces local +z. */

const BRICK = 0x9a4f35;
const LIME = [0xeeeadf, 0xdfe7ea, 0xe8dcc0, 0xcfe0d2];
const BANDS = [0x2f62a8, 0x3a8a8a, 0x9a3b2c, 0x6a4a8a];
const TIN = [0x8f969b, 0x7d858a, 0xa3302a, 0x2f62a8];
const MANGALORE = 0xb04a2a;
const PLINTH = 0x7a6a58;
const EARTH = 0x8a6a48;
const CONCRETE = 0xa8a49c;
const WOOD = 0x6b4a2e;
const TEAK = 0x4e3420;
const DARK = 0x1e1c1b;
const WHITE = 0xf0eee8;
const SINDOOR = 0xe2581a;
const SAFFRON = 0xf07c12;
const STONE = 0x6f6b66;
const BASALT = 0x3a3733;
const STRAW = 0xc9b27a;
const BAMBOO = 0x9b7d4a;
const STEEL = 0x9aa0a4;
const BRASS = 0xb8892e;

export function door(b: Builder, x: number, y0: number, z: number, w: number, h: number, leaf: Paint, ry = 0) {
  b.push(x, y0, z, ry);
  b.box(VCOL, TEAK, w + 0.18, h + 0.1, 0.1, 0, (h + 0.1) / 2, 0);
  b.box(VCOL, leaf, w, h, 0.04, 0, h / 2, 0.06);
  b.pop();
}

export function window(b: Builder, x: number, y: number, z: number, w: number, h: number, frame: Paint, ry = 0) {
  b.push(x, y, z, ry);
  b.box(VCOL, frame, w + 0.14, h + 0.14, 0.1, 0, 0, 0);
  b.quad(b.pick(WINDOW_TILES), w, h, 0, 0, 0.052);
  b.pop();
}

/** Sloping sheet or tile plane: top edge centred at (x, y, z) along local x, falling toward +z after yaw ry. */
export function roofPlane(b: Builder, tin: boolean, hex: number, width: number, run: number, drop: number, x: number, y: number, z: number, ry = 0) {
  const length = Math.hypot(run, drop);
  b.push(x, y, z, ry, Math.atan2(drop, run));
  if (tin) b.corrugated(METAL, b.color(hex, 0.15), width, length);
  else {
    const rows = Math.max(2, Math.round(length / 0.34));
    const step = length / rows;
    for (let i = 0; i < rows; i++) b.box(VCOL, b.color(hex, 0.22), width, 0.06, step * 1.15, 0, 0.03, (i + 0.5) * step, 0, -0.12);
  }
  b.pop();
}

function stones(b: Builder, x: number, z: number, n: number) {
  for (let i = 0; i < n; i++) b.ball(VCOL, b.color(BASALT, 0.3), b.range(0.15, 0.3), x + b.range(-0.6, 0.6), 0.05, z + b.range(-0.4, 0.4), 0.6);
}

/** Single-storey village house: bare brick + tin, lime plaster + Mangalore tiles, or a newer RCC slab. Ota (raised verandah) in front. */
function ruralHouse(b: Builder): void {
  const style = b.rand();
  const hw = b.range(3.0, 3.4);
  const zB = -3.1, zF = 1.2, pt = 0.45, eave = pt + 2.75;
  b.block(VCOL, PLINTH, -hw - 0.15, hw + 0.15, -0.8, pt, zB - 0.15, 3.2, 0.8);
  b.block(VCOL, shade(EARTH, 1.05), -hw, hw, pt, pt + 0.02, zF, 3.1);
  b.block(VCOL, STONE, -0.6, 0.6, -0.8, pt / 2, 3.1, 3.4);
  const band = b.pick(BANDS);
  if (style < 0.35) {
    // Bare brick, lean-to tin roof weighted with stones.
    b.block(VCOL, b.color(BRICK, 0.12), -hw, hw, pt, eave + 0.5, zB, zF, 0.8);
    const tin = b.pick(TIN);
    roofPlane(b, true, tin, 2 * hw + 0.5, zF - zB + 2.3, 0.75, 0, eave + 0.55, zB - 0.2, 0);
    for (let i = 0; i < 4; i++) b.ball(VCOL, BASALT, 0.2, -hw + 0.6 + i * ((2 * hw - 1.2) / 3), eave + 0.55 - 0.75 * ((1.2 + i * 0.4) / (zF - zB + 2.3)), zB + 1.2 + i * 0.4, 0.7);
    for (const x of [-hw + 0.1, hw - 0.1]) b.block(VCOL, WOOD, x - 0.07, x + 0.07, pt, eave - 0.05, 3.0, 3.14);
  } else if (style < 0.75) {
    // Lime plaster, coloured dado band, Mangalore tile gable with a front verandah.
    const wall = b.color(b.pick(LIME), 0.06);
    b.block(VCOL, wall, -hw, hw, pt, eave, zB, zF, 0.75);
    b.block(VCOL, band, -hw - 0.02, hw + 0.02, pt, pt + 0.7, zB - 0.02, zF + 0.02);
    b.prism(VCOL, wall, -hw, hw, eave, eave + 1.3, zB, zF);
    const half = (zF - zB) / 2;
    for (const [ry, z] of [[0, (zB + zF) / 2], [Math.PI, (zB + zF) / 2]] as const)
      roofPlane(b, false, MANGALORE, 2 * hw + 0.6, half + 0.35, (half + 0.35) * (1.3 / half), 0, eave + 1.35, z, ry);
    roofPlane(b, false, MANGALORE, 2 * hw + 0.4, 2.0, 0.5, 0, eave - 0.2, zF, 0);
    for (let i = 0; i < 3; i++) {
      const x = -hw + 0.15 + i * (hw - 0.15);
      b.block(VCOL, WOOD, x - 0.08, x + 0.08, pt, eave - 0.65, 2.95, 3.1);
    }
  } else {
    // RCC slab, parapet, rebar stubs for a future floor, a Sintex tank.
    const wall = b.color(b.pick(LIME), 0.08);
    const top = pt + 3.0;
    b.block(VCOL, wall, -hw, hw, pt, top, zB, zF, 0.8);
    b.block(VCOL, band, -hw - 0.02, hw + 0.02, top - 0.35, top, zB - 0.02, zF + 0.02);
    b.block(VCOL, CONCRETE, -hw - 0.1, hw + 0.1, top, top + 0.15, zB - 0.1, zF + 1.4);
    for (const [x, z] of [[-hw + 0.2, zB + 0.2], [hw - 0.2, zB + 0.2], [-hw + 0.2, zF - 0.2], [hw - 0.2, zF - 0.2]])
      for (const d of [-0.08, 0.08]) b.rod(VCOL, 0x5a4030, [x + d, top + 0.15, z], [x + d, top + 0.85, z], 0.012, 3);
    b.cyl(VCOL, 0x1a1a1a, 0.5, hw - 1.0, top + 0.15, top + 1.2, zB + 1.0, 12, 0.92);
    for (const x of [-hw + 0.2, hw - 0.2]) b.block(VCOL, wall, x - 0.12, x + 0.12, pt, top, zF + 1.15, zF + 1.4);
  }
  const frame = b.pick([TEAK, 0x1f3f63, 0x2e5b45]);
  const doorX = b.pick([0, -hw * 0.4]);
  door(b, doorX, pt, zF, 0.95, 2.05, b.pick([WOOD, 0x2f6b5a, 0x2b4a7a]));
  window(b, doorX === 0 ? hw * 0.6 : hw * 0.4, pt + 1.45, zF, 0.8, 0.9, frame);
  window(b, 0, pt + 1.45, zB, 0.8, 0.9, frame, Math.PI);
  // Tulsi vrindavan in the yard.
  if (b.chance(0.6)) {
    const x = b.pick([-hw + 0.6, hw - 0.6]);
    b.block(VCOL, b.pick([WHITE, SAFFRON, 0x4a8a5a]), x - 0.25, x + 0.25, pt, pt + 0.75, 2.5, 3.0);
    b.ball(VCOL, 0x3d7a1e, 0.25, x, pt + 1.0, 2.75, 0.9);
  }
}

/** Old two-storey wada: thick stone-and-lime walls, carved teak entrance, tiled roof round an inner courtyard. */
function wada(b: Builder): void {
  const hw = 6.8, hd = 6.2, pt = 0.5, h1 = pt + 3.0, h2 = h1 + 2.8;
  const wall = b.color(b.pick([0xe8dcc0, 0xd9c9a3, 0xeeeadf]), 0.06);
  b.block(VCOL, STONE, -hw - 0.2, hw + 0.2, -0.8, pt, -hd - 0.2, hd + 0.2, 0.8);
  // Four ranges round a courtyard.
  for (const [x0, x1, z0, z1] of [[-hw, hw, hd - 2.6, hd], [-hw, hw, -hd, -hd + 2.6], [-hw, -hw + 2.6, -hd, hd], [hw - 2.6, hw, -hd, hd]])
    b.block(VCOL, wall, x0, x1, pt, h2, z0, z1, 0.8);
  b.block(VCOL, shade(BASALT, 1.4), -hw - 0.02, hw + 0.02, pt, pt + 1.0, hd - 0.02, hd + 0.02);
  b.block(VCOL, TEAK, -hw - 0.05, hw + 0.05, h1 - 0.12, h1 + 0.1, hd, hd + 0.08);
  // Roof: inward and outward slopes on every range.
  for (const [ry, cx, cz, len] of [[0, 0, hd - 1.3, 2 * hw], [Math.PI, 0, -hd + 1.3, 2 * hw], [Math.PI / 2, hw - 1.3, 0, 2 * hd], [-Math.PI / 2, -hw + 1.3, 0, 2 * hd]] as const) {
    b.push(cx, 0, cz, ry);
    roofPlane(b, false, MANGALORE, len + 0.6, 1.7, 0.75, 0, h2 + 0.75, 0, 0);
    roofPlane(b, false, MANGALORE, len - 4.8, 1.5, 0.65, 0, h2 + 0.75, 0, Math.PI);
    b.pop();
  }
  // Carved entrance with a mahirap arch board and brass studs.
  b.block(VCOL, TEAK, -1.25, 1.25, pt, pt + 3.2, hd, hd + 0.25);
  b.block(VCOL, shade(TEAK, 0.7), -0.95, 0.95, pt, pt + 2.7, hd + 0.25, hd + 0.3);
  for (let i = 0; i < 6; i++) for (const x of [-0.6, 0.6]) b.ball(VCOL, BRASS, 0.04, x, pt + 0.5 + i * 0.38, hd + 0.31);
  b.block(VCOL, TEAK, -1.6, 1.6, pt + 3.2, pt + 3.45, hd, hd + 0.4);
  for (const x of [-4.4, -2.6, 2.6, 4.4]) {
    window(b, x, pt + 1.6, hd, 0.7, 0.9, TEAK);
    window(b, x, h1 + 1.4, hd, 0.8, 1.0, TEAK);
  }
  b.block(VCOL, TEAK, -hw + 0.5, hw - 0.5, h1 + 0.1, h1 + 0.25, hd, hd + 0.9);
  for (let i = 0; i <= 12; i++) b.block(VCOL, TEAK, -hw + 0.5 + i * ((2 * hw - 1) / 12) - 0.04, -hw + 0.5 + i * ((2 * hw - 1) / 12) + 0.04, h1 + 0.25, h1 + 1.0, hd + 0.8, hd + 0.88);
}

/** Maruti (Hanuman) mandir: sindoor-orange murti in a niche, small shikhara, deepmal and saffron flag. */
function maruti(b: Builder): void {
  const pt = 0.6;
  const body = b.pick([WHITE, 0xf0d9a0, 0xf2c48a]);
  b.block(VCOL, STONE, -2.7, 2.7, -0.8, pt, -3.4, 2.9, 0.85);
  for (let i = 0; i < 3; i++) b.block(VCOL, STONE, -1.0, 1.0, -0.8, (pt * (3 - i)) / 4, 2.9, 2.9 + 0.23 * (i + 1));
  // Sanctum.
  b.block(VCOL, body, -1.4, 1.4, pt, pt + 2.8, -3.2, -0.4, 0.85);
  b.block(VCOL, SINDOOR, -1.42, 1.42, pt + 2.45, pt + 2.8, -3.22, -0.38);
  b.block(VCOL, DARK, -0.55, 0.55, pt, pt + 1.9, -0.4, -0.36);
  b.block(VCOL, SINDOOR, -0.32, 0.32, pt + 0.3, pt + 1.45, -0.9, -0.5);
  b.ball(VCOL, SINDOOR, 0.24, 0, pt + 1.6, -0.7, 1.1);
  let y = pt + 2.8;
  for (let i = 0; i < 4; i++) {
    const half = 1.5 - i * 0.3;
    b.cyl(VCOL, i % 2 ? SAFFRON : body, half * Math.SQRT2, 0, y, y + 0.8, -1.8, 4, (half - 0.15) / half, Math.PI / 4);
    y += 0.8;
  }
  b.ball(VCOL, BRASS, 0.18, 0, y + 0.15, -1.8, 1.3);
  b.rod(VCOL, WOOD, [0.2, y, -1.8], [0.2, y + 1.6, -1.8], 0.025, 4);
  b.pennant(SAFFRON, 0.2, y + 1.3, -1.8, 0.9, 0.55);
  // Open mandap on four pillars.
  for (const x of [-1.5, 1.5]) for (const z of [0.6, 2.6]) b.block(VCOL, body, x - 0.13, x + 0.13, pt, pt + 2.4, z - 0.13, z + 0.13);
  b.block(VCOL, body, -1.8, 1.8, pt + 2.4, pt + 2.65, -0.4, 3.0);
  b.block(VCOL, SINDOOR, -1.82, 1.82, pt + 2.65, pt + 2.75, -0.42, 3.02);
  b.rod(VCOL, DARK, [0, pt + 2.4, 2.2], [0, pt + 2.1, 2.2], 0.012, 3);
  b.cyl(VCOL, BRASS, 0.13, 0, pt + 1.8, pt + 2.1, 2.2, 8, 0.45);
  // Deepmal (lamp tower).
  const x = 2.2, z = 2.8;
  b.cyl(VCOL, BASALT, 0.22, x, pt, pt + 3.4, z, 8, 0.6);
  for (let i = 0; i < 5; i++) b.cyl(VCOL, BASALT, 0.36 - i * 0.04, x, pt + 0.7 + i * 0.6, pt + 0.77 + i * 0.6, z, 8);
}

/** Gram panchayat office: single-storey RCC with a verandah, notice board and the flag pole out front. */
function panchayat(b: Builder): void {
  const pt = 0.5, top = pt + 3.2;
  const wall = b.color(b.pick([0xf2e6b8, 0xeeeadf, 0xd8e6ef]), 0.05);
  b.block(VCOL, CONCRETE, -5.2, 5.2, -0.8, pt, -3.4, 3.4, 0.85);
  b.block(VCOL, wall, -4.8, 4.8, pt, top, -3.2, 0.6, 0.85);
  b.block(VCOL, 0x2f62a8, -4.82, 4.82, pt, pt + 0.6, -3.22, 0.62);
  b.block(VCOL, WHITE, -5.0, 5.0, top, top + 0.2, -3.4, 2.4);
  for (const x of [-4.6, -1.6, 1.6, 4.6]) b.block(VCOL, wall, x - 0.15, x + 0.15, pt, top, 2.0, 2.3);
  b.block(VCOL, wall, -5.0, 5.0, top + 0.2, top + 0.7, 2.15, 2.4);
  b.block(VCOL, 0x2f62a8, -1.6, 1.6, top + 0.25, top + 0.65, 2.4, 2.42);
  door(b, 0, pt, 0.6, 1.0, 2.1, 0x2b4a7a);
  for (const x of [-3.0, 3.0]) window(b, x, pt + 1.5, 0.6, 1.2, 1.0, DARK);
  b.block(VCOL, DARK, -4.2, -2.4, pt + 1.0, pt + 2.0, 0.6, 0.64);
  b.block(VCOL, 0x2a5a3a, -4.1, -2.5, pt + 1.05, pt + 1.95, 0.64, 0.66);
  // Flag pole on a stepped base.
  b.block(VCOL, WHITE, 3.4, 4.6, -0.8, pt + 0.4, 2.6, 3.3);
  b.rod(VCOL, STEEL, [4.0, pt + 0.4, 2.95], [4.0, pt + 6.6, 2.95], 0.04, 6);
}

/** Zilla Parishad primary school: long classroom block, blue-yellow paint, verandah and compound gate. */
function zpSchool(b: Builder): void {
  const pt = 0.45, eave = pt + 3.0;
  b.block(VCOL, CONCRETE, -9.4, 9.4, -0.8, pt, -4.2, 4.2, 0.85);
  b.block(VCOL, b.color(0xf2d87a, 0.05), -9.0, 9.0, pt, eave, -4.0, 0.8, 0.8);
  b.block(VCOL, 0x2f62a8, -9.02, 9.02, pt, pt + 0.9, -4.02, 0.82);
  roofPlane(b, true, b.pick([0x8f969b, 0xa3302a]), 18.6, 6.6, 0.9, 0, eave + 0.95, -4.4, 0);
  for (let i = 0; i <= 6; i++) b.block(VCOL, 0x2f62a8, -8.8 + i * 2.93 - 0.12, -8.8 + i * 2.93 + 0.12, pt, eave - 0.1, 2.4, 2.64);
  for (const x of [-6, 0, 6]) {
    door(b, x - 1.0, pt, 0.8, 0.9, 2.1, 0x2b4a7a);
    window(b, x + 0.9, pt + 1.5, 0.8, 1.3, 1.0, DARK);
  }
  // Compound wall stubs and a gate frame by the road.
  for (const s of [-1, 1]) b.block(VCOL, WHITE, s * 9.2 - 0.15, s * 9.2 + 0.15, pt, pt + 1.2, -4.0, 4.1);
  for (const x of [-1.4, 1.4]) b.block(VCOL, 0x2f62a8, x - 0.18, x + 0.18, pt, pt + 2.4, 3.9, 4.2);
  b.block(VCOL, 0x2f62a8, -1.6, 1.6, pt + 2.4, pt + 2.9, 3.95, 4.15);
}

/** Gotha: open cattle shed on wooden posts, tin roof, a manger and a stack of kadba (sorghum fodder). */
function gotha(b: Builder): void {
  b.block(VCOL, EARTH, -4.0, 4.0, -0.8, 0.15, -3.0, 3.0, 0.85);
  for (const x of [-3.8, 0, 3.8]) for (const z of [-2.8, 1.2]) b.block(VCOL, WOOD, x - 0.09, x + 0.09, 0.15, z < 0 ? 2.9 : 2.3, z - 0.09, z + 0.09);
  roofPlane(b, true, b.pick(TIN), 8.4, 4.6, 0.7, 0, 3.0, -3.0, 0);
  b.block(VCOL, shade(BRICK, 0.9), -3.6, 3.6, 0.15, 0.7, -2.6, -2.2);
  for (let i = 0; i < 3; i++) b.cyl(VCOL, b.color(STRAW, 0.2), 0.9 - i * 0.2, 2.6, 0.15 + i * 0.6, 0.75 + i * 0.6, 2.2, 8, 0.85);
  b.block(VCOL, b.color(STRAW, 0.15), -3.6, -1.4, 0.15, 1.4, 1.6, 2.8);
  stones(b, 0, 2.4, 3);
}

/** Vihir: open dug well with a basalt parapet and a pulley frame. */
function vihir(b: Builder): void {
  b.cyl(VCOL, BASALT, 2.3, 0, -0.8, 0.85, 0, 16);
  b.cyl(VCOL, 0x0f1a1c, 1.8, 0, 0.85, 0.87, 0, 16);
  b.cyl(VCOL, b.color(STONE, 0.1), 2.35, 0, 0.85, 0.95, 0, 16, 1);
  for (const x of [-1.9, 1.9]) b.block(VCOL, BASALT, x - 0.15, x + 0.15, 0.85, 2.9, -0.15, 0.15);
  b.rod(VCOL, WOOD, [-1.9, 2.8, 0], [1.9, 2.8, 0], 0.07, 6);
  b.cyl(VCOL, DARK, 0.22, 0, 2.62, 2.98, 0, 10);
  b.block(VCOL, STEEL, 2.0, 2.4, 0.0, 0.35, 1.4, 1.8);
}

/** Kanda chaal: raised onion store with slatted bamboo sides and a tin roof. */
function kandaChaal(b: Builder): void {
  b.block(VCOL, PLINTH, -6.8, 6.8, -0.8, 0.6, -2.2, 2.2, 0.85);
  for (let i = 0; i <= 6; i++) for (const z of [-2.0, 2.0]) b.block(VCOL, WOOD, -6.6 + i * 2.2 - 0.08, -6.6 + i * 2.2 + 0.08, 0.6, 3.2, z - 0.08, z + 0.08);
  for (let k = 0; k < 9; k++) {
    const y = 0.9 + k * 0.25;
    for (const z of [-2.0, 2.0]) b.block(VCOL, b.color(BAMBOO, 0.15), -6.6, 6.6, y, y + 0.06, z - 0.03, z + 0.03);
  }
  b.block(VCOL, b.color(0xb07a4a, 0.2), -6.4, 6.4, 0.6, 1.6, -1.8, 1.8);
  b.prism(VCOL, b.color(0xb07a4a, 0.2), -6.4, 6.4, 1.6, 2.4, -1.6, 1.6);
  for (const ry of [0, Math.PI]) roofPlane(b, true, b.pick(TIN), 14.0, 2.5, 0.8, 0, 4.1, 0, ry);
}

export const RURAL_BUILDERS = { ruralHouse, wada, maruti, panchayat, zpSchool, gotha, vihir, kandaChaal };
