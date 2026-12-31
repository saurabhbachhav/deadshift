import type { SiteKind } from "../../world/settlements";
import { RealRegion } from "../region";
import type { RegionDef } from "../registry";
import { DATA } from "./data";

const houses = (n: number, every: SiteKind[] = []): SiteKind[] =>
  Array.from({ length: n }, (_, i): SiteKind => every[i % Math.max(1, every.length)] ?? "ruralHouse");

/**
 * Vinchure (विंचुरे), Baglan taluka, Nashik — a 6 × 6 km window of the real terrain, roads and nalas.
 * Village cores are approximate: OSM has no gaothan outlines here, so lanes and buildings are placed
 * plausibly around each census point (see docs/vinchure/LAYOUT.md).
 */
export const VINCHURE: RegionDef = {
  region: new RealRegion(DATA),
  divide: { x: 4430, halfW: 450, height: 175, passZ: 1900, passHalfW: 650, passHeight: 40 },
  connector: {
    name: "Selbari Khind Road",
    from: "devrai",
    heading: Math.PI / 2,
    via: [
      { x: 3940, z: 2330, kmax: 1 / 60, wiggle: 0.3 },
      { x: 4180, z: 2120, kmax: 1 / 30, wiggle: 0, stop: 10 },
      { x: 4450, z: 1900, kmax: 1 / 30, wiggle: 0, stop: 10 },
      { x: 4720, z: 2000, kmax: 1 / 30, wiggle: 0, stop: 12 },
      { x: 4800, z: 1780, kmax: 1 / 17, wiggle: 0, stop: 8 },
      { x: 4880, z: 1500, kmax: 1 / 35, wiggle: 0, stop: 12 },
    ],
  },
  guide: { home: "vinchure", via: ["selbari-khind", "kandhane"], beyond: "Satana" },
  extraPlaces: [{ id: "selbari-khind", name: "Selbari Khind", kind: "viewpoint", x: 4430, z: 1900, r: 110 }],
  programs: {
    vinchure: [
      "busStand", "maruti", "chaiTapri", "shop", "panchayat", "zpSchool", "shop", "waterTank", "wada",
      ...houses(10), "vihir", "gotha", "wada", ...houses(10, ["ruralHouse", "ruralHouse", "gotha"]),
      "shrine", "vihir", "kandaChaal", ...houses(10, ["ruralHouse", "ruralHouse", "ruralHouse", "gotha", "vihir"]),
    ],
    kandhane: [
      "busStand", "temple", "shop", "chaiTapri", "shop", "petrolPump", "shop", "garage", "panchayat", "zpSchool", "shop",
      "house2", "maruti", "wada", "waterTank", "house2", ...houses(16, ["ruralHouse", "house", "ruralHouse", "gotha"]),
    ],
    joran: ["busStand", "maruti", "chaiTapri", "shop", "panchayat", "zpSchool", "waterTank", "wada", ...houses(14, ["ruralHouse", "ruralHouse", "gotha", "vihir"])],
    vatar: ["busStand", "maruti", "chaiTapri", "shop", "zpSchool", "panchayat", "wada", ...houses(14, ["ruralHouse", "ruralHouse", "gotha", "vihir"])],
    dongrej: ["busStand", "maruti", "chaiTapri", "shop", "zpSchool", ...houses(12, ["ruralHouse", "ruralHouse", "gotha", "kandaChaal"])],
    nikwel: ["busStand", "maruti", "chaiTapri", "shop", "zpSchool", "waterTank", ...houses(12, ["ruralHouse", "gotha", "ruralHouse", "vihir"])],
  },
  services: [
    { id: "devrai-vinchure", name: "Baglan Local", stops: ["devrai", "kandhane", "vinchure"] },
    { id: "kandhane-dongrej", name: "Vatar Stopper", stops: ["kandhane", "joran", "vatar", "dongrej"] },
  ],
};
