export type Season = "monsoon" | "dry";

let current: Season = "monsoon";

/** Colours only: shapes, trees and colliders are the same in every season. */
export function setSeason(s: Season) {
  current = s;
}

export function season(): Season {
  return current;
}

/** How far the real regions lean to their dry-winter palette (1) from monsoon green (0). */
export function seasonDry(): number {
  return current === "dry" ? 1 : 0;
}
