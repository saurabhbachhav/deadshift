/** Baked real-world region (see scripts/bake-region.ts). Coordinates are game metres. */
export interface RegionRoad {
  name: string;
  /** Official road number such as "SH19" or "MDR3", empty when unnumbered. */
  ref: string;
  cls: "sh" | "mdr" | "odr" | "road" | "lane" | "track";
  kind: "highway" | "ghat" | "village" | "dirt";
  /** Half width of the carriageway. */
  hw: number;
  /** Nearest village to the far end, for km stones. */
  to: string;
  /** Hand-placed (not in OpenStreetMap). */
  approx: boolean;
  /** Flat x, z pairs. */
  pts: number[];
}

export interface RegionNala {
  name: string;
  /** Half width of the dry bed. */
  hw: number;
  depth: number;
  pts: number[];
}

export interface RegionPlace {
  id: string;
  name: string;
  marathi?: string;
  kind: "town" | "village";
  pop2011?: number;
  /** Snapped onto the nearest road. */
  x: number;
  z: number;
  /** Census 2011 village point. */
  census: [number, number];
  /** Metres between the census point and the snapped centre. */
  offset: number;
}

export interface RegionFarm {
  x: number;
  z: number;
  rot: number;
  len: number;
  wid: number;
  tag: string;
}

export interface RegionLandmark {
  x: number;
  z: number;
  what: string;
  name: string;
}

export interface RegionData {
  id: string;
  name: string;
  bounds: { x0: number; z0: number; x1: number; z1: number };
  /** Real roads stop at this inner rect; the rest is blend margin. */
  inner: { x0: number; z0: number; x1: number; z1: number };
  geo: { lat0: number; lon0: number; mLat: number; mLon: number };
  /** Row-major Int16 decimetres, base64. Node (i, j) is at bounds.x0 + i·cell, bounds.z0 + j·cell. */
  heights: { nx: number; nz: number; cell: number; offset: number; dm: string };
  roads: RegionRoad[];
  nalas: RegionNala[];
  places: RegionPlace[];
  farms: RegionFarm[];
  landmarks: RegionLandmark[];
}
