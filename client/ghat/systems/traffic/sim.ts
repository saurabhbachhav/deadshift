import { clamp } from "../../core/noise";
import { type Road, type RoadKind, type RoadNet, SPACING } from "../../roads/network";

export type VehicleKind = "car" | "truck" | "auto" | "jeep" | "stbus" | "pickup" | "tractor" | "bullock" | "motorcycle" | "scooter";

export interface KindInfo {
  /** How a message names it, e.g. "You hit a truck". */
  label: string;
  /** Cruise speed, m/s. */
  cruise: number;
  mass: number;
  /** Collision circles along the body: centre offsets (m, +forward) and radius. */
  circles: number[];
  r: number;
  len: number;
  /** Rides this much nearer the road edge than the lane centre, metres. */
  hug: number;
  /** Has headlamps. */
  lamps: boolean;
}

export const VEHICLE_KINDS: Record<VehicleKind, KindInfo> = {
  car: { label: "a car", cruise: 13, mass: 1100, circles: [-1.05, 0, 1.05], r: 0.82, len: 3.7, hug: 0, lamps: true },
  truck: { label: "a truck", cruise: 9.5, mass: 9000, circles: [-2.6, -0.87, 0.87, 2.6], r: 1.22, len: 7.6, hug: 0, lamps: true },
  auto: { label: "an auto rickshaw", cruise: 7.5, mass: 450, circles: [-0.65, 0.65], r: 0.7, len: 2.7, hug: 0.3, lamps: true },
  jeep: { label: "a jeep", cruise: 12, mass: 1900, circles: [-1.2, 0, 1.2], r: 0.9, len: 4.2, hug: 0, lamps: true },
  stbus: { label: "an ST bus", cruise: 12.5, mass: 10500, circles: [-3.95, -1.98, 0, 1.98, 3.95], r: 1.27, len: 10.4, hug: 0, lamps: true },
  pickup: { label: "a pickup tempo", cruise: 11.5, mass: 2400, circles: [-1.55, -0.5, 0.5, 1.55], r: 0.9, len: 4.9, hug: 0, lamps: true },
  tractor: { label: "a tractor trolley", cruise: 5, mass: 4200, circles: [-2.75, -0.95, 0.95, 2.75], r: 0.97, len: 7.4, hug: 0.2, lamps: true },
  bullock: { label: "a bullock cart", cruise: 1.2, mass: 1100, circles: [-1.75, -0.6, 0.6, 1.75], r: 0.88, len: 5.2, hug: 0.3, lamps: false },
  motorcycle: { label: "a motorcycle", cruise: 12.5, mass: 190, circles: [-0.6, 0, 0.6], r: 0.42, len: 2, hug: 0.6, lamps: true },
  scooter: { label: "a scooter", cruise: 9.5, mass: 170, circles: [-0.5, 0, 0.5], r: 0.4, len: 1.8, hug: 0.6, lamps: true },
};

export const PAINTS: Record<VehicleKind, number[]> = {
  car: [0xf2f2ee, 0xc0c4c8, 0x2b2f36, 0xb3262a, 0x2c5aa0, 0x8c8f93, 0x6b1f2a, 0xe6dcc4],
  truck: [0xe27b1e, 0xd9b52a, 0x2f7d4e, 0x2a5ea8, 0xc23a2a, 0x8a3a22],
  auto: [0x1c1c1c, 0x1c1c1c, 0x2f7d32],
  jeep: [0xf0f0ec, 0x31393f, 0x6d7458, 0xb9b9b0, 0x7a2a22],
  stbus: [0xc4231d, 0xb81f1b, 0xcf3420],
  pickup: [0xf0a01c, 0xf0a01c, 0xf2f1ea, 0xe8e6dc, 0xb3262a],
  tractor: [0xc0261f, 0xc0261f, 0x2456a6, 0x2f7d3a],
  bullock: [0x2f6fa8, 0xa8402c, 0x3a7d52],
  motorcycle: [0x161616, 0x161616, 0xa81e22, 0x22407a, 0x5a5e63],
  scooter: [0xf0efe9, 0x8f9499, 0xa81e22, 0x23427c, 0x1f1f22],
};

/** Relative numbers of each kind on each class of road; kinds left out never use it. */
const MIX: Record<RoadKind, Partial<Record<VehicleKind, number>>> = {
  highway: { truck: 20, motorcycle: 18, car: 16, stbus: 13, pickup: 12, jeep: 7, auto: 5, tractor: 5, scooter: 4 },
  ghat: { truck: 20, car: 19, motorcycle: 17, stbus: 14, pickup: 13, jeep: 11, scooter: 4, auto: 2 },
  village: { motorcycle: 24, tractor: 15, auto: 12, pickup: 12, bullock: 10, car: 9, stbus: 6, jeep: 6, scooter: 6 },
  dirt: { tractor: 30, bullock: 28, motorcycle: 22, jeep: 15, auto: 5 },
};

export interface Vehicle {
  kind: VehicleKind;
  road: number;
  /** Fractional sample index along the road. */
  s: number;
  /** +1 travels with the road's sample order, −1 against it. */
  dir: number;
  speed: number;
  paint: number;
  /** Seconds left stopped after a knock. */
  stunned: number;
  hitCool: number;
  /** World pose, refreshed by update(). */
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  /** Lean toward +x going up, for vehicles parked on a slope. */
  roll: number;
  braking: boolean;
  /** Metres rolled, for the wheels. */
  dist: number;
  /** 0..1, picks the load, lettering and clothes. */
  seed: number;
  /** Standing by the road with nobody aboard. */
  parked: boolean;
}

export function blankVehicle(kind: VehicleKind = "car"): Vehicle {
  return { kind, road: 0, s: 0, dir: 1, speed: 0, paint: 0xffffff, stunned: 0, hitCool: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, braking: false, dist: 0, seed: 0, parked: false };
}

export interface BusBody {
  p: number[];
  v: number[];
  yaw: number;
  /** Half length of the body for avoidance. */
  mass: number;
}

export interface Contact {
  vehicle: Vehicle;
  /** Closing speed at the moment of contact, m/s. */
  speed: number;
}

/** Slow zones (e.g. police checkposts) by road id and sample index. */
export interface SlowZone {
  road: number;
  i: number;
  radius: number;
  speed: number;
}

interface End {
  road: number;
  /** 0 = start of road, 1 = end. */
  end: 0 | 1;
  x: number;
  z: number;
}

/** Lane offset from the centreline (+ = left of travel; India keeps left). */
export function laneOffset(r: Road): number {
  return Math.max(1.1, r.spec.hw * 0.5);
}

/** Road-following traffic around the camera. Vehicles live on the samples, not in the physics. */
export class TrafficSim {
  readonly vehicles: Vehicle[] = [];
  private ends: End[] = [];
  zones: SlowZone[] = [];
  /** Vehicles standing off the road; the bus can still hit them. */
  parked: Vehicle[] = [];
  private target = 0;

  constructor(private net: RoadNet, private rng: () => number = Math.random) {
    for (const r of net.roads) {
      this.ends.push({ road: r.id, end: 0, x: r.x[0], z: r.z[0] });
      this.ends.push({ road: r.id, end: 1, x: r.x[r.n - 1], z: r.z[r.n - 1] });
    }
  }

  /** Number of vehicles to keep alive. */
  setCount(n: number, cx: number, cz: number) {
    this.target = n;
    while (this.vehicles.length > n) this.vehicles.pop();
    while (this.vehicles.length < n) {
      const v = blankVehicle();
      this.respawn(v, cx, cz, 120, 900);
      this.vehicles.push(v);
    }
  }

  private pickKind(r: Road): VehicleKind {
    const mix = Object.entries(MIX[r.kind]) as [VehicleKind, number][];
    let u = this.rng() * mix.reduce((sum, [, share]) => sum + share, 0);
    for (const [kind, share] of mix) if ((u -= share) < 0) return kind;
    return mix[0][0];
  }

  /** Put v somewhere on the network between rMin and rMax metres of (cx, cz). */
  respawn(v: Vehicle, cx: number, cz: number, rMin: number, rMax: number) {
    const roads = this.net.roads;
    for (let tries = 0; tries < 40; tries++) {
      const r = roads[Math.floor(this.rng() * roads.length)];
      const i = 3 + Math.floor(this.rng() * Math.max(1, r.n - 6));
      const d = Math.hypot(r.x[i] - cx, r.z[i] - cz);
      if (tries < 36 && (d < rMin || d > rMax)) continue;
      v.road = r.id;
      v.s = i;
      v.dir = this.rng() < 0.5 ? 1 : -1;
      v.kind = this.pickKind(r);
      const paints = PAINTS[v.kind];
      v.paint = paints[Math.floor(this.rng() * paints.length)];
      v.speed = VEHICLE_KINDS[v.kind].cruise * 0.6;
      v.stunned = 0;
      v.dist = 0;
      v.seed = this.rng();
      if (!this.clear(v)) continue;
      this.pose(v);
      return;
    }
  }

  /** No other vehicle within 25 m on the same road. */
  private clear(v: Vehicle): boolean {
    for (const o of this.vehicles) if (o !== v && o.road === v.road && Math.abs(o.s - v.s) * SPACING < 25) return false;
    return true;
  }

  private pose(v: Vehicle) {
    const r = this.net.roads[v.road];
    const i = clamp(Math.floor(v.s), 0, r.n - 2);
    const t = clamp(v.s - i, 0, 1);
    const x = r.x[i] + (r.x[i + 1] - r.x[i]) * t;
    const z = r.z[i] + (r.z[i + 1] - r.z[i]) * t;
    const y = r.y[i] + (r.y[i + 1] - r.y[i]) * t;
    const h = r.h[i] + wrap(r.h[i + 1] - r.h[i]) * t;
    const lat = (laneOffset(r) + VEHICLE_KINDS[v.kind].hug) * v.dir;
    v.x = x + Math.cos(h) * lat;
    v.z = z - Math.sin(h) * lat;
    v.y = y;
    v.yaw = v.dir > 0 ? h : h + Math.PI;
    v.pitch = Math.atan2((r.y[i + 1] - r.y[i]) * v.dir, SPACING);
  }

  /** Speed limit from upcoming curvature. */
  private curveLimit(r: Road, s: number, dir: number): number {
    let k = 0;
    for (let j = 0; j <= 8; j += 2) {
      const idx = clamp(Math.round(s + dir * j), 0, r.n - 1);
      k = Math.max(k, Math.abs(r.k[idx]));
    }
    return Math.sqrt(2.6 / Math.max(k, 1e-4));
  }

  update(dt: number, bus: BusBody, cx: number, cz: number, contacts: Contact[]) {
    for (const v of this.vehicles) {
      const r = this.net.roads[v.road];
      const info = VEHICLE_KINDS[v.kind];
      v.hitCool -= dt;
      if (Math.hypot(v.x - cx, v.z - cz) > 1150) {
        this.respawn(v, cx, cz, 650, 1000);
        continue;
      }
      let want = Math.min(info.cruise, this.curveLimit(r, v.s, v.dir));
      for (const zn of this.zones) {
        if (zn.road === v.road && Math.abs(zn.i - v.s) * SPACING < zn.radius) want = Math.min(want, zn.speed);
      }
      // Keep a gap to whatever is ahead in our lane: other traffic, then the player's bus.
      const vfx = Math.sin(v.yaw);
      const vfz = Math.cos(v.yaw);
      for (const o of this.vehicles) {
        if (o === v || o.road !== v.road || o.dir !== v.dir) continue;
        const ahead = (o.s - v.s) * v.dir * SPACING;
        if (ahead > 0 && ahead < 45) want = Math.min(want, Math.max(0, (ahead - (info.len + VEHICLE_KINDS[o.kind].len) / 2 - 4) / 1.4));
      }
      const dx = bus.p[0] - v.x;
      const dz = bus.p[2] - v.z;
      const along = dx * vfx + dz * vfz;
      const side = Math.abs(dx * vfz - dz * vfx);
      if (along > 0 && along < 40 && side < 3.2 && Math.abs(bus.p[1] - v.y) < 6) want = Math.min(want, Math.max(0, (along - 6.5 - info.len / 2) / 1.5));
      if (v.stunned > 0) {
        v.stunned -= dt;
        want = 0;
      }
      const dv = want - v.speed;
      v.braking = dv < -0.3;
      v.speed = Math.max(0, v.speed + clamp(dv, -7 * dt, 1.8 * dt));
      v.s += (v.dir * v.speed * dt) / SPACING;
      v.dist += v.speed * dt;
      if (v.s < 0.5 || v.s > r.n - 1.5) this.atEnd(v, cx, cz);
      this.pose(v);

      this.touch(v, bus, contacts);
    }
    for (const v of this.parked) {
      v.hitCool -= dt;
      this.touch(v, bus, contacts);
    }
  }

  /** Contact with the bus: circles along its spine against the vehicle's circles. */
  private touch(v: Vehicle, bus: BusBody, contacts: Contact[]) {
    const dx = bus.p[0] - v.x;
    const dz = bus.p[2] - v.z;
    if (dx * dx + dz * dz > 14 * 14 || Math.abs(bus.p[1] - v.y - 1) > 3) return;
    const info = VEHICLE_KINDS[v.kind];
    const fx = Math.sin(bus.yaw);
    const fz = Math.cos(bus.yaw);
    const vfx = Math.sin(v.yaw);
    const vfz = Math.cos(v.yaw);
    // A parked vehicle stays put, so the bus takes the whole push.
    const share = v.parked ? 1 : info.mass / (info.mass + bus.mass);
    for (const bo of [-4.1, -1.4, 1.4, 4.1]) {
      for (const co of info.circles) {
        const ex = bus.p[0] + fx * bo - (v.x + vfx * co);
        const ez = bus.p[2] + fz * bo - (v.z + vfz * co);
        const d = Math.hypot(ex, ez);
        const min = 1.3 + info.r;
        if (d >= min || d < 1e-4) continue;
        const nx = ex / d;
        const nz = ez / d;
        const pen = min - d;
        bus.p[0] += nx * pen * share;
        bus.p[2] += nz * pen * share;
        const rel = (bus.v[0] - vfx * v.speed) * nx + (bus.v[2] - vfz * v.speed) * nz;
        if (rel >= 0) continue;
        const k = -rel * share * (v.parked ? 1 : 1.3);
        bus.v[0] += nx * k;
        bus.v[2] += nz * k;
        if (v.hitCool <= 0 && -rel > 1) contacts.push({ vehicle: v, speed: -rel });
        v.hitCool = 1;
        v.stunned = 6;
        v.speed = 0;
      }
    }
  }

  /** Carry on along a road that meets this end, or turn round if none does. */
  private atEnd(v: Vehicle, cx: number, cz: number) {
    const r = this.net.roads[v.road];
    const end: 0 | 1 = v.s < 1 ? 0 : 1;
    const ex = end ? r.x[r.n - 1] : r.x[0];
    const ez = end ? r.z[r.n - 1] : r.z[0];
    const options: End[] = [];
    for (const e of this.ends) {
      if (e.road === v.road && e.end === end) continue;
      if (Math.hypot(e.x - ex, e.z - ez) < 40 && MIX[this.net.roads[e.road].kind][v.kind]) options.push(e);
    }
    if (options.length) {
      const o = options[Math.floor(this.rng() * options.length)];
      const nr = this.net.roads[o.road];
      v.road = o.road;
      v.dir = o.end === 0 ? 1 : -1;
      v.s = o.end === 0 ? 1 : nr.n - 2;
      return;
    }
    if (Math.hypot(ex - cx, ez - cz) > 160) this.respawn(v, cx, cz, 400, 1000);
    else {
      v.dir = -v.dir;
      v.s = clamp(v.s, 1, r.n - 2);
    }
  }

  get count() {
    return this.target;
  }
}

function wrap(a: number) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}
