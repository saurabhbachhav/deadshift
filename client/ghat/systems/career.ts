/** Money, lifetime stats and discoveries; saved to localStorage. */

export interface Stats {
  distanceKm: number;
  driveSeconds: number;
  topKmh: number;
  fuelLitres: number;
  passengers: number;
  trips: number;
  earned: number;
  spentFuel: number;
  spentRepairs: number;
  fines: number;
  finesCount: number;
  crashes: number;
  photos: number;
}

export interface CareerData {
  money: number;
  stats: Stats;
  discovered: string[];
  /** The bus as it was left: litres in the tank, body damage 0..1. */
  bus: { fuel: number; damage: number };
}

export const START_FUEL_L = 75;

const KEY = "ghat-express:career:v1";
export const START_MONEY = 1500;

export function emptyStats(): Stats {
  return {
    distanceKm: 0,
    driveSeconds: 0,
    topKmh: 0,
    fuelLitres: 0,
    passengers: 0,
    trips: 0,
    earned: 0,
    spentFuel: 0,
    spentRepairs: 0,
    fines: 0,
    finesCount: 0,
    crashes: 0,
    photos: 0,
  };
}

export function rupees(n: number): string {
  const sign = n < 0 ? "−" : "";
  return `${sign}₹${Math.round(Math.abs(n)).toLocaleString("en-IN")}`;
}

export class Career {
  data: CareerData;
  private dirty = false;
  private saveTimer = 0;

  constructor(private storage: Storage | null = typeof localStorage !== "undefined" ? localStorage : null) {
    this.data = this.load();
  }

  private load(): CareerData {
    const base = fresh();
    try {
      const raw = this.storage?.getItem(KEY);
      if (!raw) return base;
      const saved = JSON.parse(raw) as Partial<CareerData>;
      const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);
      return {
        money: num(saved.money, base.money),
        stats: { ...base.stats, ...(saved.stats ?? {}) },
        discovered: Array.isArray(saved.discovered) ? saved.discovered.filter((d): d is string => typeof d === "string") : [],
        bus: { fuel: num(saved.bus?.fuel, base.bus.fuel), damage: num(saved.bus?.damage, base.bus.damage) },
      };
    } catch {
      return base;
    }
  }

  get money() {
    return this.data.money;
  }

  get stats() {
    return this.data.stats;
  }

  /** Positive earns, negative spends; the ledger may go negative (tows and fines are never refused). */
  pay(amount: number, kind: "fare" | "fuel" | "repair" | "fine" | "tow") {
    this.data.money += amount;
    const s = this.data.stats;
    if (kind === "fare") s.earned += amount;
    else if (kind === "fuel") s.spentFuel -= amount;
    else if (kind === "repair" || kind === "tow") s.spentRepairs -= amount;
    else {
      s.fines -= amount;
      s.finesCount++;
    }
    this.dirty = true;
  }

  /** True the first time a place is reached. */
  discover(id: string): boolean {
    if (this.data.discovered.includes(id)) return false;
    this.data.discovered.push(id);
    this.dirty = true;
    return true;
  }

  isDiscovered(id: string) {
    return this.data.discovered.includes(id);
  }

  touch() {
    this.dirty = true;
  }

  /** Throttled save; call every frame. */
  tick(dt: number) {
    this.saveTimer -= dt;
    if (this.dirty && this.saveTimer <= 0) this.save();
  }

  save() {
    this.saveTimer = 5;
    this.dirty = false;
    try {
      this.storage?.setItem(KEY, JSON.stringify(this.data));
    } catch {
      /* storage full or blocked: progress simply won't persist */
    }
  }

  reset() {
    this.data = fresh();
    this.save();
  }
}

function fresh(): CareerData {
  return { money: START_MONEY, stats: emptyStats(), discovered: [], bus: { fuel: START_FUEL_L, damage: 0 } };
}
