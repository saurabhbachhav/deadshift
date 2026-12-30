import { clamp, lerp, wrapPi } from "./noise";
import { EDGE, LANE, ROAD_HALF, newProjection, type Projection, type Road } from "./road";

export const BUS = {
  mass: 9500,
  wheelbase: 6.2,
  halfWidth: 1.25,
  maxPower: 235000,
  /** Max tractive force per gear (N). */
  gearForce: [0, 30000, 20500, 14500, 10500, 8000],
  /** Road speed at red line for each gear (km/h). */
  gearTop: [0, 22, 38, 56, 74, 96],
  reverseForce: 16000,
  reverseTop: 16,
  topSpeed: 90,
  idleRpm: 700,
  redRpm: 2600,
};

export interface BusInput {
  throttle: number;
  brake: number;
  /** -1..1, positive steers left. */
  steer: number;
  handbrake: boolean;
}

export interface BusEvents {
  /** Impact strength 0..1 from hitting a parapet or the rock face. */
  bump: number;
  /** +1 upshift, -1 downshift. */
  shift: number;
  /** True once the bus has been falling long enough to reset. */
  fell: boolean;
}

export interface BusState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  yawRate: number;
  steer: number;
  gear: number;
  rpm: number;
  shiftCool: number;
  slip: number;
  scrape: number;
  pitch: number;
  roll: number;
  pitchVel: number;
  rollVel: number;
  accel: number;
  falling: boolean;
  fallT: number;
  vy: number;
  roadId: number;
  proj: Projection;
  odometer: number;
  braking: boolean;
  reversing: boolean;
}

export function spawnState(road: Road, id: number): BusState {
  const p = road.pointAt(id, LANE);
  const proj = newProjection();
  road.project(p.x, p.z, id, proj);
  return {
    x: p.x, y: p.y, z: p.z, yaw: p.h, speed: 0, yawRate: 0, steer: 0, gear: 1, rpm: BUS.idleRpm, shiftCool: 0,
    slip: 0, scrape: 0, pitch: 0, roll: 0, pitchVel: 0, rollVel: 0, accel: 0, falling: false, fallT: 0, vy: 0,
    roadId: id, proj, odometer: 0, braking: false, reversing: false,
  };
}

export function respawn(st: BusState, road: Road) {
  const odo = st.odometer;
  const id = Math.max(road.first.id + 2, st.roadId - 8);
  Object.assign(st, spawnState(road, id));
  st.odometer = odo;
}

function spring(pos: number, vel: number, target: number, k: number, c: number, dt: number): [number, number] {
  const a = (target - pos) * k - vel * c;
  vel += a * dt;
  return [pos + vel * dt, vel];
}

const G = 9.81;

export function stepBus(st: BusState, inp: BusInput, road: Road, dt: number): BusEvents {
  const ev: BusEvents = { bump: 0, shift: 0, fell: false };

  if (st.falling) {
    st.fallT += dt;
    st.vy -= G * dt;
    st.y += st.vy * dt;
    st.x += Math.sin(st.yaw) * st.speed * dt;
    st.z += Math.cos(st.yaw) * st.speed * dt;
    st.pitch += dt * 0.35 * Math.sign(st.speed || 1);
    st.roll += dt * 0.5 * (st.proj.lateral > 0 ? 1 : -1);
    const ground = road.terrainHeight(st.x, st.z);
    if (st.y < ground) {
      st.y = ground;
      st.vy = 0;
      st.speed *= 0.5;
    }
    if (st.fallT > 1.7) ev.fell = true;
    return ev;
  }

  const v = st.speed;
  const kmh = Math.abs(v) * 3.6;

  // Steering: big lock when crawling around hairpins, tight at speed.
  const maxLock = lerp(0.6, 0.09, clamp(kmh / 85, 0, 1));
  st.steer += clamp(inp.steer * maxLock - st.steer, -dt * 1.5, dt * 1.5);

  // Pedals: brake doubles as reverse once stopped, throttle brakes a reversing bus.
  let drive = 0;
  let brake = 0;
  st.reversing = false;
  if (inp.throttle > 0) {
    if (v < -0.3) brake = inp.throttle;
    else drive = inp.throttle;
  }
  if (inp.brake > 0) {
    if (v > 0.3) brake = Math.max(brake, inp.brake);
    else if (inp.throttle === 0) {
      drive = -inp.brake;
      st.reversing = true;
    }
  }
  st.braking = brake > 0.05;

  // Automatic gearbox.
  st.shiftCool = Math.max(0, st.shiftCool - dt);
  if (drive < 0 || v < -0.3) {
    st.gear = -1;
  } else {
    if (st.gear < 1) st.gear = 1;
    const ratio = kmh / BUS.gearTop[st.gear];
    const rpmNow = BUS.idleRpm + ratio * (BUS.redRpm - BUS.idleRpm);
    if (st.shiftCool === 0 && rpmNow > 2350 && st.gear < 5) {
      st.gear++;
      st.shiftCool = 0.7;
      ev.shift = 1;
    } else if (st.shiftCool === 0 && rpmNow < 1150 && st.gear > 1) {
      st.gear--;
      st.shiftCool = 0.5;
      ev.shift = -1;
    }
  }
  const top = st.gear === -1 ? BUS.reverseTop : BUS.gearTop[Math.max(1, st.gear)];
  const targetRpm = Math.abs(v) < 0.5 && Math.abs(drive) > 0
    ? BUS.idleRpm + Math.abs(drive) * 500
    : BUS.idleRpm + clamp(kmh / top, 0, 1.05) * (BUS.redRpm - BUS.idleRpm);
  st.rpm += (targetRpm - st.rpm) * Math.min(1, dt * 8);

  let force = 0;
  const shifting = st.shiftCool > 0.45;
  if (drive > 0 && kmh < BUS.topSpeed) {
    force = drive * Math.min(BUS.gearForce[st.gear], BUS.maxPower / Math.max(Math.abs(v), 2)) * (shifting ? 0.25 : 1);
  } else if (drive < 0 && kmh < BUS.reverseTop) {
    force = drive * BUS.reverseForce;
  }

  const proj = road.project(st.x, st.z, st.roadId, st.proj);
  st.roadId = proj.id;
  const rel = wrapPi(st.yaw - proj.h);
  const slope = proj.grade * Math.cos(rel);
  const gravity = -G * Math.sin(Math.atan(slope));
  const drag = 3.3 * v * Math.abs(v);

  const a = force / BUS.mass + gravity - drag / BUS.mass;
  let nv = v + a * dt;
  // Decelerations never flip the direction of travel.
  let decel = brake * 6.8 + (inp.handbrake ? 3.6 : 0) + (Math.abs(nv) > 0.05 ? 0.11 : 0);
  if (drive === 0 && Math.abs(nv) < 1.2 && !inp.handbrake && brake === 0) decel += Math.abs(gravity) < 0.4 ? 0.6 : 0;
  const dv = decel * dt;
  if (Math.abs(nv) <= dv) {
    if (Math.abs(gravity) < 0.75 || inp.handbrake || brake > 0.3) nv = 0;
    else nv -= Math.sign(nv) * dv * 0.5;
  } else nv -= Math.sign(nv) * dv;
  st.accel = (nv - v) / dt;
  st.speed = nv;

  // Yaw from a bicycle model, limited by grip.
  let yawTarget = (nv * Math.tan(st.steer)) / BUS.wheelbase;
  const grip = inp.handbrake ? 4.2 : 5.6;
  const lat = Math.abs(nv * yawTarget);
  let slip = 0;
  if (lat > grip) {
    slip = clamp((lat - grip) / 4, 0, 1);
    yawTarget *= grip / lat;
  }
  if (inp.handbrake && Math.abs(nv) > 4) {
    yawTarget *= 1.35;
    slip = Math.max(slip, clamp(Math.abs(st.steer) * 2.2, 0, 1) * clamp(Math.abs(nv) / 12, 0, 1));
  }
  st.slip += (slip - st.slip) * Math.min(1, dt * 6);
  st.yawRate += (yawTarget - st.yawRate) * Math.min(1, dt * 5);
  st.yaw += st.yawRate * dt;
  st.x += Math.sin(st.yaw) * nv * dt;
  st.z += Math.cos(st.yaw) * nv * dt;
  st.odometer += Math.abs(nv) * dt;

  // Keep the bus between the rock face and the parapet.
  road.project(st.x, st.z, st.roadId, proj);
  st.roadId = proj.id;
  const lat2 = proj.lateral;
  const side = lat2 >= 0 ? 1 : -1;
  const wallSide = side === proj.upL;
  let limit: number;
  if (wallSide) limit = EDGE - BUS.halfWidth + 0.15;
  else if (proj.parapet) limit = EDGE - 0.35 - 0.2 - BUS.halfWidth;
  else limit = Infinity;
  st.scrape = Math.max(0, st.scrape - dt * 3);

  if (!wallSide && !proj.parapet && Math.abs(lat2) > EDGE + 0.4) {
    st.falling = true;
    st.fallT = 0;
    st.vy = 0;
    return ev;
  }
  if (proj.id <= road.first.id + 1 && proj.t === 0 && nv < 0) st.speed = 0;
  if (Math.abs(lat2) > limit) {
    const push = Math.abs(lat2) - limit;
    st.x -= Math.cos(proj.h) * push * side;
    st.z += Math.sin(proj.h) * push * side;
    const relNow = wrapPi(st.yaw - proj.h);
    const into = st.speed * Math.sin(relNow) * side;
    if (into > 0.2) {
      ev.bump = clamp(into / 7, 0, 1);
      st.speed *= 1 - clamp(into * 0.05, 0, 0.45);
      const back = st.speed >= 0 ? 0 : Math.PI;
      st.yaw -= wrapPi(relNow - back) * 0.55;
      st.yawRate *= 0.3;
    }
    st.scrape = clamp(Math.abs(st.speed) / 12, 0.15, 1);
  }

  road.project(st.x, st.z, st.roadId, proj);
  st.y = proj.y - proj.bank * proj.lateral;

  // Body motion: pitch from road and load transfer, roll from bank and cornering.
  const roadPitch = -Math.atan(slope);
  const ay = st.speed * st.yawRate;
  const offRoad = Math.abs(proj.lateral) > ROAD_HALF ? 1 : 0;
  const bumpy = Math.sin(st.odometer * 2.3) * 0.004 * offRoad + Math.sin(st.odometer * 0.9) * 0.002;
  [st.pitch, st.pitchVel] = spring(st.pitch, st.pitchVel, roadPitch + clamp(-st.accel * 0.009, -0.05, 0.05) + bumpy, 60, 9, dt);
  [st.roll, st.rollVel] = spring(st.roll, st.rollVel, -Math.atan(proj.bank) + clamp(ay * 0.016, -0.09, 0.09), 40, 6, dt);
  if (ev.bump) st.rollVel -= side * ev.bump * 0.6;
  return ev;
}
