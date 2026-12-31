import type { TileName } from "./atlas";
import { Builder, METAL, VCOL, shade, type Paint } from "./builder";
import { door, roofPlane, window } from "./rural";
import { clad, cladBlock } from "./vinchure";

/** Buildings and street furniture shared by the villages around Vinchure. Generic: no shop, temple or school is named. Front faces local +z. */

const WALLS = [0xc9bd92, 0xd3a184, 0x9cb4bf, 0xb0bf98, 0xc4aebf, 0xd8cfba];
const TRIMS = [0x8a2434, 0x2f5d7a, 0x7a4a2a, 0xc8744c, 0x3f6b52];
const DOORS = [0x3a2620, 0x5a4030, 0x2b4a7a];
const TEMPLE_WALLS = [0xe8e2d2, 0xe6cf9a, 0xe2b48a];
const TARPS = [0x2a6fd0, 0xd8b23a, 0x2f8f4a, 0xc8502a];
const PRODUCE = [0xb03a2a, 0x4f8a2e, 0xd88a2a, 0x7a3a5a, 0xd8c23a, 0x9a5a3a];
const HIDES = [0xd8d0c0, 0xb89a74, 0x6a4632, 0x2a2624];
const GENERIC_SIGNS: TileName[] = ["kirana", "medical", "vadaPav", "stdPco"];
const CONCRETE = 0xa8a49c;
const GRANITE = 0x4a4d50;
const STONE = 0x77726a;
const BASALT = 0x3a3733;
const LATERITE = 0x8a4a34;
const EARTH = 0x8a6242;
const WOOD = 0x5a4030;
const DARK = 0x1e1c1b;
const WHITE = 0xe8e4da;
const STEEL = 0x9aa0a4;
const BRASS = 0xb8892e;
const SAFFRON = 0xdc5e10;
const STRAW = 0xb09858;
const LEAF = 0x3f6a26;
const TIN_DARK = 0x4a4e52;
const SCHOOL_YELLOW = 0xe0c468;
const SCHOOL_BLUE = 0x2f62a8;

/** Pipe railing along x between two posts lines, `y` at the deck. */
function railing(b: Builder, paint: Paint, x0: number, x1: number, y: number, z: number): void {
  const posts = Math.max(2, Math.round((x1 - x0) / 1.3));
  for (const h of [0.45, 0.9]) b.block(VCOL, paint, x0, x1, y + h, y + h + 0.05, z - 0.025, z + 0.025);
  for (let i = 0; i <= posts; i++) {
    const x = x0 + ((x1 - x0) * i) / posts;
    b.block(VCOL, paint, x - 0.03, x + 0.03, y, y + 0.95, z - 0.03, z + 0.03);
  }
}

function waterDrum(b: Builder, x: number, y: number, z: number): void {
  b.cyl(VCOL, b.pick([0x1a1a1a, 0x1a1a1a, WHITE]), 0.52, x, y, y + 1.1, z, 10, 0.94);
}

/** Newer RCC house: tiled porch front, granite steps, slab bands and a railed terrace; nearly half have an upper floor with a balcony. */
function pakkaGhar(b: Builder): void {
  const hw = b.range(3.8, 4.2), zB = -3.6, zF = 1.5, porch = 3.2, pt = 0.45, storey = 3.0;
  const wall = b.color(b.pick(WALLS), 0.08);
  const trim = b.pick(TRIMS);
  const storeys = b.chance(0.45) ? 2 : 1;
  const top = pt + storeys * storey;
  b.block(VCOL, GRANITE, -hw - 0.1, hw + 0.1, -0.8, pt, zB - 0.1, porch + 0.1, 0.85);
  for (let i = 0; i < 2; i++) b.block(VCOL, GRANITE, -0.9, 0.9, -0.8, pt - 0.15 * (i + 1), porch + 0.1, porch + 0.4 + i * 0.3);
  b.block(VCOL, wall, -hw, hw, pt, top, zB, zF, 0.85);
  const isTiled = b.chance(0.55);
  if (isTiled) clad(b, "mosaic", 0, pt, zF, 2 * hw, 2.7, 0, 1.4);
  else b.block(VCOL, trim, -hw - 0.02, hw + 0.02, pt, pt + 0.6, zB - 0.02, zF + 0.02);

  const doorX = b.pick([-1.2, 1.2]);
  for (let s = 0; s < storeys; s++) {
    const y = pt + s * storey;
    door(b, doorX, y, zF + 0.02, 1.0, 2.1, b.pick(DOORS));
    window(b, -doorX * 1.4, y + 1.5, zF + 0.02, 1.2, 1.1, DARK);
    for (const side of [-1, 1]) window(b, side * hw, y + 1.5, -1.0, 1.0, 1.0, trim, (side * Math.PI) / 2);
    window(b, 0, y + 1.5, zB, 1.0, 1.0, trim, Math.PI);
    // Slab band; the porch roof doubles as the balcony above it.
    const front = s === 0 || b.chance(0.5) ? porch + 0.15 : zF + 0.4;
    b.block(VCOL, WHITE, -hw - 0.15, hw + 0.15, y + storey - 0.14, y + storey + 0.08, zB - 0.15, front);
    b.block(VCOL, trim, -hw - 0.17, hw + 0.17, y + storey - 0.04, y + storey + 0.02, front - 0.02, front + 0.02);
  }
  for (const x of [-hw + 0.3, hw - 0.3]) {
    b.block(VCOL, wall, x - 0.17, x + 0.17, pt, pt + storey - 0.14, porch - 0.35, porch - 0.01);
    b.block(VCOL, trim, x - 0.2, x + 0.2, pt, pt + 0.8, porch - 0.38, porch + 0.02);
  }
  const rail = b.pick([DARK, STEEL, STEEL]);
  if (storeys === 2) railing(b, rail, -hw, hw, pt + storey + 0.08, porch);

  const deck = top + 0.08;
  if (b.chance(0.6)) railing(b, rail, -hw, hw, deck, zF);
  else b.block(VCOL, wall, -hw, hw, deck, deck + 0.75, zF - 0.15, zF);
  b.block(VCOL, wall, -hw, hw, deck, deck + 0.75, zB, zB + 0.15);
  for (const s of [-1, 1]) b.block(VCOL, wall, s > 0 ? hw - 0.15 : -hw, s > 0 ? hw : -hw + 0.15, deck, deck + 0.75, zB, zF);
  if (b.chance(0.5)) {
    // Stair head, with the tank on its roof.
    const x0 = b.pick([-hw + 0.1, hw - 2.5]);
    b.block(VCOL, wall, x0, x0 + 2.4, deck, deck + 2.0, zB + 0.1, zB + 2.3);
    b.block(VCOL, trim, x0 - 0.1, x0 + 2.5, deck + 2.0, deck + 2.12, zB, zB + 2.4);
  } else waterDrum(b, b.pick([-hw + 1, hw - 1]), deck, zB + 1);
}

/** Roadside shop with a tin awning; some shutters are down. */
function dukan(b: Builder): void {
  const hw = 2.5, zB = -2.6, zF = 1.2, pt = 0.3, top = pt + 3.0;
  const wall = b.color(b.pick(WALLS), 0.08);
  b.block(VCOL, CONCRETE, -hw - 0.1, hw + 0.1, -0.8, pt, zB - 0.1, 2.6, 0.85);
  b.block(VCOL, wall, -hw, hw, pt, top, zB, zF, 0.8);
  b.block(VCOL, WHITE, -hw - 0.1, hw + 0.1, top, top + 0.14, zB - 0.1, zF + 0.3);
  shopFront(b, 0, pt, zF, 2 * hw - 0.5, 0.3);
  roofPlane(b, true, b.pick([TIN_DARK, 0x767c80, 0x8a5a44]), 2 * hw + 0.3, 1.7, 0.35, 0, pt + 2.45, zF);
  for (const x of [-hw, hw]) b.cyl(VCOL, STEEL, 0.035, x, pt, pt + 2.1, zF + 1.45, 5);
  b.quad(b.pick(GENERIC_SIGNS), 2 * hw - 0.4, 0.62, 0, top - 0.16, zF + 0.06);
  if (b.chance(0.5)) b.block(VCOL, WOOD, -2.2, -0.7, pt + 0.38, pt + 0.45, 1.9, 2.25);
}

/** Open counter with goods, or a rolled-down shutter. */
function shopFront(b: Builder, x: number, y: number, z: number, width: number, shutChance: number): void {
  b.block(VCOL, DARK, x - width / 2 - 0.08, x + width / 2 + 0.08, y, y + 2.25, z, z + 0.03);
  if (b.chance(shutChance)) {
    const paint = b.pick([STEEL, 0x4f7a5a, 0x3a5f8a]);
    for (let i = 0; i < 8; i++) b.block(METAL, shade(paint, i % 2 ? 0.88 : 1), x - width / 2, x + width / 2, y + i * 0.27, y + (i + 1) * 0.27, z + 0.03, z + 0.07);
    return;
  }
  b.quad("shopInside", width, 2.15, x, y + 1.1, z + 0.04);
  b.block(VCOL, b.pick([WOOD, 0xb4b0a4, 0x3a5f8a]), x - width / 2 + 0.1, x + width * 0.15, y, y + 0.9, z + 0.1, z + 0.6);
  for (let i = 0; i < 3; i++) b.box(VCOL, b.pick(PRODUCE), 0.45, 0.28, 0.36, x + width * 0.25 + (i % 2) * 0.48, y + 0.14 + Math.floor(i / 2) * 0.29, z + 0.5);
}

/** Bazaar building: two shops on the street, the family's floor and balcony above. */
function dukanMajli(b: Builder): void {
  const hw = 4.1, zB = -3.6, zF = 1.6, pt = 0.35, floor = pt + 3.2, top = floor + 2.9;
  const wall = b.color(b.pick(WALLS), 0.08);
  const trim = b.pick(TRIMS);
  b.block(VCOL, CONCRETE, -hw - 0.1, hw + 0.1, -0.8, pt, zB - 0.1, 3.0, 0.85);
  b.block(VCOL, wall, -hw, hw, pt, top, zB, zF, 0.82);
  const signs = b.chance(0.5) ? [0, 1] : [2, 0];
  for (const [k, x] of [-2.05, 2.05].entries()) {
    shopFront(b, x, pt, zF, 3.5, 0.35);
    b.quad(GENERIC_SIGNS[signs[k]], 3.6, 0.6, x, pt + 2.68, zF + 0.1);
  }
  b.block(VCOL, trim, -0.2, 0.2, pt, floor, zF, zF + 0.18);
  b.block(VCOL, WHITE, -hw - 0.1, hw + 0.1, floor - 0.14, floor + 0.08, zB - 0.1, zF + 1.2);
  railing(b, b.pick([DARK, STEEL, 0x2a5fb0]), -hw, hw, floor + 0.08, zF + 1.1);
  door(b, 0, floor + 0.08, zF, 0.95, 2.0, b.pick(DOORS));
  for (const x of [-2.4, 2.4]) window(b, x, floor + 1.5, zF, 1.3, 1.1, trim);
  for (const s of [-1, 1]) for (const y of [pt, floor]) window(b, s * hw, y + 1.5, -1.0, 1.0, 1.0, trim, (s * Math.PI) / 2);
  b.block(VCOL, WHITE, -hw - 0.12, hw + 0.12, top - 0.06, top + 0.12, zB - 0.12, zF + 0.5);
  b.block(VCOL, trim, -hw, hw, top + 0.12, top + 0.7, zF + 0.3, zF + 0.45);
  waterDrum(b, b.pick([-2.6, 2.6]), top + 0.12, zB + 1.2);
}

/** Tarpaulin market stall on bamboo poles over heaps of vegetables. */
function bhajiStall(b: Builder): void {
  const tarp = b.pick(TARPS);
  for (const x of [-1.5, 1.5]) for (const z of [-1.1, 1.1]) b.rod(VCOL, WOOD, [x, -0.4, z], [x, z > 0 ? 1.95 : 2.3, z], 0.035, 5);
  b.push(0, 2.34, -1.3, 0, Math.atan2(0.4, 2.6));
  b.box(VCOL, tarp, 3.4, 0.03, 2.65, 0, 0, 1.32);
  b.pop();
  b.block(VCOL, WOOD, -1.4, 1.4, 0, 0.5, -0.4, 0.8, 0.8);
  for (let i = 0; i < 6; i++) b.ball(VCOL, b.color(b.pick(PRODUCE), 0.2), 0.27, -1.1 + (i % 3) * 1.1, 0.55, i < 3 ? 0.45 : -0.05, 0.6);
}

/** Village temple with a pillared hall. The seed picks a curved shikhara, a stepped one, or a dome. */
function gaonMandir(b: Builder): void {
  const pt = 0.7;
  const body = b.color(b.pick(TEMPLE_WALLS), 0.05);
  const accent = b.pick([SAFFRON, 0xb0402a, 0xc8902a]);
  b.block(VCOL, STONE, -3.7, 3.7, -0.8, pt, -5.4, 4.6, 0.85);
  for (let i = 0; i < 3; i++) b.block(VCOL, STONE, -1.3, 1.3, -0.8, (pt * (3 - i)) / 4, 4.6, 4.6 + 0.28 * (i + 1));

  // Sanctum and tower.
  const cz = -3.4, wallTop = pt + 3.2;
  b.block(VCOL, body, -1.8, 1.8, pt, wallTop, cz - 1.8, cz + 1.8, 0.85);
  b.block(VCOL, accent, -1.85, 1.85, wallTop - 0.35, wallTop, cz - 1.85, cz + 1.85);
  b.block(VCOL, DARK, -0.5, 0.5, pt, pt + 1.95, cz + 1.8, cz + 1.84);
  let y = wallTop;
  const style = b.pick(["curved", "stepped", "dome"]);
  if (style === "dome") {
    b.cyl(VCOL, body, 1.6, 0, y, y + 0.7, cz, 12);
    b.ball(VCOL, accent, 1.6, 0, y + 0.8, cz, 0.95);
    y += 2.3;
  } else {
    const tiers = style === "curved" ? 7 : 4;
    const rise = style === "curved" ? 0.62 : 1.0;
    for (let i = 0; i < tiers; i++) {
      const half = 1.75 * Math.sqrt(1 - (i / tiers) ** (style === "curved" ? 1.7 : 1.0)) + 0.15;
      const next = 1.75 * Math.sqrt(1 - ((i + 1) / tiers) ** (style === "curved" ? 1.7 : 1.0)) + 0.15;
      b.cyl(VCOL, i % 2 ? accent : body, half * Math.SQRT2, 0, y, y + rise, cz, 4, (style === "curved" ? next : half - 0.12) / half, Math.PI / 4);
      y += rise;
    }
  }
  b.ball(VCOL, BRASS, 0.2, 0, y + 0.15, cz, 1.3);
  b.rod(VCOL, WOOD, [0.25, y - 0.2, cz], [0.25, y + 1.7, cz], 0.03, 4);
  b.pennant(SAFFRON, 0.25, y + 1.35, cz, 1.0, 0.65);

  // Open hall: six pillars, flat roof, board over the entrance.
  for (const x of [-2.9, 2.9]) for (const z of [-1.0, 1.5, 4.0]) {
    b.block(VCOL, body, x - 0.16, x + 0.16, pt, pt + 2.7, z - 0.16, z + 0.16);
    b.block(VCOL, accent, x - 0.22, x + 0.22, pt, pt + 0.35, z - 0.22, z + 0.22);
  }
  b.block(VCOL, body, -3.4, 3.4, pt + 2.7, pt + 2.95, cz + 1.8, 4.4);
  b.block(VCOL, accent, -3.43, 3.43, pt + 2.95, pt + 3.08, cz + 1.8, 4.43);
  b.block(VCOL, accent, -1.4, 1.4, pt + 3.0, pt + 3.8, 4.2, 4.36);
  b.quad("mandirBoard", 2.6, 0.7, 0, pt + 3.4, 4.37);
  b.rod(VCOL, DARK, [0, pt + 2.7, 3.4], [0, pt + 2.4, 3.4], 0.012, 3);
  b.cyl(VCOL, BRASS, 0.15, 0, pt + 2.05, pt + 2.4, 3.4, 8, 0.45);
}

/** Primary school: classrooms along the back, a walled playground, flag pole and a painted gate arch. */
function shala(b: Builder): void {
  const pt = 0.4, eave = pt + 3.0;
  b.block(VCOL, CONCRETE, -8.6, 8.6, -0.8, pt, -6.6, -0.4, 0.85);
  b.block(VCOL, b.color(SCHOOL_YELLOW, 0.05), -8.4, 8.4, pt, eave, -6.4, -2.0, 0.85);
  b.block(VCOL, SCHOOL_BLUE, -8.42, 8.42, pt, pt + 0.9, -6.42, -1.98);
  roofPlane(b, true, b.pick([0x8f969b, 0x8a3a2a]), 17.6, 6.6, 0.9, 0, eave + 0.95, -6.7);
  for (let i = 0; i <= 6; i++) b.block(VCOL, SCHOOL_BLUE, -8.2 + i * 2.73 - 0.1, -8.2 + i * 2.73 + 0.1, pt, eave - 0.05, -0.75, -0.55);
  for (const x of [-5.6, 0, 5.6]) {
    door(b, x - 1.1, pt, -2.0, 0.95, 2.1, 0x2b4a7a);
    window(b, x + 0.9, pt + 1.5, -2.0, 1.4, 1.0, DARK);
  }
  // Compound wall and gate.
  const wallZ = 6.3;
  for (const s of [-1, 1]) {
    b.block(VCOL, WHITE, s > 0 ? 1.7 : -9.2, s > 0 ? 9.2 : -1.7, -0.8, 1.1, wallZ, wallZ + 0.2, 0.8);
    b.block(VCOL, WHITE, s > 0 ? 9.0 : -9.2, s > 0 ? 9.2 : -9.0, -0.8, 1.1, -0.4, wallZ, 0.8);
    b.block(VCOL, SCHOOL_BLUE, s * 1.7 - 0.22, s * 1.7 + 0.22, -0.5, 2.7, wallZ - 0.1, wallZ + 0.3);
  }
  b.block(VCOL, SCHOOL_BLUE, -1.95, 1.95, 2.7, 3.5, wallZ - 0.05, wallZ + 0.25);
  b.quad("shalaBoard", 3.6, 0.7, 0, 3.1, wallZ + 0.26);
  b.block(VCOL, WHITE, -5.6, -4.4, -0.5, 0.45, 2.4, 3.6);
  b.rod(VCOL, STEEL, [-5, 0.45, 3], [-5, 6.4, 3], 0.04, 6);
}

/** Paar: the stone platform round the village's old pipal, where people sit. */
function paar(b: Builder): void {
  b.cyl(VCOL, STONE, 2.7, 0, -0.8, 0.65, 0, 10);
  b.cyl(VCOL, shade(STONE, 1.15), 2.85, 0, 0.65, 0.77, 0, 10);
  b.cyl(VCOL, 0x5c4a3a, 0.62, 0, 0.7, 3.6, 0, 8, 0.65);
  for (let i = 0; i < 4; i++) {
    const a = i * 1.57 + 0.4;
    b.rod(VCOL, 0x5c4a3a, [0, 2.9, 0], [Math.cos(a) * 1.9, 4.9, Math.sin(a) * 1.9], 0.2, 5, 0.6);
    b.ball(VCOL, b.color(LEAF, 0.3), b.range(1.8, 2.2), Math.cos(a) * 1.7, 5.4 + (i % 2) * 0.6, Math.sin(a) * 1.7, 0.75);
  }
  b.ball(VCOL, b.color(LEAF, 0.2), 2.3, 0, 6.8, 0, 0.75);
  b.block(VCOL, SAFFRON, -0.22, 0.22, 0.77, 1.3, 1.5, 1.9);
}

/** Electric pole; `wire` leads to the previous pole of its line. */
function vijKhamb(b: Builder): void {
  b.cyl(VCOL, 0x8c8a84, 0.15, 0, -0.8, 8.3, 0, 6, 0.65);
  const wire = b.wire;
  const along = wire ? Math.atan2(wire[0], wire[2]) : 0;
  const [ax, az] = [Math.cos(along), -Math.sin(along)];
  b.box(VCOL, TIN_DARK, 1.5, 0.1, 0.1, 0, 7.8, 0, along);
  for (const s of [-0.65, 0, 0.65]) {
    const [x, z] = [ax * s, az * s];
    b.cyl(VCOL, WHITE, 0.05, x, 7.85, 8.02, z, 5);
    if (!wire) continue;
    const mid: [number, number, number] = [x + wire[0] / 2, 8 + wire[1] / 2 - 0.55, z + wire[2] / 2];
    b.rod(VCOL, DARK, [x, 8, z], mid, 0.014, 3);
    b.rod(VCOL, DARK, mid, [x + wire[0], 8 + wire[1], z + wire[2]], 0.014, 3);
  }
}

/** Zebu cattle tethered round a heap of fodder. */
function gurandhor(b: Builder): void {
  b.cyl(VCOL, b.color(STRAW, 0.2), 0.8, 0, -0.1, 0.5, 0, 8, 0.4);
  const count = 2 + Math.floor(b.rand() * 2);
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + b.range(0, 0.7);
    const hide = b.color(b.pick(HIDES), 0.15);
    const isLying = b.chance(0.35);
    const lift = isLying ? -0.62 : 0;
    // Local +z is the animal's nose, turned to the fodder.
    b.push(Math.sin(a) * 1.9, lift, Math.cos(a) * 1.9, a + Math.PI);
    b.box(VCOL, hide, 0.6, 0.66, 1.5, 0, 1.02, -0.1);
    b.ball(VCOL, hide, 0.27, 0, 1.42, 0.42, 0.9);
    b.box(VCOL, hide, 0.26, 0.34, 0.7, 0, 1.12, 0.85, 0, 0.55);
    b.box(VCOL, hide, 0.28, 0.3, 0.5, 0, 0.98, 1.2, 0, 0.5);
    for (const s of [-1, 1]) {
      b.rod(VCOL, DARK, [s * 0.12, 1.12, 1.05], [s * 0.26, 1.48, 0.98], 0.035, 4, 0.4);
      if (!isLying) for (const z of [-0.7, 0.5]) b.block(VCOL, shade(hide, 0.85), s * 0.2 - 0.07, s * 0.2 + 0.07, 0, 0.75, z - 0.08, z + 0.08);
    }
    b.rod(VCOL, shade(hide, 0.6), [0, 1.25, -0.86], [0, 0.55, -0.95], 0.03, 4);
    b.pop();
  }
}

/** Dry-stone retaining wall along the lower edge of a terrace. */
function dagadiBandh(b: Builder): void {
  cladBlock(b, "rubble", LATERITE, -4.5, 4.5, -2.4, 0.55, -0.25, 0.25, 1.4);
}

/** Hand pump on a wet concrete apron, brass and steel pots waiting. */
function hatpump(b: Builder): void {
  b.cyl(VCOL, CONCRETE, 1.05, 0, -0.5, 0.14, 0, 10);
  b.cyl(VCOL, 0x2f6b8a, 0.09, 0, 0.14, 1.15, 0, 8);
  b.block(VCOL, 0x2f6b8a, -0.13, 0.13, 1.1, 1.42, -0.16, 0.16);
  b.rod(VCOL, 0x2f6b8a, [0, 1.32, -0.1], [0, 0.85, -0.95], 0.03, 5);
  b.rod(VCOL, 0x2f6b8a, [0, 0.95, 0.05], [0, 0.85, 0.4], 0.04, 5);
  for (const [x, paint] of [[-0.6, BRASS], [0.55, STEEL]] as const) b.ball(VCOL, paint, 0.2, x, 0.32, 0.45, 0.95);
}

/** Kadba: a thatched stack of sorghum stalks. */
function kadbaGanji(b: Builder): void {
  b.cyl(VCOL, b.color(STRAW, 0.2), 1.5, 0, -0.3, 1.7, 0, 9, 1.12);
  b.cyl(VCOL, b.color(shade(STRAW, 0.85).getHex(), 0.2), 1.85, 0, 1.6, 3.2, 0, 9, 0.12);
  b.rod(VCOL, WOOD, [0, 2.9, 0], [0, 3.5, 0], 0.04, 4);
}

/** Bullock cart resting on its yoke. */
function bailgadi(b: Builder): void {
  for (const s of [-1, 1]) {
    b.rod(VCOL, WOOD, [s * 0.8, 0.65, -0.4], [s * 0.92, 0.65, -0.4], 0.65, 12);
    b.rod(VCOL, shade(WOOD, 0.6), [s * 0.79, 0.65, -0.4], [s * 0.94, 0.65, -0.4], 0.16, 8);
  }
  b.push(0, 0.78, -0.4, 0, 0.13);
  b.box(VCOL, b.color(0x7a5a3a, 0.15), 1.4, 0.08, 2.4, 0, 0, 0);
  for (const s of [-1, 1]) {
    b.box(VCOL, WOOD, 0.05, 0.06, 2.4, s * 0.68, 0.45, 0);
    for (let i = 0; i < 5; i++) b.box(VCOL, WOOD, 0.04, 0.45, 0.04, s * 0.68, 0.22, -1.1 + i * 0.55);
  }
  b.box(VCOL, b.color(STRAW, 0.2), 1.2, 0.35, 1.7, 0, 0.2, -0.2);
  for (const s of [-1, 1]) b.rod(VCOL, WOOD, [s * 0.5, 0, 1.1], [0, -0.12, 2.5], 0.05, 5);
  b.pop();
  b.rod(VCOL, WOOD, [-0.75, 0.35, 2.05], [0.75, 0.35, 2.05], 0.06, 6);
}

/** Village name board on two posts; `label` is its atlas tile. */
function gavFalak(b: Builder): void {
  for (const x of [-0.95, 0.95]) b.cyl(VCOL, STEEL, 0.05, x, -0.8, 3.3, -0.05, 6);
  b.block(VCOL, 0x5f6a70, -1.3, 1.3, 2.0, 3.3, -0.04, 0.02);
  if (b.label) b.quad(b.label, 2.6, 1.3, 0, 2.65, 0.03);
}

/** Mud-floored threshing yard edge: low earthen bench by a tulsi pedestal, for the middle of a farmstead. */
function tulsi(b: Builder): void {
  b.block(VCOL, EARTH, -0.8, 0.8, -0.5, 0.15, -0.8, 0.8, 0.9);
  b.block(VCOL, b.pick([WHITE, SAFFRON, 0x4a8a5a]), -0.3, 0.3, 0.15, 1.0, -0.3, 0.3, 0.85);
  b.block(VCOL, BASALT, -0.36, 0.36, 1.0, 1.08, -0.36, 0.36);
  b.ball(VCOL, LEAF, 0.32, 0, 1.35, 0, 0.95);
}

export const VILLAGE_BUILDERS = {
  pakkaGhar, dukan, dukanMajli, bhajiStall, gaonMandir, shala, paar, vijKhamb, gurandhor, dagadiBandh, hatpump, kadbaGanji, bailgadi, gavFalak, tulsi,
};
