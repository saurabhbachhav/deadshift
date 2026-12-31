import { RealRegion } from "../region";
import type { RegionDef } from "../registry";
import { DATA } from "./data";

/**
 * Vinchure (विंचुरे), Baglan taluka, Nashik — a 6 × 6 km window of the real terrain, roads and nalas.
 * Only what OSM and SRTM show: real roads, nalas and farm buildings. OSM has no gaothan here, so
 * Vinchure is its ST stop on MDR 3 and the neighbours are labels at their census points
 * (see docs/vinchure/IMPLEMENTATION.md).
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
  // Nothing OSM doesn't show: the ST stop where the village meets MDR 3, and labels for the neighbours.
  programs: { vinchure: ["busStand"], kandhane: [], joran: [], vatar: [], dongrej: [], nikwel: [] },
  services: [{ id: "devrai-vinchure", name: "Baglan Local", stops: ["devrai", "vinchure"] }],
};
