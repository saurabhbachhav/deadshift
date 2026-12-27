// Horror-themed room names shuffled onto building storeys each match.
// Physically the map is still stair-linked floors; players only see themed "rooms".

import { FLOORS } from "./building";
import { seededRandom } from "./daily";
import { FLOOR5_INDEX } from "./floor5Mystery";
import { t, type Locale } from "./i18n-hi";

export interface RoomSkin {
  name: string;
  tagline: string;
  accent: string;
}

/** Fixed identity colour per storey (0 = lobby), so a floor reads the same in every match. */
export const FLOOR_ACCENTS = ["#e8c15a", "#e5484d", "#3b9eff", "#b86bff", "#55d16b", "#ff8a3d", "#2fd9d0"] as const;
export const STREET_ACCENT = "#7fbf86";

export function floorAccent(f: number): string {
  if (f < 0) return STREET_ACCENT;
  return FLOOR_ACCENTS[Math.min(f, FLOOR_ACCENTS.length - 1)];
}

/** "LOBBY", "FLOOR 3" or "STREET / COURTYARD" (Hindi: "लॉबी", "मंज़िल 3", …). */
export function floorTag(f: number, locale: Locale = "en"): string {
  if (f < 0) return t(locale, "streetWord");
  if (f === 0) return t(locale, "lobbyWord");
  return `${t(locale, "floorWord")} ${f}`;
}

/** One-glyph label for wall paint and the minimap column. */
export const floorGlyph = (f: number) => (f < 0 ? "S" : f === 0 ? "L" : String(f));

const HELIX = "helix";

/** Pool is larger than FLOORS so each run drops a different theme from the rotation. */
const THEME_POOL: { id: string; name: string; tagline: string; accent: string }[] = [
  { id: "lobby", name: "Reception of the Dead", tagline: "Sign in. Never sign out.", accent: "#e08a3c" },
  { id: "meeting", name: "Meeting Chamber of Doom", tagline: "This could've been an email", accent: "#d4af4a" },
  { id: "server", name: "Server Crypt", tagline: "404: souls not found", accent: "#4aa3e0" },
  { id: "hr", name: "HR Nightmare Vault", tagline: "Your complaint is important", accent: "#ef4f77" },
  { id: HELIX, name: "Helix Sealed Wing", tagline: "Priya is still inside", accent: "#8fae6a" },
  { id: "sales", name: "Sales Pit of Despair", tagline: "Smile until it hurts", accent: "#c65be0" },
  { id: "archive", name: "Archive of Regret", tagline: "Shredded but not forgotten", accent: "#46d6a0" },
  { id: "executive", name: "Corner Office of Dread", tagline: "Quick sync?", accent: "#7c6bff" },
];

export function roomSeed(dailySeed: number, roomCode: string): number {
  let h = dailySeed >>> 0;
  for (let i = 0; i < roomCode.length; i++) h = Math.imul(31, h) + roomCode.charCodeAt(i) >>> 0;
  return h >>> 0;
}

/** Same daily seed + room code → same theme on each storey for every player in the match. */
export function assignRoomThemes(dailySeed: number, roomCode: string): RoomSkin[] {
  const rng = seededRandom(roomSeed(dailySeed, roomCode));
  const helix = THEME_POOL.find((t) => t.id === HELIX)!;
  const rest = THEME_POOL.filter((t) => t.id !== HELIX);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  const skins: RoomSkin[] = new Array(FLOORS);
  skins[FLOOR5_INDEX] = { name: helix.name, tagline: helix.tagline, accent: floorAccent(FLOOR5_INDEX) };
  const chosen = rest.slice(0, FLOORS - 1);
  let pi = 0;
  for (let f = 0; f < FLOORS; f++) {
    if (f === FLOOR5_INDEX) continue;
    const t = chosen[pi++ % chosen.length];
    skins[f] = { name: t.name, tagline: t.tagline, accent: floorAccent(f) };
  }
  return skins;
}

export function helixRoomName(rooms: RoomSkin[] | undefined): string {
  return rooms?.[FLOOR5_INDEX]?.name ?? "Helix Sealed Wing";
}