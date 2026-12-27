/** HUD shape from the 3D client — kept separate so UI does not import Three.js. */
export interface Hud {
  ammo: number;
  reloading: boolean;
  locked: boolean;
  hurtAt: number;
  hitAt: number;
  headshot: boolean;
  aiming: boolean;
  /** What E would do right now. */
  use: import("../shared/game").Use | null;
  /** When you last went through a door, for the fade to black. */
  doorAt: number;
  /** 0–5 GTA-style threat meter from noise and nearby zombies. */
  outbreakLevel: number;
  /** True when over-shoulder camera is active (not aiming). */
  thirdPerson: boolean;
  /** What the on-screen arrow points at: this floor's Access Card, else the stairs / building entrance. */
  beaconKind: "card" | "up" | "down" | "enter" | null;
  beaconX: number;
  beaconZ: number;
  /** Whole metres. */
  beaconDist: number;
  /** Degrees from where you look; positive is to the right. */
  beaconAngle: number;
  /** Last Access Card pickup (any squad member) and the squad total after it. */
  cardToastAt: number;
  cardToastN: number;
}

export const PLAYER_COLORS = ["#38bdf8", "#f472b6", "#facc15", "#a78bfa", "#fb923c", "#4ade80"] as const;