import { clamp } from "../core/noise";
import { PLACES } from "../world/layout";
import type { Depot } from "./depots";

export const CAPACITY = 44;
/** How close (m) and how slow (km/h) the bus must be to work a stop. */
export const STOP_RADIUS = 22;
export const STOP_KMH = 2.5;

export interface ServiceDef {
  id: string;
  name: string;
  /** Place ids, in order. */
  stops: string[];
}

export const SERVICE_DEFS: ServiceDef[] = [
  { id: "ambeghat-sonkhed", name: "Ghat Shuttle", stops: ["ambeghat", "sonkhed"] },
  { id: "ambeghat-kasarwadi", name: "Plateau Local", stops: ["ambeghat", "kasarwadi"] },
  { id: "ambeghat-devrai", name: "Devrai Local", stops: ["ambeghat", "devrai"] },
  { id: "sonkhed-harnai", name: "Bandar Fast", stops: ["sonkhed", "harnai"] },
  { id: "varandha-pimpalgaon", name: "Lowland Stopper", stops: ["varandha", "sonkhed", "pimpalgaon"] },
  { id: "kasarwadi-pimpalgaon", name: "Old Kokan Ghat Mail", stops: ["kasarwadi", "pimpalgaon"] },
  { id: "harnai-kasarwadi", name: "Ghat Express", stops: ["harnai", "sonkhed", "ambeghat", "kasarwadi"] },
];

export interface Service {
  id: string;
  name: string;
  stops: Depot[];
  /** Rough road distance, km. */
  km: number;
}

/** Straight-line distance × a winding factor, in km. */
export function legKm(a: { x: number; z: number }, b: { x: number; z: number }): number {
  return (Math.hypot(a.x - b.x, a.z - b.z) * 1.35) / 1000;
}

export function fare(km: number): number {
  return Math.round(12 + 16 * km);
}

export function buildServices(depots: readonly Depot[]): Service[] {
  const out: Service[] = [];
  for (const def of SERVICE_DEFS) {
    const stops: Depot[] = [];
    for (const id of def.stops) {
      const d = depots.find((q) => q.kind === "stand" && q.place === id);
      if (d) stops.push(d);
    }
    if (stops.length !== def.stops.length) continue;
    let km = 0;
    for (let k = 1; k < stops.length; k++) km += legKm(stops[k - 1], stops[k]);
    out.push({ id: def.id, name: `${def.name}: ${def.stops.map(placeName).join(" – ")}`, stops, km });
  }
  return out;
}

function placeName(id: string) {
  return PLACES.find((p) => p.id === id)?.name ?? id;
}

interface Rider {
  to: number;
  fare: number;
}

export interface TripTick {
  messages: string[];
  fares: number;
  boarded: number;
  alighted: number;
  /** Set once, when the last stop is worked. */
  finished: { bonus: number; comfort: number } | null;
}

export type TripPhase = "driving" | "boarding";

/** One run of a service: drive to each stand in turn, stop, let people off and on. */
export class Trip {
  next = 0;
  phase: TripPhase = "driving";
  aboard: Rider[] = [];
  comfort = 100;
  earned = 0;
  carried = 0;
  waiting = 0;
  private alightQ = 0;
  private boardQ = 0;
  private timer = 0;
  /** Queue already standing at the next stop, decided before the bus gets there so it can be seen. */
  private pending: number | null = null;
  done = false;

  constructor(readonly service: Service, private rng: () => number = Math.random) {}

  get stop(): Depot | null {
    return this.done ? null : this.service.stops[this.next];
  }

  get isLast() {
    return this.next === this.service.stops.length - 1;
  }

  /** Comfort lost to rough driving while carrying people. */
  jolt(amount: number) {
    if (this.aboard.length === 0 || amount <= 0) return;
    this.comfort = clamp(this.comfort - amount, 0, 100);
  }

  /** People standing at the next stop right now. */
  get crowd(): number {
    if (this.done) return 0;
    if (this.phase === "boarding") return this.boardQ;
    this.pending ??= this.demand();
    return this.pending;
  }

  private demand(): number {
    if (this.isLast) return 0;
    const place = PLACES.find((p) => p.id === this.service.stops[this.next].place);
    const [lo, hi] = place?.kind === "town" ? [8, 18] : [3, 10];
    return Math.min(CAPACITY - (this.aboard.length - this.aboard.filter((r) => r.to === this.next).length), lo + Math.floor(this.rng() * (hi - lo + 1)));
  }

  update(dt: number, bus: { x: number; z: number; kmh: number }): TripTick {
    const tick: TripTick = { messages: [], fares: 0, boarded: 0, alighted: 0, finished: null };
    const stop = this.stop;
    if (!stop) return tick;
    const here = Math.hypot(bus.x - stop.x, bus.z - stop.z) < STOP_RADIUS;

    if (this.phase === "driving") {
      if (here && bus.kmh < STOP_KMH) {
        this.phase = "boarding";
        this.alightQ = this.aboard.filter((r) => r.to === this.next).length;
        this.boardQ = this.pending ?? this.demand();
        this.pending = null;
        this.waiting = this.boardQ;
        this.timer = 0.8;
        tick.messages.push(this.alightQ + this.boardQ > 0 ? `${stop.name} — doors open` : `${stop.name} — nobody waiting`);
      }
      return tick;
    }

    // Boarding: leaving early strands whoever is still waiting.
    if (bus.kmh > STOP_KMH + 4 || !here) {
      if (this.boardQ > 0) {
        tick.messages.push(`Doors shut early — ${this.boardQ} left waiting at ${stop.name}`);
        this.comfort = clamp(this.comfort - 8, 0, 100);
      }
      if (this.isLast) {
        // End of the line: whoever is still aboard hops off and pays.
        for (const r of this.aboard) tick.fares += r.fare;
        tick.alighted += this.aboard.length;
        this.aboard = [];
        this.earned += tick.fares;
      } else {
        for (const r of this.aboard) if (r.to === this.next) r.to = this.next + 1;
      }
      this.boardQ = 0;
      this.alightQ = 0;
      this.advance(tick);
      return tick;
    }
    this.timer -= dt;
    while (this.timer <= 0 && (this.alightQ > 0 || this.boardQ > 0)) {
      if (this.alightQ > 0) {
        const k = this.aboard.findIndex((r) => r.to === this.next);
        if (k >= 0) {
          tick.fares += this.aboard[k].fare;
          this.aboard.splice(k, 1);
          tick.alighted++;
        }
        this.alightQ--;
        this.timer += 0.35;
      } else {
        const dest = this.next + 1 + Math.floor(this.rng() * (this.service.stops.length - 1 - this.next));
        const km = legKm(this.service.stops[this.next], this.service.stops[dest]);
        this.aboard.push({ to: dest, fare: fare(km) });
        this.boardQ--;
        this.waiting = this.boardQ;
        this.carried++;
        tick.boarded++;
        this.timer += 0.5;
      }
    }
    this.earned += tick.fares;
    if (this.alightQ === 0 && this.boardQ === 0) {
      if (this.isLast) this.advance(tick);
      else if (this.timer <= -1.5) {
        tick.messages.push(`All aboard — next stop ${this.service.stops[this.next + 1].name}`);
        this.timer = Infinity;
      }
    }
    return tick;
  }

  /** Ready to leave (everyone on and off). */
  get ready() {
    return this.phase === "boarding" && this.alightQ === 0 && this.boardQ === 0;
  }

  private advance(tick: TripTick) {
    if (this.isLast) {
      this.done = true;
      const bonus = Math.round(this.earned * 0.3 * (this.comfort / 100));
      tick.finished = { bonus, comfort: this.comfort };
      return;
    }
    this.next++;
    this.phase = "driving";
    this.pending = null;
  }
}
