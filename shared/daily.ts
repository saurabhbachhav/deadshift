// The twist of the day. It depends only on the date in India, so every room gets the same one.

/** Numbers multiply the normal amount, so 1 means no change. */
export interface TwistModifiers {
  /** Ceiling lights stay off, even once the power is back. */
  lightsOff: boolean;
  /** Chance that a new zombie is a fast one. */
  runnerChance: number;
  /** Zombies arriving per minute. */
  spawnRate: number;
  bossSpeed: number;
  /** Time before the boss first appears. */
  bossDelay: number;
  ammo: number;
  medkits: number;
  fog: number;
}

export type TwistId =
  | "blackout" | "runners" | "low-ammo" | "fast-boss" | "medkits" | "fog" | "full-house" | "monday";

export interface Twist {
  id: TwistId;
  title: string;
  description: string;
  modifiers: TwistModifiers;
}

export interface Daily {
  /** Calendar date in India, as YYYY-MM-DD. */
  date: string;
  seed: number;
  isMonday: boolean;
  twist: Twist;
}

const BASE: TwistModifiers = {
  lightsOff: false, runnerChance: 1, spawnRate: 1, bossSpeed: 1, bossDelay: 1, ammo: 1, medkits: 1, fog: 1,
};

function twist(id: TwistId, title: string, description: string, changes: Partial<TwistModifiers>): Twist {
  return { id, title, description, modifiers: { ...BASE, ...changes } };
}

export const TWISTS: readonly Twist[] = [
  twist("blackout", "Aaj Batti Gul", "The lights stay off all day. Your torch is all you have.", { lightsOff: true }),
  twist("runners", "Sab Jaldi Mein Hain", "Twice as many zombies are in a hurry.", { runnerChance: 2 }),
  twist("low-ammo", "Goli Ka Budget Cut", "Half the usual ammo. Make every shot count.", { ammo: 0.5 }),
  twist("fast-boss", "Boss Aaj Gusse Mein Hai", "The Manager moves faster and turns up sooner.", { bossSpeed: 1.35, bossDelay: 0.6 }),
  twist("medkits", "Free Health Checkup", "Double the medkits, but more zombies too.", { medkits: 2, spawnRate: 1.25 }),
  twist("fog", "Dilli Wali Dhund", "Thick fog on every floor. Listen before you walk.", { fog: 2 }),
  twist("full-house", "Full Attendance Day", "Nobody took leave today. Expect a crowd.", { spawnRate: 1.6, ammo: 1.3 }),
];

export const MONDAY_MORNING: Twist = twist(
  "monday", "Monday Morning", "Only on Mondays: more zombies, an early Manager and no lights. Chai nahi mili.",
  { lightsOff: true, runnerChance: 1.4, spawnRate: 1.25, bossSpeed: 1.15, bossDelay: 0.5 },
);

const DAY_MS = 86_400_000;
const INDIA_OFFSET_MS = 5.5 * 3_600_000; // India has no daylight saving

export function dailyFor(now: Date): Daily {
  const india = now.getTime() + INDIA_OFFSET_MS;
  const day = Math.floor(india / DAY_MS);
  const sinceMonday = (day + 3) % 7; // day 0, 1 January 1970, was a Thursday
  const week = Math.floor((day + 3) / 7);
  const isMonday = sinceMonday === 0;
  return {
    date: new Date(india).toISOString().slice(0, 10),
    seed: Math.imul(day, 0x9e3779b1) >>> 0,
    isMonday,
    // Counting only the six other days shifts each twist to a new weekday every week.
    twist: isMonday ? MONDAY_MORNING : TWISTS[(week * 6 + sinceMonday - 1) % TWISTS.length],
  };
}

/** A repeatable stand-in for Math.random (mulberry32). The same seed always gives the same sequence. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Returns a shuffled copy. */
export function shuffled<T>(list: readonly T[], rng: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
