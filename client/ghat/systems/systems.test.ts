import assert from "node:assert/strict";
import test from "node:test";
import { RoadNet } from "../roads/network";
import { buildRouteDefs } from "../roads/routes";
import { Terrain } from "../terrain/terrain";
import { regionProgram } from "../regions/registry";
import { PLACES } from "../world/layout";
import { Career, START_MONEY } from "./career";
import { burnRate, DIESEL_PER_L, refuelStep, repairStep, REPAIR_FULL, TANK_L } from "./care";
import { buildDepots } from "./depots";
import { CHECK_LIMIT_KMH, judge, Police, RUSH_FINE } from "./police";
import { buildServices, SERVICE_DEFS, Trip } from "./services";
import { type Contact, laneOffset, TrafficSim, VEHICLE_KINDS } from "./traffic/sim";

const net = new RoadNet();
net.build(buildRouteDefs());
const terrain = new Terrain(net);
const depots = buildDepots(terrain.settlements.sites, net);

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("depots: every town and village has a stand; pumps, garages and checkposts sit in the lane", () => {
  for (const p of PLACES) {
    if (p.kind !== "town" && p.kind !== "village") continue;
    if (regionProgram(p.id) && !regionProgram(p.id)!.includes("busStand")) continue;
    assert.ok(depots.some((d) => d.kind === "stand" && d.place === p.id), `${p.name} has a bus stop`);
  }
  assert.ok(depots.filter((d) => d.kind === "pump").length >= 4, "at least four petrol pumps");
  assert.ok(depots.filter((d) => d.kind === "garage").length >= 3, "at least three garages");
  assert.equal(depots.filter((d) => d.kind === "checkpost").length, 3, "three police checkposts");
  for (const d of depots) {
    const r = net.roads[d.road];
    const off = Math.hypot(d.x - r.x[d.i], d.z - r.z[d.i]);
    assert.ok(off < r.spec.hw, `${d.name} stop point is on the carriageway (${off.toFixed(1)} m)`);
    assert.ok(Math.hypot(d.site.x - d.x, d.site.z - d.z) < 30, `${d.name} is beside its building`);
  }
});

test("services: every route resolves to bus stands and a trip pays fares and a comfort bonus", () => {
  const services = buildServices(depots);
  assert.equal(services.length, SERVICE_DEFS.length, "all services have stands at every stop");
  const svc = services.find((s) => s.stops.length >= 3)!;
  const trip = new Trip(svc, seeded(7));
  let fares = 0;
  let finished: { bonus: number; comfort: number } | null = null;
  for (let k = 0; k < svc.stops.length; k++) {
    const stop = svc.stops[k];
    // Arrive, stop, wait for everyone, then pull away.
    for (let t = 0; t < 40 && !trip.done && trip.next === k; t++) {
      const tick = trip.update(0.5, { x: stop.x, z: stop.z, kmh: 0 });
      fares += tick.fares;
      finished ??= tick.finished;
      if (trip.ready && trip.next === k && !trip.isLast) {
        trip.jolt(5);
        const go = trip.update(0.1, { x: stop.x, z: stop.z, kmh: 20 });
        fares += go.fares;
      }
    }
    if (k === 0) assert.ok(trip.aboard.length > 0, "passengers boarded at the first stand");
  }
  assert.ok(trip.done, "trip finished at the last stand");
  assert.equal(trip.aboard.length, 0, "everyone got off by the last stand");
  assert.ok(fares > 0 && fares === trip.earned, `fares were paid (${fares})`);
  assert.ok(finished && finished.bonus > 0 && finished.comfort < 100, "comfort bonus paid, reduced by rough driving");
  // Pulling away mid-boarding strands the queue and costs comfort.
  const t2 = new Trip(svc, seeded(3));
  t2.update(0.1, { x: svc.stops[0].x, z: svc.stops[0].z, kmh: 0 });
  const tick = t2.update(0.1, { x: svc.stops[0].x, z: svc.stops[0].z, kmh: 30 });
  assert.ok(tick.messages.some((m) => m.includes("left waiting")) && t2.comfort < 100 && t2.next === 1);
});

test("fuel and garage: burn rate, pump bills and repairs respect the wallet", () => {
  const flatOut = burnRate(1, 2400);
  const idle = burnRate(0, 650);
  assert.ok(idle > 0 && idle < flatOut, "idling burns a little, flat out burns a lot");
  assert.ok(TANK_L / flatOut / 60 > 40, `a full tank lasts over 40 min flat out (${(TANK_L / flatOut / 60).toFixed(0)} min)`);
  const s = { fuel: 10, damage: 0.5 };
  let spent = 0;
  for (let i = 0; i < 400; i++) spent += refuelStep(s, 1000 - spent, 0.1).cost;
  assert.ok(Math.abs(spent - 1000) < 1 && Math.abs(s.fuel - (10 + 1000 / DIESEL_PER_L)) < 0.05, "fills only what ₹1000 buys");
  const broke = { fuel: 0, damage: 0.5 };
  assert.equal(refuelStep(broke, -50, 1).litres, 0, "no diesel on credit");
  let rs = 0;
  for (let i = 0; i < 400; i++) rs += repairStep(s, 99999, 0.1).cost;
  assert.ok(s.damage < 0.002 && Math.abs(rs - 0.5 * REPAIR_FULL) < 1, "full repair costs half of REPAIR_FULL from 0.5 damage");
});

test("police: rushing a checkpost is fined, a slow pass is not", () => {
  assert.equal(judge(CHECK_LIMIT_KMH + 10, 0).fine, RUSH_FINE);
  assert.equal(judge(CHECK_LIMIT_KMH - 5, 0).fine, 0);
  assert.ok(judge(10, 0.9).fine > 0, "an unroadworthy bus is fined");
  const police = new Police(depots);
  const d = police.posts[0].depot;
  const fx = Math.sin(d.h);
  const fz = Math.cos(d.h);
  const verdicts = [];
  for (let s = -20; s <= 20; s += 2) verdicts.push(...police.update(0.1, d.x + fx * s, d.z + fz * s, 60, 0));
  assert.equal(verdicts.length, 1, "one verdict per pass");
  assert.equal(verdicts[0].fine, RUSH_FINE);
});

test("traffic: vehicles keep to their lane, respect curves and stop for the bus", () => {
  const sim = new TrafficSim(net, seeded(11));
  const far = { p: [99999, 0, 99999], v: [0, 0, 0], yaw: 0, mass: 10500 };
  const c = net.roads[0];
  const cx = c.x[Math.floor(c.n / 2)];
  const cz = c.z[Math.floor(c.n / 2)];
  sim.setCount(20, cx, cz);
  assert.equal(sim.vehicles.length, 20);
  const contacts: Contact[] = [];
  for (let t = 0; t < 60 * 20; t++) sim.update(1 / 20, far, cx, cz, contacts);
  for (const v of sim.vehicles) {
    const r = net.roads[v.road];
    assert.ok(v.s >= 0 && v.s <= r.n - 1, "on its road");
    const i = Math.round(v.s);
    const off = Math.hypot(v.x - r.x[i], v.z - r.z[i]);
    assert.ok(off < laneOffset(r) + 4.5, `${v.kind} near its lane on ${r.name} (${off.toFixed(1)} m)`);
    assert.ok(v.speed <= VEHICLE_KINDS[v.kind].cruise + 0.01, "no faster than cruise");
  }
  assert.equal(contacts.length, 0, "no contacts with a bus that isn't there");

  // A bus parked in the lane ahead: the car stops short of it.
  const v = sim.vehicles[0];
  const r = net.roads[v.road];
  const ahead = Math.min(r.n - 3, Math.max(2, Math.round(v.s + v.dir * 10)));
  const lat = laneOffset(r) * v.dir;
  const p = r.point(ahead, lat);
  const bus = { p: [p.x, p.y + 1.2, p.z], v: [0, 0, 0], yaw: v.yaw, mass: 10500 };
  v.speed = 8;
  for (let t = 0; t < 20 * 10; t++) sim.update(1 / 20, bus, p.x, p.z, contacts);
  const gap = Math.hypot(v.x - p.x, v.z - p.z);
  if (v.road === r.id) assert.ok(gap > 4 && v.speed < 0.5, `stopped behind the bus (${gap.toFixed(1)} m, ${v.speed.toFixed(1)} m/s)`);
});

test("career: earnings, fines and discoveries persist", () => {
  const store = new Map<string, string>();
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  } as unknown as Storage;
  const a = new Career(storage);
  assert.equal(a.money, START_MONEY);
  a.pay(250, "fare");
  a.pay(-500, "fine");
  assert.ok(a.discover("ambeghat") && !a.discover("ambeghat"));
  a.save();
  const b = new Career(storage);
  assert.equal(b.money, START_MONEY - 250);
  assert.equal(b.stats.fines, 500);
  assert.equal(b.stats.finesCount, 1);
  assert.ok(b.isDiscovered("ambeghat"));
});
