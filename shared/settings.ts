import type { Locale } from "./i18n-hi";
export type { Locale } from "./i18n-hi";
export { DEFAULT_LOCALE } from "./i18n-hi";

export type TimeOfDay = "day" | "night";
export type BgmTrack = "a" | "b" | "rotate";
/** Horror keeps the original look and sound; Fun is bright, comedic and upbeat. */
export type Mood = "horror" | "fun";

export const DEFAULT_TIME_OF_DAY: TimeOfDay = "night";
export const DEFAULT_MOOD: Mood = "horror";

export function isMood(v: unknown): v is Mood {
  return v === "horror" || v === "fun";
}
export const DEFAULT_BGM_TRACK: BgmTrack = "a";
export const DEFAULT_BGM_ENABLED = true;

export const TIME_LABELS: Record<TimeOfDay, string> = {
  day: "Day — lit offices, lighter fog",
  night: "Night — torch horror (default)",
};

export const BGM_LABELS: Record<BgmTrack, string> = {
  a: "Horror mission: Track A — melancholic pads",
  b: "Horror mission: Track B — darker strings",
  rotate: "Horror mission: Auto — alternates during the match",
};

/** Which procedural bed to play when track is rotate. */
export function resolveBgmVariant(track: BgmTrack, roomCode: string, matchSecondsLeft: number): "a" | "b" {
  if (track === "a") return "a";
  if (track === "b") return "b";
  const elapsed = 600 - matchSecondsLeft;
  const flip = Math.floor(elapsed / 180) + roomCode.charCodeAt(0);
  return flip % 2 === 0 ? "a" : "b";
}