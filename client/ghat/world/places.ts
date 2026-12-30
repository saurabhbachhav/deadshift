import { PLACES, type Place } from "./layout";
import { getFalls } from "./rivers";

let all: Place[] | null = null;

/** Every named place: the towns, villages and viewpoints, plus the waterfalls the rivers make. */
export function allPlaces(): Place[] {
  return (all ??= [...PLACES, ...getFalls().map((f): Place => ({ id: f.id, name: f.name, kind: "waterfall", x: f.cx, z: f.cz, r: f.r + 60 }))]);
}
