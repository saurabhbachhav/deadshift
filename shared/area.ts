/**
 * The real place the game is set in. To move it, edit this and run `npm run map`,
 * which downloads that area's buildings and roads from OpenStreetMap into area-data.json.
 */
/** Metres from centre — ~1.75× former 230 m radius for a wider street playable zone. */
export const AREA = { name: "Connaught Place, New Delhi", lat: 28.6328, lon: 77.2197, radius: 400 };

export type Point = [number, number];

/** Metres from the centre: x runs east, z runs south. */
export interface AreaData {
  lat: number;
  lon: number;
  radius: number;
  /** rings[0] is the outline, the rest are courtyards. levels is null when OpenStreetMap doesn't say. */
  buildings: { rings: Point[][]; levels: number | null }[];
  roads: { kind: "road" | "path"; width: number; line: Point[] }[];
  parks: Point[][];
}
