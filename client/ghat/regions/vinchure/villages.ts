import type { SiteKind } from "../../world/settlements";
import type { Part, Point, VillageSpec } from "../../world/villages";

/**
 * Vinchure's neighbours. Where each village stands comes from OpenStreetMap's residential areas and the census points;
 * how it is laid out inside is invented, one different plan per village (docs/villages/VILLAGES.md).
 */

const SH19 = "SH 19 road";
const MDR3 = "MDR 3 road";
const MDR2 = "MDR 2 road";
const ODR7 = "ODR 7 road";
const VILLAGE_ROAD = "Village road";

/** Arc of a lane round (x, z), angles in degrees from east through south. Outside is on its left. */
function ring(x: number, z: number, r: number, from = 0, to = 360): Point[] {
  const steps = Math.max(8, Math.round(((to - from) / 360) * r * 0.6));
  return Array.from({ length: steps + 1 }, (_, k) => {
    const a = ((from + ((to - from) * k) / steps) * Math.PI) / 180;
    return [x + r * Math.cos(a), z + r * Math.sin(a)] as const;
  });
}

/** The same line shifted d metres to the right of travel. */
function shifted(line: readonly Point[], d: number): Point[] {
  return line.map(([x, z], k) => {
    const [ax, az] = line[Math.max(0, k - 1)];
    const [bx, bz] = line[Math.min(line.length - 1, k + 1)];
    const length = Math.hypot(bx - ax, bz - az);
    return [x - ((bz - az) / length) * d, z + ((bx - ax) / length) * d] as const;
  });
}

/** Main-road market: an unbroken street of shops with homes above, galli lanes climbing away behind it. */
const KANDHANE: VillageSpec = {
  id: "kandhane",
  layout: "bazaar",
  x: 6598.5,
  z: 2369.7,
  earth: [[6655, 2245, 75], [6710, 2345, 85], [6716, 2450, 75], [6600, 2365, 100]],
  lanes: [
    [[6636, 2236], [6590, 2262], [6532, 2288]],
    [[6677, 2306], [6630, 2338], [6578, 2366]],
    [[6705, 2447], [6655, 2440], [6590, 2436]],
    [[6532, 2288], [6578, 2366], [6590, 2436]],
  ],
  parts: [
    { board: "gavKandhane", road: SH19, near: [6687, 2304], at: -215 },
    { board: "gavKandhane", road: SH19, near: [6687, 2304], at: 260 },
    { along: { road: SH19, near: [6687, 2304], from: 20, to: 120 }, side: 1, first: ["busStand"], setback: 2.4, jitter: 0 },
    { at: [6590, 2396], kind: "gaonMandir", face: [6578, 2366] },
    { at: [6560, 2352], kind: "paar", face: [6578, 2366] },
    { at: [6612, 2372], kind: "hatpump", face: [6578, 2366] },
    // The weekly market's ground beside the stand.
    ...[0, 1, 2].flatMap((row) => [0, 1, 2, 3].map((i): Part => ({ at: [6741 + row * 9 + i * 2, 2300 + i * 6 - row * 4], kind: "bhajiStall", face: [6735 + row * 9, 2310 + i * 6], nudge: 0 }))),
    { along: { road: SH19, near: [6687, 2304], from: -110, to: 190 }, gap: 1.6, jitter: 0.6, first: ["dukanMajli", "dukan"], mix: ["dukanMajli", "dukan", "dukanMajli", "dukan", "pakkaGhar", "chaiTapri"], max: 54 },
    { along: { lane: 0 }, mix: ["pakkaGhar", "ruralHouse", "patraHouse", "pakkaGhar"] },
    { along: { lane: 1 }, mix: ["pakkaGhar", "ruralHouse", "pakkaGhar", "wada"] },
    { along: { lane: 2 }, mix: ["pakkaGhar", "patraHouse", "ruralHouse", "chiraHouse"] },
    { along: { lane: 3 }, side: -1, first: ["shala"], mix: ["ruralHouse", "patraHouse", "chiraHouse", "gotha"] },
    { along: { lane: 3 }, side: 1, mix: ["ruralHouse", "patraHouse"], vacancy: 0.3 },
    { at: [6545, 2400], kind: "waterTank", face: [6590, 2400], nudge: 24 },
    { poles: { road: SH19, near: [6687, 2304], from: -150, to: 230 }, side: -1, every: 40 },
    { poles: { lane: 1, from: 14 }, side: 1, every: 32 },
  ],
};

/** Grown round a junction: shops on the corners, a row of homes down each of its four arms. */
const JORAN: VillageSpec = {
  id: "joran",
  layout: "crossroads",
  x: 6620,
  z: -60,
  earth: [[6634, -115, 80], [6545, -160, 65], [6722, -80, 70], [6615, -10, 85], [6640, -200, 50]],
  lanes: [
    [[6638, -126], [6646, -170], [6640, -236]],
    [[6643, -36], [6690, -32], [6735, -22]],
    [[6624, -40], [6580, -30], [6535, -36]],
  ],
  parts: [
    { board: "gavJoran", road: MDR3, near: [6634, -111], at: -205 },
    { board: "gavJoran", road: MDR3, near: [6634, -111], at: 245 },
    { board: "gavJoran", road: MDR2, near: [6634, -111], at: 235 },
    { along: { road: MDR2, near: [6634, -111], from: 34, to: 120 }, side: -1, first: ["busStand"], setback: 2.4, jitter: 0 },
    { at: [6668, -128], kind: "gaonMandir", face: [6634, -111], nudge: 15 },
    { at: [6618, -146], kind: "paar", face: [6634, -111] },
    { along: { road: MDR3, near: [6634, -111], from: 18, to: 215 }, first: ["dukan", "chaiTapri", "dukan"], mix: ["ruralHouse", "pakkaGhar", "chiraHouse", "pakkaGhar", "ruralHouse"], max: 24 },
    { along: { road: MDR3, near: [6634, -111], from: -175, to: -18 }, first: ["pakkaGhar"], mix: ["pakkaGhar", "ruralHouse", "patraHouse", "ruralHouse"], max: 20 },
    { along: { road: MDR2, near: [6634, -111], from: 18, to: 210 }, first: ["dukan", "dukanMajli"], mix: ["ruralHouse", "pakkaGhar", "patraHouse", "gavGhar"], max: 24 },
    { along: { lane: 0 }, first: ["panchayat"], mix: ["chiraHouse", "gavGhar", "ruralHouse"] },
    { along: { lane: 1 }, first: ["shala"], mix: ["ruralHouse", "gotha", "pakkaGhar"] },
    { along: { lane: 2 }, mix: ["gavGhar", "ruralHouse", "gotha", "chiraHouse"] },
    { at: [6590, -60], kind: "vihir", face: [6634, -60], nudge: 15 },
    { at: [6700, 5], kind: "waterTank", face: [6690, -30], nudge: 18 },
    { at: [6560, 5], kind: "gurandhor", face: [6580, -30], nudge: 15 },
    { poles: { road: MDR3, near: [6634, -111], from: -190, to: 230 }, side: 1, every: 42 },
    { poles: { road: MDR2, near: [6634, -111], from: 30, to: 220 }, side: 1, every: 42 },
  ],
};

const CHOWK: Point = [8790, 706];

/** Old round village: temple, panchayat and the paar in an open chowk, ring lanes of close-set old houses about it. */
const VATAR: VillageSpec = {
  id: "vatar",
  layout: "rings",
  x: 8838,
  z: 662,
  earth: [[CHOWK[0], CHOWK[1], 118], [8850, 640, 60]],
  lanes: [
    ring(...CHOWK, 29),
    ring(...CHOWK, 62),
    ring(...CHOWK, 95, 40, 215),
    [[8786, 678], [8778, 645], [8772, 618]],
    [[8818, 704], [8850, 700], [8870, 698]],
    [[8769, 727], [8745, 752], [8722, 776]],
  ],
  parts: [
    { board: "gavVatar", road: MDR3, near: [8767, 607], at: -190 },
    { board: "gavVatar", road: MDR3, near: [8767, 607], at: 170 },
    { board: "gavVatar", road: VILLAGE_ROAD, near: [8879, 701], at: 210 },
    { along: { road: MDR3, near: [8767, 607], from: 16, to: 110 }, side: 1, first: ["busStand"], setback: 2.4, jitter: 0 },
    { at: CHOWK, kind: "paar", face: [8790, 720] },
    { at: [8790, 689], kind: "gaonMandir", face: CHOWK, nudge: 6 },
    { at: [8809, 712], kind: "panchayat", face: CHOWK, nudge: 6 },
    { at: [8773, 700], kind: "vihir", face: CHOWK, nudge: 6 },
    { at: [8780, 722], kind: "hatpump", face: CHOWK, nudge: 6 },
    { along: { lane: 0 }, side: 1, gap: 1.6, jitter: 0.5, mix: ["wada", "gavGhar", "gavGhar", "chiraHouse"] },
    { along: { lane: 1 }, side: -1, gap: 1.8, jitter: 0.6, mix: ["gavGhar", "patraHouse", "chiraHouse"] },
    { along: { lane: 1 }, side: 1, gap: 2, jitter: 0.8, mix: ["gavGhar", "chiraHouse", "patraHouse", "gavGhar", "ruralHouse"] },
    { along: { lane: 2 }, side: -1, gap: 2.4, mix: ["ruralHouse", "patraHouse", "gavGhar"] },
    { along: { lane: 2 }, side: 1, gap: 4, first: ["shala"], mix: ["gotha", "ruralHouse", "kandaChaal", "mandav", "gurandhor"], vacancy: 0.2 },
    { along: { road: MDR3, near: [8767, 607], from: -20, to: 90 }, side: -1, first: ["dukan", "chaiTapri", "dukan"], mix: ["pakkaGhar", "ruralHouse"], max: 7 },
    { along: { road: VILLAGE_ROAD, near: [8879, 701], from: -40, to: 120 }, mix: ["pakkaGhar", "ruralHouse", "pakkaGhar"], max: 14, vacancy: 0.15 },
    { at: [8840, 760], kind: "waterTank", face: CHOWK, nudge: 24 },
    { poles: { lane: 3 }, side: 1, every: 28 },
    { poles: { lane: 1 }, side: 1, every: 34 },
  ],
};

/** A farmstead turned round its own yard, which opens toward `rot`. */
function wasti(x: number, z: number, rot: number, homes: [SiteKind, SiteKind?], sheds: SiteKind[]): Part[] {
  const world = (u: number, v: number): Point => [x + Math.cos(rot) * u + Math.sin(rot) * v, z - Math.sin(rot) * u + Math.cos(rot) * v];
  const yard: Point = [x, z];
  const slots: Point[] = [[12, 1], [9, 13], [-10, 13], [13, -12], [-14, -12], [0, -23]];
  const spot = (kind: SiteKind, at: Point, nudge = 9): Part => ({ at, kind, face: yard, nudge });
  return [
    spot(homes[0], world(0, -10)),
    ...(homes[1] ? [spot(homes[1], world(-12, 1))] : []),
    spot("tulsi", yard, 3),
    ...sheds.map((kind, k) => spot(kind, world(...slots[k]))),
  ];
}

const WASTIS: readonly [x: number, z: number, rot: number, homes: [SiteKind, SiteKind?], sheds: SiteKind[]][] = [
  [10205, -1800, 3.0, ["ruralHouse", "gavGhar"], ["gotha", "gurandhor", "vihir", "kadbaGanji"]],
  [10284, -1800, 2.4, ["pakkaGhar", "patraHouse"], ["gotha", "bailgadi", "kadbaGanji", "mandav", "gurandhor"]],
  [10168, -1690, 0.2, ["patraHouse", "ruralHouse"], ["gotha", "mandav", "gurandhor", "kadbaGanji", "hatpump"]],
  [10245, -1665, 1.3, ["chiraHouse"], ["gotha", "vihir", "kadbaGanji", "bailgadi"]],
  [10330, -1672, 4.4, ["ruralHouse", "ruralHouse"], ["kandaChaal", "gurandhor", "mandav", "kadbaGanji"]],
  [10195, -1600, 5.6, ["gavGhar", "gavGhar"], ["gotha", "gurandhor", "kadbaGanji", "vihir"]],
  [10105, -1615, 0.9, ["pakkaGhar"], ["gotha", "kandaChaal", "bailgadi", "gurandhor"]],
  [10060, -1800, 1.9, ["ruralHouse", "patraHouse"], ["gotha", "vihir", "mandav", "gurandhor", "kadbaGanji"]],
  [9975, -1700, 0.7, ["patraHouse"], ["gotha", "kadbaGanji", "gurandhor", "mandav"]],
  [10185, -1880, 4.0, ["gavGhar", "ruralHouse"], ["gotha", "kadbaGanji", "gurandhor", "hatpump"]],
  [10075, -1895, 5.3, ["chiraHouse", "ruralHouse"], ["gotha", "gurandhor", "vihir", "kadbaGanji", "bailgadi"]],
  [10020, -1575, 3.9, ["ruralHouse"], ["kandaChaal", "gurandhor", "kadbaGanji", "mandav"]],
];

/** No centre to speak of: farmsteads scattered over the fields, each with its yard, cattle shed and well, and one stop on the road. */
const DONGREJ: VillageSpec = {
  id: "dongrej",
  layout: "farmsteads",
  x: 10158,
  z: -1755,
  earth: [[10150, -1757, 34], ...WASTIS.map(([x, z]) => [x, z, 23] as const)],
  lanes: [
    [[10205, -1755], [10205, -1782]],
    [[10168, -1746], [10168, -1705]],
    [[10168, -1705], [10190, -1650], [10195, -1615]],
    [[10292, -1740], [10286, -1785]],
    [[10245, -1728], [10245, -1682]],
    [[10092, -1752], [10066, -1785]],
    [[10014, -1662], [9984, -1690]],
    [[10062, -1712], [10098, -1630]],
    [[10146, -1880], [10172, -1880]],
    [[10124, -1920], [10090, -1900]],
  ],
  parts: [
    { board: "gavDongrej", road: MDR3, near: [10158, -1755], at: -165 },
    { board: "gavDongrej", road: MDR3, near: [10158, -1755], at: 265 },
    { along: { road: MDR3, near: [10158, -1755], from: -36, to: 60 }, side: -1, first: ["busStand"], setback: 2.4, jitter: 0 },
    { along: { road: MDR3, near: [10158, -1755], from: -50, to: 60 }, side: 1, first: ["maruti", "dukan", "chaiTapri"] },
    { along: { road: MDR3, near: [10158, -1755], from: 90, to: 220 }, side: -1, first: ["shala"], setback: 9 },
    ...WASTIS.flatMap((w) => wasti(...w)),
    { poles: { road: MDR3, near: [10158, -1755], from: -140, to: 240 }, side: 1, every: 46 },
  ],
};

/** SH 19 above the Aram's bank, as drawn on the map: the terraces step down from here. */
const NIKWEL_ROAD: readonly Point[] = [[6014, 1704], [6053, 1707], [6093, 1709], [6131, 1719], [6170, 1730], [6209, 1734], [6248, 1724], [6284, 1707], [6320, 1690]];
const TERRACES = [36, 60, 84];

/** Hillside: rows of old houses one above the other on stone-walled terraces, all looking down to the river. */
const NIKWEL: VillageSpec = {
  id: "nikwel",
  layout: "terraces",
  x: 6190,
  z: 1733,
  earth: [[6070, 1735, 62], [6140, 1755, 70], [6215, 1765, 70], [6285, 1735, 60]],
  lanes: [
    ...TERRACES.map((d) => shifted(NIKWEL_ROAD, d)),
    [[6112, 1722], [6106, 1760], [6100, 1800]],
    [[6228, 1740], [6236, 1778], [6240, 1822]],
  ],
  parts: [
    { board: "gavNikwel", road: SH19, near: [6190, 1733], at: -215 },
    { board: "gavNikwel", road: SH19, near: [6190, 1733], at: 195 },
    { along: { road: SH19, near: [6190, 1733], from: -30, to: 60 }, side: 1, first: ["busStand"], setback: 2.4, jitter: 0 },
    { at: [6150, 1700], kind: "gaonMandir", face: [6160, 1760], nudge: 15 },
    { along: { road: SH19, near: [6190, 1733], from: -150, to: 130 }, side: 1, first: ["dukan", "shala"], mix: ["chiraHouse", "pakkaGhar"], max: 9, vacancy: 0.3 },
    { along: { road: SH19, near: [6190, 1733], from: -165, to: 150 }, side: -1, gap: 3.5, first: ["dukan"], mix: ["chiraHouse", "gavGhar", "pakkaGhar", "chiraHouse"] },
    ...TERRACES.map((_, lane): Part => ({ along: { lane }, side: 1, gap: 2.2, jitter: 0.6, mix: lane === 2 ? ["gavGhar", "patraHouse", "gotha", "gavGhar"] : ["chiraHouse", "gavGhar", "gavGhar", "patraHouse"], vacancy: 0.08 })),
    ...TERRACES.map((_, lane): Part => ({ along: { lane }, side: -1, gap: 0.4, setback: 0.5, jitter: 0, mix: ["dagadiBandh"], vacancy: 0.12 })),
    { at: [6170, 1826], kind: "vihir", face: [6170, 1810], nudge: 12 },
    { at: [6060, 1806], kind: "gurandhor", face: [6060, 1790], nudge: 12 },
    { poles: { road: SH19, near: [6190, 1733], from: -170, to: 170 }, side: 1, every: 40 },
    { poles: { lane: 1 }, side: -1, every: 38 },
  ],
};

/** The bend-smoothed line of ODR 7 through the houses. */
const VIRGAON_ROAD: readonly Point[] = [[10094, -2553], [10144, -2491], [10210, -2447], [10279, -2409], [10346, -2366], [10417, -2330], [10488, -2292]];

/** One house deep for half a kilometre: homes strung along both sides of the road, their cattle sheds and stacks behind. */
const VIRGAON: VillageSpec = {
  id: "virgaon",
  layout: "ribbon",
  x: 10333.8,
  z: -2319.9,
  earth: VIRGAON_ROAD.flatMap(([x, z], k) => {
    const [nx, nz] = VIRGAON_ROAD[Math.min(k + 1, VIRGAON_ROAD.length - 1)];
    return [[x, z, 34], [(x + nx) / 2, (z + nz) / 2, 34]] as const;
  }),
  lanes: [],
  parts: [
    { board: "gavVirgaon", road: ODR7, near: [10334, -2376], at: -345 },
    { board: "gavVirgaon", road: ODR7, near: [10334, -2376], at: 215 },
    { along: { road: ODR7, near: [10334, -2376], from: -10, to: 90 }, side: 1, first: ["busStand"], setback: 2.4, jitter: 0 },
    { along: { road: ODR7, near: [10334, -2376], from: 20, to: 120 }, side: -1, first: ["gaonMandir", "panchayat"], setback: 6 },
    { along: { road: ODR7, near: [10334, -2376], from: -300, to: -180 }, side: -1, first: ["shala"], setback: 5 },
    { along: { road: ODR7, near: [10334, -2376], from: -50, to: 20 }, first: ["dukan", "dukan", "chaiTapri"], mix: ["dukanMajli", "pakkaGhar", "dukan"], gap: 2.2 },
    { along: { road: ODR7, near: [10334, -2376], from: -310, to: 185 }, gap: 2.8, mix: ["pakkaGhar", "patraHouse", "ruralHouse", "pakkaGhar", "patraHouse", "gavGhar"] },
    { along: { road: ODR7, near: [10334, -2376], from: -300, to: 180 }, setback: 19, jitter: 5, gap: 5, mix: ["gotha", "kadbaGanji", "gurandhor", "mandav", "gotha", "kandaChaal", "vihir"], vacancy: 0.35 },
    { at: [10240, -2480], kind: "waterTank", face: [10230, -2440], nudge: 21 },
    { poles: { road: ODR7, near: [10334, -2376], from: -320, to: 195 }, side: 1, every: 42 },
  ],
};

export const VILLAGES: VillageSpec[] = [KANDHANE, JORAN, VATAR, DONGREJ, NIKWEL, VIRGAON];
