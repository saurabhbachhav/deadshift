import type { TileName } from "./atlas";
import { Builder, METAL, VCOL, shade, type Paint } from "./builder";
import { door, roofPlane, window } from "./rural";

/** Vinchure's own buildings, modelled on the village photos (docs/vinchure/photos/PHOTO-INDEX.md). Front faces local +z. */

const OLD_TILE = [0x4e2c20, 0x63331f, 0x7c3620, 0x42291f];
const MUD_WALL = [0xa88a5e, 0x986e46, 0xb9ae92, 0xc2bdae, 0xae8068];
const PLASTER = [0x706e69, 0x827c70, 0x938b7b];
const CLOTH = [0xe2682a, 0xb03a4a, 0x3a5fa8, 0xe8e2d2, 0xd8b23a];
const TARP_BLUE = 0x2a6fd0;
const LATERITE = 0x8a4a34;
const PLINTH = 0x6f5a48;
const EARTH = 0x8a6242;
const WOOD = 0x5a4030;
const DARK = 0x1e1c1b;
const CREAM = 0xc4b684;
const SALMON = 0xd9825a;
const MAROON = 0x8a2434;
const COLUMN = 0x6b3f33;
const GRANITE = 0x3f4246;
const SAFFRON = 0xdc4e08;
const ORANGE = 0xd2622a;
const MESH_GREEN = 0x0f6b4e;
const GOLD = 0xa87420;
const STONE = 0x77726a;
const STEP_TILE = 0x7a4030;
const STRAW = 0xa08a5a;
const TIN_DARK = 0x4a4e52;
const TIN_GREY = 0x767c80;
const TIN_GREEN = 0x4a8874;

/** Covers a wall face with repeats of a square texture tile; (x, y0) is the face's bottom centre. */
export function clad(b: Builder, tile: TileName, x: number, y0: number, z: number, width: number, height: number, ry = 0, tileSize = 1.6): void {
  const columns = Math.max(1, Math.round(width / tileSize));
  const rows = Math.max(1, Math.round(height / tileSize));
  b.push(x, y0, z, ry);
  for (let i = 0; i < columns; i++)
    for (let j = 0; j < rows; j++) b.quad(tile, width / columns, height / rows, ((i + 0.5) / columns - 0.5) * width, ((j + 0.5) / rows) * height, 0.012);
  b.pop();
}

/** Solid box with all four sides clad in one texture tile. */
export function cladBlock(b: Builder, tile: TileName, paint: Paint, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, tileSize = 1.6): void {
  b.block(VCOL, paint, x0, x1, y0, y1, z0, z1, 0.8);
  const [cx, cz] = [(x0 + x1) / 2, (z0 + z1) / 2];
  clad(b, tile, cx, y0, z1, x1 - x0, y1 - y0, 0, tileSize);
  clad(b, tile, cx, y0, z0, x1 - x0, y1 - y0, Math.PI, tileSize);
  clad(b, tile, x1, y0, cz, z1 - z0, y1 - y0, Math.PI / 2, tileSize);
  clad(b, tile, x0, y0, cz, z1 - z0, y1 - y0, -Math.PI / 2, tileSize);
}

/** Low hipped roof of weathered country tiles, ridge along x, eaves at half extents hw × hd. */
function hipRoof(b: Builder, tile: number, hw: number, hd: number, eave: number, rise: number): void {
  const ridge = 2 * (hw - hd);
  const length = Math.hypot(hd, rise);
  const rows = Math.round(length / 0.36);
  const step = length / rows;
  for (const [ry, x, top, base] of [[0, 0, ridge, 2 * hw], [Math.PI, 0, ridge, 2 * hw], [Math.PI / 2, ridge / 2, 0, 2 * hd], [-Math.PI / 2, -ridge / 2, 0, 2 * hd]] as const) {
    b.push(x, eave + rise, 0, ry, Math.atan2(rise, hd));
    for (let i = 0; i < rows; i++) b.box(VCOL, b.color(tile, 0.3), top + (base - top) * ((i + 1) / rows), 0.07, step * 1.2, 0, 0.03, (i + 0.5) * step, 0, -0.12);
    b.pop();
  }
  const cap = shade(tile, 0.75);
  b.rod(VCOL, cap, [-ridge / 2 - 0.1, eave + rise + 0.05, 0], [ridge / 2 + 0.1, eave + rise + 0.05, 0], 0.12, 5);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.rod(VCOL, cap, [(sx * ridge) / 2, eave + rise + 0.05, 0], [sx * hw, eave + 0.05, sz * hd], 0.1, 5);
}

/** Old village house: low mud or lime walls under a wide hipped tile roof, open osari (verandah) in front. */
function gavGhar(b: Builder): void {
  const hw = b.range(3.5, 3.9);
  const zB = -2.9, zF = 1.3, pt = 0.4, eave = pt + 2.15;
  const wall = b.color(b.pick(MUD_WALL), 0.1);
  b.block(VCOL, PLINTH, -hw - 0.2, hw + 0.2, -0.8, pt, zB - 0.2, 3.2, 0.8);
  b.block(VCOL, EARTH, -hw, hw, pt, pt + 0.02, zF, 3.1);
  b.block(VCOL, wall, -hw, hw, pt, eave + 0.35, zB, zF, 0.72);
  b.block(VCOL, shade(wall, 0.6), -hw - 0.02, hw + 0.02, pt, pt + 0.5, zB - 0.02, zF + 0.02);
  hipRoof(b, b.pick(OLD_TILE), hw + 0.9, 3.9, eave - 0.1, 2.1);
  for (let i = 0; i < 4; i++) {
    const x = -hw + 0.15 + (i * (2 * hw - 0.3)) / 3;
    b.block(VCOL, WOOD, x - 0.08, x + 0.08, pt, eave + 0.15, 2.95, 3.1);
  }
  const doorX = b.pick([-0.9, 0.9]);
  door(b, doorX, pt, zF, 0.95, 1.95, b.pick([WOOD, 0x2f6b5a, 0x2b4a7a]));
  window(b, -doorX * 1.9, pt + 1.35, zF, 0.75, 0.8, WOOD);
  for (const s of [-1, 1]) window(b, s * hw, pt + 1.35, -0.8, 0.7, 0.75, WOOD, (s * Math.PI) / 2);
  // Plastic sheet over a leaking corner of the roof.
  if (b.chance(0.25)) {
    b.push(b.pick([-1.5, 1.5]), eave + 0.95, 2.2, 0, Math.atan2(2.1, 3.9));
    b.box(VCOL, TARP_BLUE, 2.2, 0.03, 2.0, 0, 0.14, 0);
    b.pop();
  }
  if (b.chance(0.5)) b.block(VCOL, b.color(WOOD, 0.3), -hw + 0.2, -hw + 1.6, pt, pt + 0.7, 2.2, 2.8);
}

/** Red laterite-block house behind a dry-stone compound wall; some have a half upper floor or a green sheet roof. */
function chiraHouse(b: Builder): void {
  const hw = 3.3, zB = -4.1, zF = 0.4, pt = 0.4, eave = pt + 2.8;
  const isGreenSheet = b.chance(0.25);
  const roof = isGreenSheet ? TIN_GREEN : b.pick(OLD_TILE);
  b.block(VCOL, PLINTH, -hw - 0.15, hw + 0.15, -0.8, pt, zB - 0.15, 2.3, 0.8);
  cladBlock(b, "laterite", LATERITE, -hw, hw, pt, eave, zB, zF);

  const gable = (x0: number, x1: number, z0: number, z1: number, y: number, rise: number) => {
    b.prism(VCOL, LATERITE, x0, x1, y, y + rise, z0, z1);
    const run = (z1 - z0) / 2 + 0.45;
    for (const ry of [0, Math.PI]) roofPlane(b, isGreenSheet, roof, x1 - x0 + 0.8, run, (run * rise) / ((z1 - z0) / 2), (x0 + x1) / 2, y + rise + 0.05, (z0 + z1) / 2, ry);
  };
  if (b.chance(0.45)) {
    const side = b.pick([-1, 1]);
    const [x0, x1] = side > 0 ? [-0.4, hw] : [-hw, 0.4];
    cladBlock(b, "laterite", LATERITE, x0, x1, eave, eave + 2.1, zB, zF);
    gable(x0, x1, zB, zF, eave + 2.1, 1.1);
    window(b, (x0 + x1) / 2, eave + 1.1, zF, 1.0, 0.9, WOOD);
    roofPlane(b, isGreenSheet, roof, hw + 0.3, zF - zB + 0.4, 0.9, side > 0 ? (-hw - 0.4) / 2 : (hw + 0.4) / 2, eave + 0.95, zB - 0.2);
  } else gable(-hw, hw, zB, zF, eave, 1.35);

  // Tin lean-to over the front step.
  roofPlane(b, true, TIN_GREY, 2 * hw + 0.3, 2.1, 0.5, 0, eave - 0.2, zF);
  for (const x of [-hw + 0.1, hw - 0.1]) b.block(VCOL, WOOD, x - 0.07, x + 0.07, pt, eave - 0.65, 2.0, 2.14);
  door(b, 0, pt, zF + 0.02, 0.95, 2.0, WOOD);
  for (const x of [-2.1, 2.1]) window(b, x, pt + 1.4, zF + 0.02, 0.9, 0.95, 0x2b4a7a);
  window(b, 0, pt + 1.4, zB - 0.02, 0.8, 0.9, 0x2b4a7a, Math.PI);

  const wallTop = b.range(0.8, 1.05);
  for (const s of [-1, 1]) cladBlock(b, "rubble", LATERITE, s > 0 ? 1.1 : -4.7, s > 0 ? 4.7 : -1.1, -0.8, wallTop, 3.8, 4.3);
  // Cut blocks stacked by the gate, waiting for the next room.
  if (b.chance(0.5)) for (let i = 0; i < 6; i++) b.box(VCOL, b.color(LATERITE, 0.25), 0.55, 0.28, 0.32, 3.6 + (i % 2) * 0.58, 0.14 + Math.floor(i / 2) * 0.29, 3.2);
}

/** Long grey-plastered house under a corrugated sheet, washing on the verandah line. */
function patraHouse(b: Builder): void {
  const hw = 4.3, zB = -2.7, zF = 0.6, pt = 0.45, eave = pt + 2.4;
  const wall = b.color(b.pick(PLASTER), 0.1);
  b.block(VCOL, PLINTH, -hw - 0.15, hw + 0.15, -0.8, pt, zB - 0.15, 2.6, 0.8);
  b.block(VCOL, wall, -hw, hw, pt, eave + 0.3, zB, zF, 0.65);
  b.prism(VCOL, wall, -hw, hw, eave + 0.3, eave + 0.9, zB, zF);
  const sheet = b.pick([TIN_GREY, 0x77726c, 0x8a5a44]);
  roofPlane(b, true, sheet, 2 * hw + 0.6, 3.9, 0.95, 0, eave + 1.0, -1.05);
  roofPlane(b, true, sheet, 2 * hw + 0.6, 2.0, 0.75, 0, eave + 1.0, -1.05, Math.PI);
  for (let i = 0; i < 4; i++) {
    const x = -hw + 0.15 + (i * (2 * hw - 0.3)) / 3;
    b.block(VCOL, WOOD, x - 0.06, x + 0.06, pt, eave + 0.1, 2.35, 2.48);
  }
  for (const s of [-1, 1]) b.block(VCOL, shade(wall, 0.85), s > 0 ? 0.7 : -hw, s > 0 ? hw : -0.7, pt, pt + 0.65, 2.3, 2.5, 0.75);
  door(b, 0, pt, zF, 0.95, 2.0, b.pick([0x33363a, WOOD, 0x2f6b5a]));
  for (const x of [-2.6, 2.6]) window(b, x, pt + 1.4, zF, 0.9, 0.9, DARK);
  window(b, 0, pt + 1.4, zB, 0.8, 0.8, DARK, Math.PI);
  b.rod(VCOL, DARK, [-hw + 0.2, eave - 0.2, 2.1], [hw - 0.2, eave - 0.2, 2.1], 0.012, 3);
  for (let i = 0; i < 4; i++) {
    const x = -hw + 0.8 + i * 1.1 + b.range(0, 0.5);
    const drop = b.range(0.5, 0.95);
    b.block(VCOL, b.pick(CLOTH), x, x + b.range(0.45, 0.8), eave - 0.2 - drop, eave - 0.2, 2.09, 2.11);
  }
  b.cyl(VCOL, 0x2a5fb0, 0.29, hw - 0.6, pt, pt + 0.85, 1.6, 10);
}

/** Pole shelter roofed with branches and straw, for fodder and shade at the field's edge. */
function mandav(b: Builder): void {
  for (const x of [-1.6, 0, 1.6]) for (const z of [-1.1, 1.1]) b.rod(VCOL, WOOD, [x, -0.5, z], [x + b.range(-0.1, 0.1), z > 0 ? 1.9 : 2.1, z], 0.07, 5);
  for (const z of [-1.1, 1.1]) b.rod(VCOL, WOOD, [-1.9, z > 0 ? 1.9 : 2.1, z], [1.9, z > 0 ? 1.9 : 2.1, z], 0.06, 5);
  for (let i = 0; i < 9; i++) b.box(VCOL, b.color(STRAW, 0.45), 0.46, b.range(0.1, 0.22), 2.9, -1.7 + i * 0.425, 2.12, 0, b.range(-0.08, 0.08), 0.09);
  b.block(VCOL, b.color(STRAW, 0.2), -1.3, 0.2, -0.3, 0.8, -0.8, 0.3);
}

/** Pawanputra Hanuman mandir: green shade-net sides on an orange plinth, painted gable, cream grille gate and saffron flag. */
function hanumanMandir(b: Builder): void {
  const hw = 4.6, hd = 3.8, pt = 0.35, eave = 2.95, rise = 1.75;
  b.block(VCOL, ORANGE, -hw, hw, -0.8, pt, -hd, hd, 0.75);
  cladBlock(b, "meshGreen", MESH_GREEN, -hw + 0.05, hw - 0.05, pt, eave, -hd + 0.05, hd - 0.05, 2.4);
  b.prism(VCOL, 0xbf7c44, -hw, hw, eave, eave + rise, -hd + 0.05, hd - 0.05, true);
  for (const s of [-1, 1]) roofPlane(b, true, TIN_DARK, 2 * hd + 0.9, hw + 0.45, (rise * (hw + 0.45)) / hw, 0, eave + rise + 0.06, 0, (s * Math.PI) / 2);
  b.block(VCOL, 0xd8d4c8, -hw, hw, eave - 0.06, eave + 0.04, hd - 0.05, hd + 0.05);
  b.quad("hanumanBoard", 4.8, 0.8, 0, eave + 0.46, hd - 0.02);

  const gateX = 1.7;
  b.block(VCOL, CREAM, gateX - 1.08, gateX + 1.08, pt, eave - 0.05, hd - 0.06, hd + 0.04);
  b.quad("templeGate", 2.0, eave - pt - 0.12, gateX, (eave + pt) / 2, hd + 0.05);
  b.block(VCOL, STONE, gateX - 1.1, gateX + 1.1, -0.8, 0.18, hd, hd + 0.5);
  b.rod(VCOL, WOOD, [0, eave + rise, hd - 0.3], [0, eave + rise + 2.6, hd - 0.3], 0.035, 5);
  b.pennant(SAFFRON, 0, eave + rise + 2.1, hd - 0.3, 1.1, 0.8);
}

/** Kajal Kirana Center: the shop counter under its blue board, joined to the owner's cream house with a mosaic-tiled front. */
function kajalKirana(b: Builder): void {
  const zB = -3.4, zF = 0.8, pt = 0.45, top = pt + 3.0;
  const split = -1.5;
  b.block(VCOL, GRANITE, split, 6.1, -0.8, pt, zB - 0.1, 3.1, 0.85);
  b.block(VCOL, 0xcdbf9a, -6.1, split, -0.8, pt, zB - 0.1, 2.4, 0.8);
  b.block(VCOL, CREAM, -6.0, 6.0, pt, top, zB, zF, 0.85);

  // Shop.
  const shopX = -3.8;
  b.block(VCOL, COLUMN, shopX - 1.75, shopX + 1.75, pt, pt + 2.3, zF, zF + 0.03);
  b.quad("shopInside", 3.3, 2.15, shopX, pt + 1.12, zF + 0.05);
  b.block(VCOL, 0xb4b0a4, shopX - 1.6, shopX + 0.55, pt, pt + 0.95, zF + 0.2, zF + 0.75);
  b.block(VCOL, DARK, shopX - 1.6, shopX + 0.55, pt + 0.5, pt + 0.62, zF + 0.75, zF + 0.76);
  roofPlane(b, true, TIN_DARK, 4.7, 1.5, 0.2, shopX, top + 0.1, zF);
  b.block(VCOL, DARK, shopX - 2.3, shopX + 2.3, top - 0.78, top - 0.02, zF + 1.42, zF + 1.48);
  b.quad("kajalKirana", 4.5, 0.75, shopX, top - 0.4, zF + 1.485);
  for (const x of [shopX - 2.2, shopX + 2.2]) b.cyl(VCOL, COLUMN, 0.04, x, pt, top, zF + 1.4, 6);
  for (let i = 0; i < 2; i++) b.block(VCOL, 0xb0a070, shopX - 1.8, shopX + 1.8, -0.8, pt - 0.15 * (i + 1), 2.4 + i * 0.35, 2.75 + i * 0.35);

  // House front.
  clad(b, "mosaic", (split + 6) / 2, pt, zF, 6 - split, 2.75, 0, 1.4);
  for (const x of [-0.6, 3.6]) door(b, x, pt, zF + 0.03, 1.0, 2.15, 0x3a2620);
  for (const x of [1.5, 5.2]) window(b, x, pt + 1.5, zF + 0.03, 1.1, 1.1, DARK);
  b.block(VCOL, CREAM, split, 6.2, top - 0.1, top + 0.3, zB - 0.1, 3.0);
  b.block(VCOL, MAROON, split - 0.02, 6.22, top + 0.3, top + 0.36, zB - 0.1, 3.02);
  for (const x of [split + 0.45, 5.4]) {
    b.block(VCOL, COLUMN, x - 0.2, x + 0.2, pt, top - 0.35, 2.4, 2.8);
    b.block(VCOL, CREAM, x - 0.22, x + 0.22, pt, pt + 0.7, 2.38, 2.82);
    b.block(VCOL, CREAM, x - 0.3, x + 0.3, top - 0.35, top - 0.1, 2.3, 2.9);
  }
  for (let i = 0; i < 2; i++) b.block(VCOL, GRANITE, split + 0.9, 5.0, -0.8, pt - 0.15 * (i + 1), 3.1 + i * 0.3, 3.4 + i * 0.3);

  // Roof terrace: capped piers, three maroon fins and a black railing.
  const deck = top + 0.36;
  for (const x of [split + 0.5, 5.7]) {
    b.block(VCOL, CREAM, x - 0.5, x + 0.5, deck, deck + 0.85, 2.4, 2.95);
    b.block(VCOL, SALMON, x - 0.55, x + 0.55, deck + 0.85, deck + 1.0, 2.35, 3.0);
  }
  for (let i = 0; i < 3; i++) b.block(VCOL, MAROON, 2.4 + i * 0.5, 2.65 + i * 0.5, top - 0.1, deck + 0.8, 2.75, 3.08);
  for (const y of [0.3, 0.55, 0.8]) b.block(VCOL, DARK, split + 1, 5.2, deck + y, deck + y + 0.04, 2.7, 2.74);
  b.block(VCOL, CREAM, split, split + 2.4, deck, deck + 1.5, zB, zB + 2.2);
  b.block(VCOL, SALMON, split - 0.1, split + 2.5, deck + 1.5, deck + 1.6, zB - 0.1, zB + 2.3);
  // Dish antenna.
  b.rod(VCOL, DARK, [-2.2, top, 0], [-2.2, top + 0.7, 0], 0.03, 4);
  b.push(-2.2, top + 0.85, 0.05, 0, Math.PI / 3);
  b.cyl(VCOL, 0xa8acb0, 0.2, 0, 0, 0.14, 0, 12, 2.2);
  b.pop();
}

/** Village-square memorial: golden bust on a stone pedestal, tiled steps, brass-knobbed railing and a tall saffron flag. */
function smarak(b: Builder): void {
  const deck = 0.75;
  cladBlock(b, "rubble", STONE, -1.8, 1.8, -0.8, deck, -1.7, 0.7, 1.2);
  b.block(VCOL, STEP_TILE, -1.85, 1.85, deck, deck + 0.05, -1.75, 0.75);
  for (let i = 0; i < 3; i++) b.block(VCOL, shade(STEP_TILE, 1 - i * 0.06), -0.75, 0.75, -0.8, deck * (1 - (i + 1) / 4), 0.7 + i * 0.32, 1.02 + i * 0.32);

  const rail = (x0: number, z0: number, x1: number, z1: number, drop = 0) => {
    for (const [x, z, y] of [[x0, z0, deck], [x1, z1, deck - drop]] as const) {
      b.rod(VCOL, DARK, [x, y - 0.1, z], [x, y + 0.95, z], 0.04, 6);
      b.ball(VCOL, GOLD, 0.07, x, y + 1.0, z);
    }
    for (const h of [0.45, 0.85]) b.rod(VCOL, DARK, [x0, deck + h, z0], [x1, deck - drop + h, z1], 0.025, 5);
  };
  for (const s of [-1, 1]) {
    rail(s * 1.7, -1.6, s * 1.7, 0.6);
    rail(s * 0.8, 0.6, s * 1.7, 0.6);
    rail(s * 0.8, 0.6, s * 0.8, 1.6, 0.55);
  }

  cladBlock(b, "rubble", STONE, -0.42, 0.42, deck, deck + 1.15, -1.1, -0.3, 0.6);
  b.block(VCOL, 0xd8d4c8, -0.5, 0.5, deck + 1.15, deck + 1.25, -1.18, -0.22);
  const y = deck + 1.25, z = -0.7;
  // Chest, sloping shoulders, neck, bearded head and a pointed turban with its plume.
  b.cyl(VCOL, GOLD, 0.27, 0, y, y + 0.36, z, 12, 1.35);
  b.cyl(VCOL, GOLD, 0.365, 0, y + 0.36, y + 0.52, z, 12, 0.4);
  b.cyl(VCOL, GOLD, 0.11, 0, y + 0.48, y + 0.64, z, 8);
  b.ball(VCOL, GOLD, 0.165, 0, y + 0.76, z, 1.2);
  b.rod(VCOL, shade(GOLD, 0.6), [0, y + 0.52, z + 0.14], [0, y + 0.7, z + 0.1], 0.02, 6, 4);
  b.cyl(VCOL, shade(GOLD, 0.8), 0.19, 0, y + 0.84, y + 0.95, z, 12, 1.08);
  b.cyl(VCOL, shade(GOLD, 0.8), 0.19, 0, y + 0.95, y + 1.16, z - 0.02, 12, 0.3);
  b.rod(VCOL, GOLD, [0.1, y + 0.92, z + 0.16], [0.13, y + 1.16, z + 0.12], 0.02, 4);
  // Marigold garland.
  for (let i = 0; i <= 10; i++) {
    const a = (i / 10) * Math.PI;
    b.ball(VCOL, i % 3 ? SAFFRON : 0xc8b890, 0.04, -Math.cos(a) * 0.15, y + 0.53 - Math.sin(a) * 0.3, z + 0.12 + Math.sin(a) * 0.2);
  }
  b.rod(VCOL, DARK, [1.2, deck, -1.3], [1.2, 6.6, -1.3], 0.035, 6);
  b.pennant(SAFFRON, 1.2, 5.9, -1.3, 1.7, 1.2);
}

export const VINCHURE_BUILDERS = { gavGhar, chiraHouse, patraHouse, mandav, hanumanMandir, kajalKirana, smarak };
