// Squad roles. The server assigns them at the start of each match.

export type RoleId = "medic" | "engineer" | "runner" | "scout";

/** Every value multiplies the normal amount, so 1 means no change. */
export interface RoleMultipliers {
  /** Revive progress per second. */
  reviveSpeed: number;
  /** Power restore progress per second. */
  powerSpeed: number;
  /** Movement speed while sprinting. */
  sprintSpeed: number;
  torchBrightness: number;
  torchRange: number;
}

export interface Role {
  id: RoleId;
  name: string;
  description: string;
  color: string;
  icon: string;
  multipliers: RoleMultipliers;
}

const BASE: RoleMultipliers = { reviveSpeed: 1, powerSpeed: 1, sprintSpeed: 1, torchBrightness: 1, torchRange: 1 };

export const ROLES: Record<RoleId, Role> = {
  medic: {
    id: "medic", name: "Medic", description: "Revives teammates twice as fast.",
    color: "#4ade80", icon: "💉", multipliers: { ...BASE, reviveSpeed: 2 },
  },
  engineer: {
    id: "engineer", name: "Engineer", description: "Gets the power back twice as fast.",
    color: "#facc15", icon: "🔧", multipliers: { ...BASE, powerSpeed: 2 },
  },
  runner: {
    id: "runner", name: "Runner", description: "Sprints 20% faster.",
    color: "#38bdf8", icon: "👟", multipliers: { ...BASE, sprintSpeed: 1.2 },
  },
  scout: {
    id: "scout", name: "Scout", description: "Carries a brighter torch that reaches further.",
    color: "#fb923c", icon: "🔦", multipliers: { ...BASE, torchBrightness: 1.6, torchRange: 1.5 },
  },
};

export const ROLE_IDS = Object.keys(ROLES) as RoleId[];

/** Shuffles the roles and hands them out. None repeats until all four are taken. rng returns 0 up to 1. */
export function assignRoles(playerIds: readonly string[], rng: () => number): Map<string, RoleId> {
  const assigned = new Map<string, RoleId>();
  let left: RoleId[] = [];
  for (const id of playerIds) {
    if (!left.length) left = [...ROLE_IDS];
    assigned.set(id, left.splice(Math.floor(rng() * left.length), 1)[0]);
  }
  return assigned;
}
