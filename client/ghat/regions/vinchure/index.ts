import { RealRegion } from "../region";
import type { RegionDef } from "../registry";
import type { SiteKind } from "../../world/settlements";
import { DATA } from "./data";

/** The square by the ST stop first (memorial, shop, temple), then the lanes of houses thinning out along MDR 3. */
const GAOTHAN: SiteKind[] = [
  "busStand", "smarak", "kajalKirana", "hanumanMandir",
  "gavGhar", "chiraHouse", "patraHouse", "gavGhar", "gavGhar", "mandav", "chiraHouse", "gavGhar", "patraHouse", "chiraHouse",
  "gavGhar", "gavGhar", "patraHouse", "gavGhar", "chiraHouse", "gavGhar", "mandav", "gavGhar", "patraHouse", "chiraHouse",
  "chiraHouse", "gavGhar", "gavGhar", "mandav", "gavGhar", "patraHouse", "gavGhar", "chiraHouse", "gavGhar", "patraHouse",
  "gavGhar", "chiraHouse", "gavGhar", "gavGhar", "patraHouse", "gavGhar", "mandav", "chiraHouse", "gavGhar", "gavGhar",
  "patraHouse", "gavGhar", "gavGhar", "chiraHouse", "mandav", "gavGhar", "patraHouse", "gavGhar",
];

/**
 * Vinchure (विंचुरे), Baglan taluka, Nashik — a 6 × 6 km window of the real terrain, roads and nalas.
 * Roads, nalas and farm buildings are what OSM and SRTM show. The gaothan along MDR 3 is modelled on photos of
 * the village; its plots are approximate (docs/vinchure/village-env/PLACEMENT.md). Neighbours are labels only.
 */
export const VINCHURE: RegionDef = {
  region: new RealRegion(DATA, "vinchure"),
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
  programs: { vinchure: GAOTHAN, kandhane: [], joran: [], vatar: [], dongrej: [], nikwel: [] },
  services: [{ id: "devrai-vinchure", name: "Baglan Local", stops: ["devrai", "vinchure"] }],
};
