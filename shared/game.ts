// Rules and message types shared by the server and the browser.
import { AREA } from "./area";
import { FLOORS, LOBBY_STREET_EXITS, STATIONS, STREET_DOOR_PAD, STREET_F, STREET_ROAD_PAD, STREET_TO_ENTER, Station, blocked, hasStation, lineOfSight, toWorld } from "./building";

export { AREA, LOBBY_STREET_EXITS, STREET_DOOR_PAD, STREET_ROAD_PAD, STREET_TO_ENTER };
import type { RoleId } from "./roles";
import type { StoryPhase } from "./thriller";
import type { TwistId } from "./daily";
import type { RoomSkin } from "./themes";
import type { BgmTrack, Locale, Mood, TimeOfDay } from "./settings";
export type { BgmTrack, Locale, Mood, TimeOfDay } from "./settings";

export * from "./building";
export type { RoleId } from "./roles";

export const EYE = 1.6;
export const PLAYER_RADIUS = 0.35;
export const MAX_PLAYERS = 6;
export const MAX_HP = 100;
export const REVIVE_SECONDS = 3;
export const BLEED_SECONDS = 30;
export const RETURN_SECONDS = 40;
export const MATCH_SECONDS = 600;
/** One keycard on every floor above the ground floor. */
export const CARDS = FLOORS - 1;
export const MAX_AMMO = 150;
const REVIVE_RANGE = 2.5;
const REACH = 1.9;

export type WeaponId = "pistol" | "shotgun" | "smg" | "rifle";
export interface Weapon {
  name: string; damage: number; pellets: number; spread: number;
  interval: number; mag: number; reload: number; range: number; auto: boolean;
}
export const WEAPONS: Record<WeaponId, Weapon> = {
  pistol: { name: "Stapler Pistol", damage: 28, pellets: 1, spread: 0.006, interval: 220, mag: 12, reload: 1100, range: 45, auto: false },
  shotgun: { name: "Printer Jammer", damage: 20, pellets: 8, spread: 0.06, interval: 800, mag: 6, reload: 1900, range: 18, auto: false },
  smg: { name: "Reply-All SMG", damage: 20, pellets: 1, spread: 0.025, interval: 80, mag: 35, reload: 1500, range: 35, auto: true },
  rifle: { name: "AK-47", damage: 34, pellets: 1, spread: 0.012, interval: 100, mag: 30, reload: 2000, range: 60, auto: true },
};
/** Everyone starts with the AK-47 and this many spare rounds; the pistol is the fallback. */
export const START_GUN: WeaponId = "rifle";
export const START_RESERVE = 90;

export const GRENADE = {
  start: 2, max: 3, fuseMs: 2500, cooldownMs: 900,
  /** Full damage at the centre, falling to 30% at the edge. Zombies only — no friendly fire. */
  radius: 6, damage: 220, noise: 30,
  speed: 13, gravity: 20, size: 0.1,
} as const;
export interface GrenadeBody { x: number; y: number; z: number; vx: number; vy: number; vz: number }
const CEILING = 2.9;

/** Server and client both run this, so the grenade you see lands where the server blows it up. */
export function throwGrenade(f: number, x: number, z: number, yaw: number, pitch: number): GrenadeBody {
  const lob = Math.min(1.2, pitch + 0.22);
  const dx = -Math.sin(yaw) * Math.cos(lob);
  const dz = -Math.cos(yaw) * Math.cos(lob);
  const sx = x + dx * 0.45;
  const sz = z + dz * 0.45;
  const clear = !blocked(f, sx, sz, GRENADE.size);
  return {
    x: clear ? sx : x, y: EYE - 0.15, z: clear ? sz : z,
    vx: dx * GRENADE.speed, vy: Math.sin(lob) * GRENADE.speed, vz: dz * GRENADE.speed,
  };
}

export function stepGrenade(f: number, g: GrenadeBody, dt: number) {
  const steps = Math.max(1, Math.ceil(dt / 0.01));
  const h = dt / steps;
  const r = GRENADE.size;
  for (let i = 0; i < steps; i++) {
    g.vy -= GRENADE.gravity * h;
    const nx = g.x + g.vx * h;
    if (blocked(f, nx, g.z, r)) g.vx *= -0.45;
    else g.x = nx;
    const nz = g.z + g.vz * h;
    if (blocked(f, g.x, nz, r)) g.vz *= -0.45;
    else g.z = nz;
    g.y += g.vy * h;
    if (g.y < r) {
      g.y = r;
      g.vy = g.vy < -1 ? -g.vy * 0.35 : 0;
      g.vx *= 0.94;
      g.vz *= 0.94;
    } else if (g.y > CEILING) {
      g.y = CEILING;
      if (g.vy > 0) g.vy *= -0.3;
    }
  }
}

export type ZombieKind = "intern" | "runner" | "stalker";
export const ZOMBIES: Record<ZombieKind, { hp: number; speed: number; damage: number; every: number; scale: number }> = {
  intern: { hp: 78, speed: 2.05, damage: 12, every: 850, scale: 1 },
  runner: { hp: 48, speed: 4.1, damage: 8, every: 750, scale: 0.88 },
  stalker: { hp: 950, speed: 2.55, damage: 36, every: 1400, scale: 1.32 },
};

export type Phase = "lobby" | "play" | "over";
export type Result = "escaped" | "time" | "down";
export type PlayerStatus = "up" | "down" | "dead";

export interface PlayerSnap {
  id: string; name: string; role: RoleId | null; f: number; x: number; z: number; yaw: number; hp: number;
  /** wait: seconds left to be revived when down, or until you return when dead. */
  status: PlayerStatus; wait: number; revive: number; kills: number;
  /** gun is the one you found; weapon is the one in your hands. The pistol never runs out of spare rounds. */
  gun: WeaponId | null; weapon: WeaponId; mag: number; ammo: number; reloading: boolean;
  grenades: number;
}
export type ZombieState = "dormant" | "alert" | "hunt";

export interface ZombieSnap {
  id: number; kind: ZombieKind; f: number; x: number; z: number; yaw: number; state: ZombieState;
}
export type ItemKind = "gun" | "ammo" | "medkit" | "card" | "drive" | "grenade";
export interface Item { id: number; kind: ItemKind; weapon?: WeaponId; f: number; x: number; z: number }
export type { RoomSkin } from "./themes";

export interface Snapshot {
  t: "snap"; phase: Phase; result: Result | null; timer: number; host: string;
  /** Themed room label per storey index (set when the match starts). */
  rooms: RoomSkin[];
  /** Storeys whose access token the squad has found (internal index, not "level" UI). */
  cards: number[]; power: boolean;
  /** Today's twist (India calendar). Set from match start; shown in lobby from server clock. */
  twistId: TwistId; isMonday: boolean;
  storyPhase: StoryPhase;
  hasFloor5Artifact: boolean;
  floor5Entered: boolean;
  /** 0–1 while someone holds E at the fuse box. */
  fuseProgress: number;
  /** Lobby + match lighting preset. */
  timeOfDay: TimeOfDay;
  /** Horror (original) or Fun (bright, comedic, upbeat music). Host picks in lobby. */
  mood: Mood;
  /** Background music choice (client resolves rotate). */
  bgmTrack: BgmTrack;
  /** Room background music (host). SFX and ambience still play. */
  bgmEnabled: boolean;
  /** Room UI language (host sets in lobby). */
  locale: Locale;
  players: PlayerSnap[]; zombies: ZombieSnap[];
  /** Living zombies in the building (finite mission pool). */
  zombiesAlive: number;
  /** Total zombies for this run (12–18 by squad size). */
  zombiesTotal: number;
}

export type ServerMsg =
  | { t: "joined"; id: string; code: string }
  | { t: "error"; message: string }
  | { t: "spawn"; f: number; x: number; z: number; yaw?: number }
  | { t: "shot"; id: string; weapon: WeaponId; yaw: number; pitch: number }
  | ({ t: "nade"; id: number; f: number } & GrenadeBody)
  | { t: "boom"; id: number; f: number; x: number; y: number; z: number }
  | { t: "hurt" }
  | { t: "kill"; name: string; kind: ZombieKind }
  | { t: "items"; items: Item[] }
  | { t: "took"; id: string; kind: ItemKind; f: number }
  | { t: "power" }
  | { t: "scare"; kind: "blackout" | "burst" | "stalker" | "door"; f: number; x: number; z: number }
  | {
      t: "zombieSpawning";
      id: number;
      kind: ZombieKind;
      f: number;
      x: number;
      z: number;
      warnMs: number;
      /** First spawn of a wave — client may show a short English subtitle. */
      waveLead?: boolean;
    }
  | Snapshot;

export type ClientMsg =
  | { t: "join"; name: string; code: string | null }
  | { t: "start"; timeOfDay?: TimeOfDay; mood?: Mood; bgmTrack?: BgmTrack; bgmEnabled?: boolean; locale?: Locale }
  | { t: "opts"; timeOfDay?: TimeOfDay; mood?: Mood; bgmTrack?: BgmTrack; bgmEnabled?: boolean; locale?: Locale }
  | { t: "move"; f: number; x: number; z: number; yaw: number; sprint?: boolean }
  | { t: "shoot"; yaw: number; pitch: number; hits: { id: number; head: boolean }[] }
  | { t: "reload" }
  | { t: "grenade"; yaw: number; pitch: number }
  | { t: "use"; on: boolean };

export type Use =
  | { kind: "revive"; id: string }
  | { kind: "item"; item: Item }
  | { kind: "station"; station: Station };

/** What the E key does from where you stand. The prompt and the server both use this, so they always agree. */
export function findUse(
  me: { id: string; f: number; x: number; z: number; hp: number; status: PlayerStatus },
  players: Iterable<{ id: string; f: number; x: number; z: number; status: PlayerStatus }>,
  items: Iterable<Item>,
): Use | null {
  if (me.status !== "up") return null;
  const away = (o: { f: number; x: number; z: number }) => (o.f === me.f ? Math.hypot(o.x - me.x, o.z - me.z) : Infinity);
  for (const p of players) if (p.status === "down" && away(p) < REVIVE_RANGE) return { kind: "revive", id: p.id };
  let item: Item | null = null;
  for (const i of items) {
    if (i.kind === "ammo" || i.kind === "grenade" || (i.kind === "medkit" && me.hp >= MAX_HP) || away(i) > REACH) continue;
    if (!lineOfSight(me.f, me.x, me.z, i.x, i.z)) continue;
    if (!item || away(i) < away(item)) item = i;
  }
  if (item) return { kind: "item", item };
  const near = (c: [number, number]) => Math.hypot(toWorld(c[0]) - me.x, toWorld(c[1]) - me.z) < REACH;
  const stations = Object.keys(STATIONS) as Station[];
  if (me.f === 0) {
    const lobby: Station[] = ["exit", ...LOBBY_STREET_EXITS, "up", "down", "lift"];
    let pick: Station | null = null;
    let pickD = REACH;
    for (const station of lobby) {
      if (!hasStation(0, station)) continue;
      const d = Math.hypot(toWorld(STATIONS[station].cell[0]) - me.x, toWorld(STATIONS[station].cell[1]) - me.z);
      if (d < pickD) {
        pickD = d;
        pick = station;
      }
    }
    if (pick) return { kind: "station", station: pick };
  }
  if (me.f === STREET_F) {
    let pick: Station | null = null;
    let pickD = REACH;
    for (const station of ["enter", "enterWest", "enterEast"] as Station[]) {
      if (!hasStation(me.f, station)) continue;
      const d = Math.hypot(toWorld(STATIONS[station].cell[0]) - me.x, toWorld(STATIONS[station].cell[1]) - me.z);
      if (d < pickD) {
        pickD = d;
        pick = station;
      }
    }
    if (pick) return { kind: "station", station: pick };
  }
  for (const station of stations) {
    if (me.f === 0 || me.f === STREET_F) continue;
    if (!hasStation(me.f, station) || !near(STATIONS[station].cell)) continue;
    return { kind: "station", station };
  }
  return null;
}

/** Everyone still standing has to be at the door before the squad can leave. */
export function squadAtExit(players: { f: number; x: number; z: number; status: PlayerStatus }[]) {
  const [cx, cz] = STATIONS.exit.cell;
  const up = players.filter((p) => p.status === "up");
  return up.length > 0 && up.every((p) => p.f === 0 && Math.hypot(p.x - toWorld(cx), p.z - toWorld(cz)) < 7);
}
