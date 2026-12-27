import type { Snapshot } from "../shared/game";
import { COMPANIES } from "../shared/game";
import { DEFAULT_LOCALE, localeFromSnap } from "../shared/i18n-hi";
import type { RoomSkin } from "../shared/themes";

const fallbackRooms = (): RoomSkin[] =>
  COMPANIES.map((c) => ({ name: c.name, tagline: c.line, accent: c.accent }));

/** Normalize server snapshots so older payloads cannot crash the React UI. */
export function normalizeSnapshot(raw: Snapshot): Snapshot {
  const rooms = Array.isArray(raw.rooms) && raw.rooms.length ? raw.rooms : fallbackRooms();
  return {
    ...raw,
    rooms,
    cards: Array.isArray(raw.cards) ? raw.cards : [],
    players: Array.isArray(raw.players) ? raw.players : [],
    zombies: Array.isArray(raw.zombies) ? raw.zombies : [],
    locale: localeFromSnap((raw as Snapshot).locale ?? DEFAULT_LOCALE),
    timeOfDay: raw.timeOfDay === "day" ? "day" : "night",
    mood: raw.mood === "fun" ? "fun" : "horror",
    bgmTrack: raw.bgmTrack === "b" || raw.bgmTrack === "rotate" ? raw.bgmTrack : "a",
    bgmEnabled: raw.bgmEnabled !== false,
  };
}