import { clamp, lerp } from "../core/noise";
import type { Circle, Colliders, Wall } from "../physics/colliders";
import { newGround, type GroundSample } from "../terrain/terrain";

/** What the wheels and hull need to know about the land. */
export interface Ground {
  height(x: number, z: number): number;
  /** yHint is the height of whatever is probing, so bridges and tunnels resolve to the right level. */
  sample(x: number, z: number, out: GroundSample, yHint?: number): GroundSample;
}
import { PLAY } from "../world/layout";
import { newHit, type RoadNet } from "../roads/network";

/**
 * Body frame: +x left, +y up, +z forward (India drives on the left; the door is on +x).
 * The body origin is the centre of mass.
 */
export const SPEC = {
  mass: 10500,
  halfWidth: 1.25,
  front: 5.6,
  rear: -5.8,
  /** Body bottom / roof relative to the centre of mass. */
  bottom: -0.62,
  top: 2.05,
  /** Centre of mass above the ground at rest. */
  comHeight: 1.15,
  wheelRadius: 0.5,
  axleFront: 3.0,
  axleRear: -3.0,
  trackFront: 2.06,
  trackRear: 1.84,
  /** Suspension (per wheel). */
  restLength: 0.4,
  staticCompression: 0.12,
  maxDroop: 0.48,
  bumpStop: 0.06,
  damping: 0.32,
  antiRoll: 90000,
  maxBrake: 26000,
  /** Engine torque curve (rpm, N·m). */
  torque: [[500, 520], [900, 940], [1100, 1070], [1500, 1100], [1900, 1070], [2200, 1000], [2500, 800], [2700, 530], [2850, 0]] as [number, number][],
  idleRpm: 650,
  /** Below this the clutch slips in any gear, holding the engine up at full throttle so every gear pulls away. */
  launchRpm: 1550,
  redRpm: 2800,
  /** Three forward gears: 1 crawler for the ghats, 2 for towns and climbs, 3 for the open road. */
  gears: [3.9, 1.95, 1.0],
  reverse: 4.6,
  finalDrive: 3.5,
  efficiency: 0.86,
  governorKmh: 120,
  reverseKmh: 18,
  dragArea: 3.3,
} as const;

export type GearMode = "auto" | "manual";

export interface BusInput {
  throttle: number;
  brake: number;
  /** -1..1, + steers left. */
  steer: number;
  handbrake: boolean;
  shiftUp: boolean;
  shiftDown: boolean;
}

export interface Wheel {
  /** Mount point (top of suspension travel) in body frame. */
  mx: number;
  my: number;
  mz: number;
  front: boolean;
  driven: boolean;
  /** Current suspension length (mount → wheel centre). */
  d: number;
  prevD: number;
  contact: boolean;
  load: number;
  spin: number;
  slip: number;
  surface: GroundSample["surface"];
}

export interface BusEvents {
  impact: number;
  shift: number;
  scrape: number;
}

const G = 9.81;
const tmpGround = newGround();
const wallsTmp: Wall[] = [];
const circlesTmp: Circle[] = [];

/** Rotate v by unit quaternion q (x, y, z, w). */
function rot(q: number[], vx: number, vy: number, vz: number, out: number[]) {
  const [qx, qy, qz, qw] = q;
  const tx = 2 * (qy * vz - qz * vy);
  const ty = 2 * (qz * vx - qx * vz);
  const tz = 2 * (qx * vy - qy * vx);
  out[0] = vx + qw * tx + (qy * tz - qz * ty);
  out[1] = vy + qw * ty + (qz * tx - qx * tz);
  out[2] = vz + qw * tz + (qx * ty - qy * tx);
  return out;
}

function rotInv(q: number[], vx: number, vy: number, vz: number, out: number[]) {
  return rot([-q[0], -q[1], -q[2], q[3]], vx, vy, vz, out);
}

export class BusPhysics {
  /** Position (centre of mass), velocity, orientation, angular velocity — all world frame. */
  p = [0, 0, 0];
  v = [0, 0, 0];
  q = [0, 0, 0, 1];
  w = [0, 0, 0];
  wheels: Wheel[];
  steerAngle = 0;
  gear = 1;
  mode: GearMode = "auto";
  rpm = SPEC.idleRpm;
  shiftTimer = 0;
  throttle = 0;
  braking = false;
  reversing = false;
  handbrake = false;
  /** Engine load 0..1 for sound and fuel. */
  load = 0;
  /** Compression braking — no throttle, wheels still driving the crank. */
  engineBrake = false;
  speed = 0;
  /** Lateral g for camera/sound; slip 0..1 for tyre squeal. */
  slip = 0;
  scrape = 0;
  airborne = 0;
  wet = 0;
  /** 0..1 — damaged engines lose power, bent steering pulls a little. */
  engineHealth = 1;
  steerBias = 0;
  private inv: number[];
  private reverseHold = 0;
  private lastShiftUp = false;
  private lastShiftDown = false;
  private f = [0, 0, 0];
  private t = [0, 0, 0];
  private a = [0, 0, 0];
  private b = [0, 0, 0];
  private c = [0, 0, 0];
  private hit = newHit();

  constructor(private terrain: Ground, private colliders: Colliders | null) {
    const m = SPEC.mass;
    const L = SPEC.front - SPEC.rear;
    const H = SPEC.top - SPEC.bottom;
    const W = SPEC.halfWidth * 2;
    // Roll inertia is raised a little: real buses carry heavy chassis rails low down.
    this.inv = [1 / ((m / 12) * (H * H + L * L)), 1 / ((m / 12) * (W * W + L * L)), 1 / ((m / 12) * (W * W + H * H) * 1.8)];
    const restD = SPEC.restLength - SPEC.staticCompression;
    const my = SPEC.wheelRadius - SPEC.comHeight + restD;
    const mk = (x: number, z: number, front: boolean): Wheel => ({
      mx: x, my, mz: z, front, driven: !front, d: restD, prevD: restD, contact: false, load: 0, spin: 0, slip: 0, surface: "asphalt",
    });
    this.wheels = [
      mk(SPEC.trackFront / 2, SPEC.axleFront, true),
      mk(-SPEC.trackFront / 2, SPEC.axleFront, true),
      mk(SPEC.trackRear / 2, SPEC.axleRear, false),
      mk(-SPEC.trackRear / 2, SPEC.axleRear, false),
    ];
  }

  get yaw(): number {
    const f = rot(this.q, 0, 0, 1, this.a);
    return Math.atan2(f[0], f[2]);
  }

  get kmh(): number {
    return Math.abs(this.speed) * 3.6;
  }

  /** Place the bus at rest on the ground, facing heading h. */
  place(x: number, z: number, h: number, yHint = -Infinity) {
    const y = this.terrain.sample(x, z, tmpGround, yHint).y;
    this.p = [x, y + SPEC.comHeight + 0.05, z];
    this.q = [0, Math.sin(h / 2), 0, Math.cos(h / 2)];
    this.v = [0, 0, 0];
    this.w = [0, 0, 0];
    this.gear = 1;
    this.rpm = SPEC.idleRpm;
    this.steerAngle = 0;
    const restD = SPEC.restLength - SPEC.staticCompression;
    for (const wh of this.wheels) wh.d = wh.prevD = restD;
  }

  /** Back onto the nearest road, in the left lane, facing the way we were roughly going. */
  resetToRoad(net: RoadNet) {
    let hit = net.nearest(this.p[0], this.p[2], 500, this.hit);
    if (!hit) {
      // Far from everything: search outward until a road turns up.
      for (let r = 50; r < 6000 && !hit; r += 50) {
        for (let k = 0; k < 16 && !hit; k++) {
          const a = (k / 16) * Math.PI * 2;
          hit = net.nearest(this.p[0] + Math.cos(a) * r, this.p[2] + Math.sin(a) * r, 60, this.hit);
        }
      }
    }
    if (!hit) return;
    const road = hit.road;
    const i = clamp(hit.i, 2, road.n - 3);
    const forward = Math.cos(this.yaw - road.h[i]) >= 0;
    const h = forward ? road.h[i] : road.h[i] + Math.PI;
    const lane = Math.min(1.75, road.spec.hw - 1.3) * (forward ? 1 : -1);
    const pt = road.point(i, lane);
    this.place(pt.x, pt.z, h, pt.y + 1);
  }

  private torqueAt(rpm: number): number {
    const c = SPEC.torque;
    if (rpm <= c[0][0]) return c[0][1];
    for (let i = 1; i < c.length; i++) {
      if (rpm <= c[i][0]) return lerp(c[i - 1][1], c[i][1], (rpm - c[i - 1][0]) / (c[i][0] - c[i - 1][0]));
    }
    return 0;
  }

  private ratio(): number {
    if (this.gear === -1) return -SPEC.reverse;
    if (this.gear === 0) return 0;
    return SPEC.gears[this.gear - 1];
  }

  step(inp: BusInput, dt: number): BusEvents {
    const ev: BusEvents = { impact: 0, shift: 0, scrape: 0 };
    const { p, v, q, w } = this;
    const m = SPEC.mass;
    const fwd = rot(q, 0, 0, 1, [0, 0, 0]);
    const left = rot(q, 1, 0, 0, [0, 0, 0]);
    const up = rot(q, 0, 1, 0, [0, 0, 0]);
    const vLong = v[0] * fwd[0] + v[1] * fwd[1] + v[2] * fwd[2];
    this.speed = vLong;
    const kmh = Math.abs(vLong) * 3.6;

    // ---- Driver controls → pedals, gear.
    let throttle = clamp(inp.throttle, 0, 1);
    let brake = clamp(inp.brake, 0, 1);
    if (this.mode === "auto") {
      // Brake held at a standstill selects reverse; then the pedals swap roles.
      if (this.gear !== -1) {
        if (kmh < 0.8 && brake > 0.5 && throttle < 0.05) this.reverseHold += dt;
        else this.reverseHold = 0;
        if (this.reverseHold > 0.6) {
          this.gear = -1;
          ev.shift = -1;
          this.reverseHold = 0;
        }
      } else if (kmh < 1.5 && throttle > 0.5 && brake === 0) {
        this.gear = 1;
        ev.shift = 1;
      }
      if (this.gear === -1) [throttle, brake] = [brake, throttle];
    } else {
      if (inp.shiftUp && !this.lastShiftUp && this.gear < SPEC.gears.length) {
        this.gear++;
        this.shiftTimer = 0.25;
        ev.shift = 1;
      }
      if (inp.shiftDown && !this.lastShiftDown && this.gear > -1) {
        if (this.gear === 0 && kmh > 3) {
          /* no reverse while rolling forward */
        } else {
          this.gear--;
          this.shiftTimer = 0.25;
          ev.shift = -1;
        }
      }
    }
    this.lastShiftUp = inp.shiftUp;
    this.lastShiftDown = inp.shiftDown;
    this.throttle = throttle;
    this.braking = brake > 0.05;
    this.reversing = this.gear === -1;
    this.handbrake = inp.handbrake;

    // ---- Engine and gearbox.
    const ratio = this.ratio();
    let rearV = 0;
    let nDriven = 0;
    for (const wh of this.wheels) if (wh.driven) { rearV += vLong; nDriven++; }
    rearV /= nDriven || 1;
    const wheelRpm = (Math.abs(rearV) / SPEC.wheelRadius) * (60 / (2 * Math.PI));
    const coupled = wheelRpm * Math.abs(ratio) * SPEC.finalDrive;
    let rpm: number;
    if (ratio === 0) rpm = SPEC.idleRpm + throttle * 1700;
    else if (coupled < SPEC.launchRpm) rpm = Math.max(coupled, SPEC.idleRpm + throttle * (SPEC.launchRpm - SPEC.idleRpm));
    else rpm = Math.max(coupled, 480);
    this.rpm += (rpm - this.rpm) * Math.min(1, dt * 12);
    this.shiftTimer = Math.max(0, this.shiftTimer - dt);
    const resist = m * G * (fwd[1] + 0.012) + 0.5 * 1.2 * SPEC.dragArea * vLong * vLong;

    if (this.mode === "auto" && this.gear >= 1 && this.shiftTimer === 0) {
      // A load-aware box: it only upshifts into a gear that can still pull the grade,
      // and drops a gear when the engine is lugging.
      const pull = (gear: number, rpmAt: number) =>
        (Math.max(throttle, 0.35) * this.torqueAt(rpmAt) * SPEC.gears[gear - 1] * SPEC.finalDrive * SPEC.efficiency) / SPEC.wheelRadius;
      const up = throttle > 0.7 ? 2500 : 2000;
      if (coupled > up && this.gear < SPEC.gears.length) {
        const next = (coupled * SPEC.gears[this.gear]) / SPEC.gears[this.gear - 1];
        if (pull(this.gear + 1, next) > resist * 1.15 || coupled > SPEC.redRpm - 50) {
          this.gear++;
          this.shiftTimer = 0.45;
          ev.shift = 1;
        }
      } else if (
        this.gear > 1 &&
        (coupled < 950 ||
          (throttle > 0.5 && coupled < 1300 && pull(this.gear, coupled) < resist) ||
          (fwd[1] > 0.115 && throttle > 0.35 && pull(this.gear, coupled) < resist * 1.1))
      ) {
        this.gear--;
        this.shiftTimer = 0.35;
        ev.shift = -1;
      }
    }
    if (kmh > (this.gear === -1 ? SPEC.reverseKmh : SPEC.governorKmh)) throttle = 0;
    const pullNow =
    ratio !== 0 && this.gear >= 1
      ? (Math.max(throttle, 0.2) * this.torqueAt(this.rpm) * SPEC.gears[this.gear - 1] * SPEC.finalDrive * SPEC.efficiency) / SPEC.wheelRadius
      : 0;
    let engineT = throttle * this.torqueAt(this.rpm) * (0.55 + 0.45 * this.engineHealth);
    if (throttle < 0.05 && ratio !== 0 && coupled > SPEC.idleRpm) engineT = -(45 + 0.08 * this.rpm);
    if (this.shiftTimer > 0) {
      const blend = clamp((this.shiftTimer - 0.06) / 0.38, 0, 1);
      engineT *= blend * blend;
    }
    if (this.rpm > SPEC.redRpm + 150) engineT = Math.min(engineT, 0);
    const wheelTorque = engineT * ratio * SPEC.finalDrive * SPEC.efficiency;
    this.engineBrake = throttle < 0.05 && ratio !== 0 && coupled > SPEC.idleRpm + 160 && vLong > 0.6;
    const grade = Math.max(0, fwd[1]);
    const lug = throttle > 0.35 && pullNow < resist ? clamp((resist - pullNow) / Math.max(resist, 1), 0, 0.35) : 0;
    const clutchSlip = ratio !== 0 && coupled < SPEC.launchRpm && throttle > 0.15 ? throttle * 0.22 : 0;
    this.load = clamp(
      throttle * 0.38 * (this.rpm / SPEC.redRpm) +
        (throttle > 0.15 ? throttle * 0.2 : 0) +
        grade * throttle * 5.5 +
        lug +
        clutchSlip +
        (engineT < 0 ? 0.14 + (this.rpm / SPEC.redRpm) * 0.32 : 0),
      0,
      1,
    );

    // ---- Steering, speed-sensitive so keyboard steering stays sane on the highway.
    const maxA = lerp(0.6, 0.13, clamp(kmh / 75, 0, 1));
    const targetA = clamp(inp.steer + this.steerBias, -1, 1) * maxA;
    this.steerAngle += clamp(targetA - this.steerAngle, -dt * 1.4, dt * 1.4);

    // ---- Forces.
    const F = this.f;
    const T = this.t;
    F[0] = 0;
    F[1] = -G * m;
    F[2] = 0;
    T[0] = T[1] = T[2] = 0;
    const kSpring = (m * G) / 4 / SPEC.staticCompression;
    const cDamp = SPEC.damping * 2 * Math.sqrt(kSpring * (m / 4));
    const wetMu = 1 - this.wet * 0.25;
    let slipSum = 0;
    let anyContact = false;
    const comp: number[] = [0, 0, 0, 0];
    this.wheels.forEach((wh, idx) => {
      const M = rot(q, wh.mx, wh.my, wh.mz, this.a);
      const mx = p[0] + M[0];
      const my = p[1] + M[1];
      const mz = p[2] + M[2];
      const g = this.terrain.sample(mx, mz, tmpGround, my);
      // Ray from the mount along -up against the local ground plane.
      const denom = -(g.nx * up[0] + g.ny * up[1] + g.nz * up[2]);
      let t = Infinity;
      if (denom < -0.2) t = (g.nx * 0 + g.ny * (g.y - my) + g.nz * 0) / denom;
      const maxT = SPEC.maxDroop + SPEC.wheelRadius;
      wh.prevD = wh.d;
      if (!(t < maxT)) {
        wh.contact = false;
        wh.load = 0;
        wh.d = Math.min(SPEC.maxDroop, wh.d + dt * 2);
        wh.spin += (vLong / SPEC.wheelRadius) * dt;
        return;
      }
      wh.contact = true;
      anyContact = true;
      wh.surface = g.surface;
      wh.d = Math.max(SPEC.bumpStop * 0.5, t - SPEC.wheelRadius);
      const x = SPEC.restLength - wh.d;
      comp[idx] = x;
      const dampMul = g.surface === "dirt" ? 1.2 : 1.08;
      let N = kSpring * x + cDamp * dampMul * ((wh.prevD - wh.d) / dt);
      if (wh.d < SPEC.bumpStop) N += kSpring * 12 * (SPEC.bumpStop - wh.d);
      N = Math.max(0, N);
      wh.load = N;
      // Contact point and its velocity.
      const cx = mx - up[0] * t;
      const cy = my - up[1] * t;
      const cz = mz - up[2] * t;
      const rx = cx - p[0];
      const ry = cy - p[1];
      const rz = cz - p[2];
      const vx = v[0] + (w[1] * rz - w[2] * ry);
      const vy = v[1] + (w[2] * rx - w[0] * rz);
      const vz = v[2] + (w[0] * ry - w[1] * rx);
      // Wheel heading on the ground plane.
      const sa = wh.front ? this.steerAngle : 0;
      let fx = fwd[0] * Math.cos(sa) + left[0] * Math.sin(sa);
      let fy = fwd[1] * Math.cos(sa) + left[1] * Math.sin(sa);
      let fz = fwd[2] * Math.cos(sa) + left[2] * Math.sin(sa);
      const fn = fx * g.nx + fy * g.ny + fz * g.nz;
      fx -= g.nx * fn;
      fy -= g.ny * fn;
      fz -= g.nz * fn;
      const fl = Math.hypot(fx, fy, fz) || 1;
      fx /= fl;
      fy /= fl;
      fz /= fl;
      const lx = g.ny * fz - g.nz * fy;
      const ly = g.nz * fx - g.nx * fz;
      const lz = g.nx * fy - g.ny * fx;
      const vl = vx * fx + vy * fy + vz * fz;
      const vt = vx * lx + vy * ly + vz * lz;
      const mu = g.mu * (g.surface === "asphalt" ? wetMu : 1 - this.wet * 0.15);
      const share = m / 4;
      // Longitudinal: drive, brakes (which can hold the bus still), rolling drag.
      let Fx = wh.driven ? wheelTorque / 2 / SPEC.wheelRadius : 0;
      const brakeF = brake * SPEC.maxBrake * (wh.front ? 1.1 : 0.9);
      const locked = inp.handbrake && !wh.front;
      if (locked) {
        Fx = Math.abs(vl) > 0.4 ? -Math.sign(vl) * mu * N * 0.8 : clamp((-vl * share) / dt, -mu * N, mu * N);
      } else {
        if (brakeF > 0) Fx += clamp((-vl * share) / dt, -brakeF, brakeF);
        Fx -= Math.sign(vl) * Math.min(N * g.drag, (Math.abs(vl) * share) / dt);
      }
      // Lateral: slip-angle tyre with saturation; a little stiffer at crawling speed for stability.
      const alpha = Math.atan2(vt, Math.max(Math.abs(vl), 1.6));
      const peak = 0.11;
      let Fy = -mu * N * Math.tanh(alpha / peak) * (Math.abs(alpha) > peak * 2 ? 0.88 : 1);
      // Friction circle.
      const lim = mu * N * (locked ? 0.85 : 1);
      const mag = Math.hypot(Fx, Fy);
      if (mag > lim && mag > 0) {
        Fx *= lim / mag;
        Fy *= lim / mag;
      }
      wh.slip = clamp(Math.abs(alpha) / 0.35 + (locked && Math.abs(vl) > 1 ? 0.7 : 0) + (mag > lim ? 0.3 : 0), 0, 1) * clamp(Math.hypot(vl, vt) / 4, 0, 1);
      slipSum += wh.slip;
      wh.spin += (locked ? 0 : vl / SPEC.wheelRadius) * dt;
      const Fwx = fx * Fx + lx * Fy + up[0] * N;
      const Fwy = fy * Fx + ly * Fy + up[1] * N;
      const Fwz = fz * Fx + lz * Fy + up[2] * N;
      F[0] += Fwx;
      F[1] += Fwy;
      F[2] += Fwz;
      T[0] += ry * Fwz - rz * Fwy;
      T[1] += rz * Fwx - rx * Fwz;
      T[2] += rx * Fwy - ry * Fwx;
    });
    // Anti-roll bars push the compressed side up less and the extended side down.
    for (const [l, r] of [[0, 1], [2, 3]]) {
      const wl = this.wheels[l];
      const wr = this.wheels[r];
      if (!wl.contact || !wr.contact) continue;
      const force = (comp[l] - comp[r]) * SPEC.antiRoll;
      for (const [wh, s] of [[wl, -1], [wr, 1]] as const) {
        const M = rot(q, wh.mx, wh.my, wh.mz, this.a);
        const fx = up[0] * force * s;
        const fy = up[1] * force * s;
        const fz = up[2] * force * s;
        F[0] += fx;
        F[1] += fy;
        F[2] += fz;
        T[0] += M[1] * fz - M[2] * fy;
        T[1] += M[2] * fx - M[0] * fz;
        T[2] += M[0] * fy - M[1] * fx;
      }
    }
    this.slip = slipSum / 4;
    this.airborne = anyContact ? 0 : this.airborne + dt;
    // Aerodynamic drag.
    const sp = Math.hypot(v[0], v[1], v[2]);
    const drag = 0.5 * 1.2 * SPEC.dragArea * sp;
    F[0] -= v[0] * drag;
    F[1] -= v[1] * drag;
    F[2] -= v[2] * drag;

    // ---- Integrate (semi-implicit Euler).
    for (let k = 0; k < 3; k++) v[k] += (F[k] / m) * dt;
    const dw = this.applyInvInertia(T, this.b);
    for (let k = 0; k < 3; k++) w[k] += dw[k] * dt;
    // Gentle angular damping keeps the body from ringing.
    const ad = Math.exp(-dt * 0.4);
    for (let k = 0; k < 3; k++) w[k] *= ad;
    for (let k = 0; k < 3; k++) p[k] += v[k] * dt;
    this.integrateRotation(dt);

    // ---- Collisions.
    const hit = this.collide();
    ev.impact = hit.impact;
    ev.scrape = hit.scrape;
    this.scrape = Math.max(this.scrape - dt * 3, hit.scrape);
    return ev;
  }

  private applyInvInertia(tw: number[], out: number[]): number[] {
    const l = rotInv(this.q, tw[0], tw[1], tw[2], this.c);
    return rot(this.q, l[0] * this.inv[0], l[1] * this.inv[1], l[2] * this.inv[2], out);
  }

  private integrateRotation(dt: number) {
    const [wx, wy, wz] = this.w;
    const q = this.q;
    const [x, y, z, s] = q;
    q[0] += 0.5 * dt * (wx * s + wy * z - wz * y);
    q[1] += 0.5 * dt * (wy * s + wz * x - wx * z);
    q[2] += 0.5 * dt * (wz * s + wx * y - wy * x);
    q[3] += 0.5 * dt * (-wx * x - wy * y - wz * z);
    const n = Math.hypot(q[0], q[1], q[2], q[3]);
    for (let k = 0; k < 4; k++) q[k] /= n;
  }

  /** Impulse at a world-space point with contact normal n; returns the impulse magnitude. */
  private impulse(px: number, py: number, pz: number, nx: number, ny: number, nz: number, depth: number, restitution: number, friction: number): number {
    const { p, v, w } = this;
    const rx = px - p[0];
    const ry = py - p[1];
    const rz = pz - p[2];
    const vx = v[0] + (w[1] * rz - w[2] * ry);
    const vy = v[1] + (w[2] * rx - w[0] * rz);
    const vz = v[2] + (w[0] * ry - w[1] * rx);
    const vn = vx * nx + vy * ny + vz * nz;
    // Push out of penetration directly; a little at a time keeps stacked contacts calm.
    const corr = Math.max(0, depth - 0.01) * 0.6;
    p[0] += nx * corr;
    p[1] += ny * corr;
    p[2] += nz * corr;
    if (vn >= 0) return 0;
    const m = SPEC.mass;
    const rn = [ry * nz - rz * ny, rz * nx - rx * nz, rx * ny - ry * nx];
    const k = this.applyInvInertia(rn, [0, 0, 0]);
    const ang = (k[1] * rz - k[2] * ry) * nx + (k[2] * rx - k[0] * rz) * ny + (k[0] * ry - k[1] * rx) * nz;
    const j = (-(1 + restitution) * vn) / (1 / m + ang);
    // Tangential friction impulse, capped by Coulomb.
    let tx = vx - vn * nx;
    let ty = vy - vn * ny;
    let tz = vz - vn * nz;
    const tl = Math.hypot(tx, ty, tz);
    let jt = 0;
    if (tl > 1e-4) {
      tx /= tl;
      ty /= tl;
      tz /= tl;
      jt = Math.min(friction * j, tl * m * 0.25);
    }
    const ix = nx * j - tx * jt;
    const iy = ny * j - ty * jt;
    const iz = nz * j - tz * jt;
    v[0] += ix / m;
    v[1] += iy / m;
    v[2] += iz / m;
    const dw = this.applyInvInertia([ry * iz - rz * iy, rz * ix - rx * iz, rx * iy - ry * ix], [0, 0, 0]);
    w[0] += dw[0];
    w[1] += dw[1];
    w[2] += dw[2];
    return j;
  }

  private collide(): { impact: number; scrape: number } {
    let impact = 0;
    let scrape = 0;
    const { p, q } = this;
    const hw = SPEC.halfWidth;
    const pt = this.a;
    // Body vs ground: corners and edges of the box must stay above the terrain.
    const lowY = SPEC.bottom;
    const hullPts: [number, number, number][] = [];
    for (const z of [SPEC.front, SPEC.axleFront, 0, SPEC.axleRear, SPEC.rear]) {
      for (const x of [hw, -hw]) {
        hullPts.push([x, lowY, z], [x, SPEC.top, z]);
      }
    }
    for (const [x, y, z] of hullPts) {
      rot(q, x, y, z, pt);
      const wx = p[0] + pt[0];
      const wy = p[1] + pt[1];
      const wz = p[2] + pt[2];
      this.terrain.sample(wx, wz, tmpGround, wy);
      const depth = (tmpGround.y - wy) * tmpGround.ny;
      if (depth > 0) {
        const j = this.impulse(wx, wy, wz, tmpGround.nx, tmpGround.ny, tmpGround.nz, depth, 0.05, 0.5);
        impact = Math.max(impact, j / SPEC.mass);
        if (j > 0) scrape = Math.max(scrape, clamp(Math.hypot(this.v[0], this.v[2]) / 8, 0.2, 1));
      }
    }

    // Body vs parapet walls, using points around the footprint at bumper height.
    if (this.colliders) {
      const walls = this.colliders.wallsNear(p[0], p[2], 8, wallsTmp);
      if (walls.length) {
        for (const z of [SPEC.front, SPEC.front - 1.5, SPEC.axleFront, 1, -1, SPEC.axleRear, SPEC.rear + 1.5, SPEC.rear]) {
          for (const x of [hw, -hw]) {
            rot(q, x, SPEC.bottom + 0.3, z, pt);
            const wx = p[0] + pt[0];
            const wy = p[1] + pt[1];
            const wz = p[2] + pt[2];
            for (const wl of walls) {
              if (wy > wl.y + wl.h + 0.6 || wy < wl.y - 1.5) continue;
              const sd = (wx - wl.ax) * wl.nx + (wz - wl.az) * wl.nz;
              if (sd >= 0 || sd < -0.9) continue;
              const along = ((wx - wl.ax) * (wl.bx - wl.ax) + (wz - wl.az) * (wl.bz - wl.az)) / wl.len;
              if (along < -0.05 || along > wl.len + 0.05) continue;
              // Only walls we approach from the road side.
              const comSide = (p[0] - wl.ax) * wl.nx + (p[2] - wl.az) * wl.nz;
              if (comSide < 0) continue;
              const j = this.impulse(wx, wy, wz, wl.nx, 0, wl.nz, -sd, 0.12, 0.35);
              impact = Math.max(impact, j / SPEC.mass);
              scrape = Math.max(scrape, clamp(Math.hypot(this.v[0], this.v[2]) / 10, 0.25, 1));
            }
          }
        }
      }
      // Trees and boulders as vertical cylinders against the body box.
      const circles = this.colliders.circlesNear(p[0], p[2], 7, circlesTmp);
      for (const c of circles) {
        const l = rotInv(q, c.x - p[0], 0, c.z - p[2], pt);
        const lx = l[0];
        const lz = l[2];
        const ex = hw + c.r - Math.abs(lx);
        const ezF = SPEC.front + c.r - lz;
        const ezR = lz - (SPEC.rear - c.r);
        if (ex <= 0 || ezF <= 0 || ezR <= 0) continue;
        if (p[1] + SPEC.bottom > c.y + c.h || p[1] + SPEC.top < c.y - 0.5) continue;
        // Push out along the shallowest axis.
        let nxL = 0;
        let nzL = 0;
        let depth: number;
        let cxL = lx;
        let czL = lz;
        if (ex < ezF && ex < ezR) {
          nxL = lx > 0 ? -1 : 1;
          depth = ex;
          cxL = Math.sign(lx) * hw;
        } else if (ezF < ezR) {
          nzL = -1;
          depth = ezF;
          czL = SPEC.front;
        } else {
          nzL = 1;
          depth = ezR;
          czL = SPEC.rear;
        }
        const n = rot(q, nxL, 0, nzL, this.b);
        const nl = Math.hypot(n[0], n[2]) || 1;
        const cp = rot(q, cxL, SPEC.bottom + 0.6, czL, this.c);
        const j = this.impulse(p[0] + cp[0], p[1] + cp[1], p[2] + cp[2], n[0] / nl, 0, n[2] / nl, depth, 0.15, 0.4);
        impact = Math.max(impact, j / SPEC.mass);
      }
    }

    // Soft world edge.
    for (const [axis, sign, limit] of [[0, 1, PLAY.maxX], [0, -1, -PLAY.minX], [2, 1, PLAY.maxZ], [2, -1, -PLAY.minZ]] as const) {
      const over = p[axis] * sign - limit;
      if (over > 0) {
        const n = [0, 0, 0];
        n[axis] = -sign;
        this.impulse(p[0], p[1], p[2], n[0], 0, n[2], over, 0.2, 0.2);
      }
    }
    return { impact, scrape };
  }
}
