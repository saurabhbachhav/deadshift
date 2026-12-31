import { clamp } from "../../core/noise";
import { type Road, type RoadNet, SPACING } from "../../roads/network";

export type VehicleKind = "car" | "truck" | "auto" | "jeep";

export interface KindInfo {
  /** Cruise speed, m/s. */
  cruise: number;
  mass: number;
  /** Collision circles along the body: centre offsets (m, +forward) and radius. */
  circles: number[];
  r: number;
  len: number;
}

export const VEHICLE_KINDS: Record<VehicleKind, KindInfo> = {
  car: { cruise: 13, mass: 1100, circles: [-0.95, 0.95], r: 0.85, len: 3.8 },
  truck: { cruise: 9.5, mass: 7000, circles: [-2.4, 0, 2.4], r: 1.15, len: 7.4 },
  auto: { cruise: 7.5, mass: 450, circles: [0], r: 1.05, len: 2.6 },
  jeep: { cruise: 12, mass: 1900, circles: [-1.0, 1.0], r: 0.95, len: 4.2 },
};

const PAINTS: Record<VehicleKind, number[]> = {
  car: [0xf2f2ee, 0xc0c4c8, 0x2b2f36, 0xb3262a, 0x2c5aa0, 0x8c8f93, 0x6b1f2a, 0xe6dcc4],
  truck: [0xe27b1e, 0xd9b52a, 0x2f7d4e, 0x2a5ea8, 0xc23a2a],
  auto: [0x2f7d32, 0x3a8a3a],
  jeep: [0xf0f0ec, 0x31393f, 0x6d7458, 0xb9b9b0],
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
  braking: boolean;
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
      const v = this.blank();
      this.respawn(v, cx, cz, 120, 900);
      this.vehicles.push(v);
    }
  }

  private blank(): Vehicle {
    return { kind: "car", road: 0, s: 0, dir: 1, speed: 0, paint: 0xffffff, stunned: 0, hitCool: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, braking: false };
  }

  private pickKind(r: Road): VehicleKind {
    const u = this.rng();
    if (r.kind === "dirt") return u < 0.6 ? "jeep" : "auto";
    if (r.kind === "village") return u < 0.35 ? "auto" : u < 0.7 ? "car" : u < 0.85 ? "jeep" : "truck";
    return u < 0.5 ? "car" : u < 0.72 ? "truck" : u < 0.86 ? "jeep" : "auto";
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
    const lat = laneOffset(r) * v.dir;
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
    const fx = Math.sin(bus.yaw);
    const fz = Math.cos(bus.yaw);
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
      if (v.s < 0.5 || v.s > r.n - 1.5) this.atEnd(v, cx, cz);
      this.pose(v);

      // Contact with the bus: three circles along its spine against the vehicle's circles.
      if (Math.abs(bus.p[1] - v.y - 1) > 3) continue;
      if (dx * dx + dz * dz > 14 * 14) continue;
      for (const bo of [-4.1, -1.4, 1.4, 4.1]) {
        const bx = bus.p[0] + fx * bo;
        const bz = bus.p[2] + fz * bo;
        for (const co of info.circles) {
          const ox = v.x + vfx * co;
          const oz = v.z + vfz * co;
          const ex = bx - ox;
          const ez = bz - oz;
          const d = Math.hypot(ex, ez);
          const min = 1.3 + info.r;
          if (d >= min || d < 1e-4) continue;
          const nx = ex / d;
          const nz = ez / d;
          const pen = min - d;
          const share = info.mass / (info.mass + bus.mass);
          bus.p[0] += nx * pen * share;
          bus.p[2] += nz * pen * share;
          const rel = (bus.v[0] - vfx * v.speed) * nx + (bus.v[2] - vfz * v.speed) * nz;
          if (rel < 0) {
            const k = -rel * share * 1.3;
            bus.v[0] += nx * k;
            bus.v[2] += nz * k;
            if (v.hitCool <= 0 && -rel > 1) contacts.push({ vehicle: v, speed: -rel });
            v.hitCool = 1;
            v.stunned = 6;
            v.speed = 0;
          }
        }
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
      if (Math.hypot(e.x - ex, e.z - ez) < 40) options.push(e);
    }
    if (options.length) {
      const o = options[Math.floor(this.rng() * options.length)];
      const nr = this.net.roads[o.road];
      v.road = o.road;
      v.dir = o.end === 0 ? 1 : -1;
      v.s = o.end === 0 ? 1 : nr.n - 2;
      v.kind = v.kind === "truck" && nr.kind === "dirt" ? "jeep" : v.kind;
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
