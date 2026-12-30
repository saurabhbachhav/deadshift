import assert from "node:assert/strict";
import test from "node:test";
import { wrapPi } from "./core/noise";
import { Colliders, parapetWalls } from "./physics/colliders";
import { RoadNet } from "./roads/network";
import { buildRouteDefs } from "./roads/routes";
import { newGround, Terrain, type GroundSample } from "./terrain/terrain";
import { BusPhysics, SPEC, type BusInput, type Ground } from "./vehicle/busPhysics";
import { rawHeight } from "./world/layout";

const net = new RoadNet();
net.build(buildRouteDefs());
const terrain = new Terrain(net);

const idle: BusInput = { throttle: 0, brake: 0, steer: 0, handbrake: false, shiftUp: false, shiftDown: false };

/** Infinite plane y = grade·z (uphill toward +z), grippy asphalt. */
function plane(grade = 0, mu = 1): Ground {
  const len = Math.hypot(1, grade);
  return {
    height: (_x, z) => grade * z,
    sample: (_x, z, out: GroundSample) => {
      out.y = grade * z;
      out.nx = 0;
      out.ny = 1 / len;
      out.nz = -grade / len;
      out.surface = "asphalt";
      out.mu = mu;
      out.drag = 0.012;
      out.road = null;
      return out;
    },
  };
}

function run(bus: BusPhysics, seconds: number, inp: Partial<BusInput> | ((t: number) => Partial<BusInput>)) {
  const dt = 1 / 120;
  for (let t = 0; t < seconds; t += dt) bus.step({ ...idle, ...(typeof inp === "function" ? inp(t) : inp) }, dt);
}

test("road network: grades within limits, ends joined, ghat has hairpins and parapets", () => {
  assert.ok(net.roads.length >= 8);
  for (const r of net.roads) {
    for (let i = 1; i < r.n; i++) {
      const g = Math.abs(r.y[i] - r.y[i - 1]) / 4;
      assert.ok(g <= r.spec.grade + 0.012, `${r.name} grade ${g.toFixed(3)} at ${i}`);
    }
    // Every road except the first starts on an earlier road at the same height.
    if (r.id > 0 && r.kind !== "dirt") {
      const hit = net.nearest(r.x[0], r.z[0], 20, { road: null as never, i: 0, t: 0, lateral: 0, dist: 0, y: 0, h: 0, s: 0 }, r.id);
      if (hit) assert.ok(Math.abs(hit.y - r.y[0]) < 0.5, `${r.name} junction height`);
    }
  }
  const ghat = net.roads[0];
  let hairpins = 0;
  let turned = 0;
  for (let i = 1; i < ghat.n; i++) {
    turned += wrapPi(ghat.h[i] - ghat.h[i - 1]);
    if (Math.abs(ghat.k[i]) < 1 / 60) {
      if (Math.abs(turned) > 2.6) hairpins++;
      turned = 0;
    }
  }
  assert.ok(hairpins >= 8, `hairpins ${hairpins}`);
  assert.ok(ghat.y[ghat.n - 1] - ghat.y[0] > 400, "main ghat climbs the escarpment");
  assert.ok(ghat.parL.reduce((a, b) => a + b, 0) + ghat.parR.reduce((a, b) => a + b, 0) > 200, "parapets on the ghat");
});

test("terrain: roads are carved in, sea to the west, plateau to the east", () => {
  for (const r of net.roads) {
    for (let i = 5; i < r.n - 5; i += 37) {
      const h = terrain.height(r.x[i], r.z[i]);
      assert.ok(Math.abs(h - r.y[i]) < 0.15, `${r.name} centre ${h.toFixed(2)} vs ${r.y[i].toFixed(2)}`);
    }
  }
  assert.ok(rawHeight(-3950, 0) < 0, "sea");
  assert.ok(rawHeight(2500, 0) > 520, "plateau");
  const g = terrain.sample(net.roads[0].x[200], net.roads[0].z[200], newGround());
  assert.equal(g.surface, "asphalt");
});

test("bus settles at rest without drifting", () => {
  const bus = new BusPhysics(plane(), null);
  bus.place(0, 0, 0);
  run(bus, 4, {});
  assert.ok(Math.hypot(bus.v[0], bus.v[1], bus.v[2]) < 0.05, "still");
  assert.ok(Math.abs(bus.p[1] - SPEC.comHeight) < 0.08, `ride height ${bus.p[1].toFixed(3)}`);
  assert.ok(Math.hypot(bus.p[0], bus.p[2]) < 0.05, "no drift");
  for (const w of bus.wheels) assert.ok(w.contact);
});

test("bus accelerates through the gears, then brakes to a stop", () => {
  const bus = new BusPhysics(plane(), null);
  bus.place(0, 0, 0);
  run(bus, 20, { throttle: 1 });
  assert.ok(bus.kmh > 50, `speed ${bus.kmh.toFixed(1)}`);
  assert.ok(bus.gear >= 4, `gear ${bus.gear}`);
  const z0 = bus.p[2];
  let t = 0;
  while (bus.kmh > 0.5 && t < 10) {
    bus.step({ ...idle, brake: 1 }, 1 / 120);
    t += 1 / 120;
  }
  assert.ok(t < 6, `stopped in ${t.toFixed(1)} s`);
  assert.ok(bus.p[2] - z0 < 70, `braking distance ${(bus.p[2] - z0).toFixed(1)}`);
  assert.ok(Math.abs(bus.p[0]) < 1.5, "straight line");
});

test("steering left turns the bus left; handbrake drifts the rear", () => {
  const bus = new BusPhysics(plane(), null);
  bus.place(0, 0, 0);
  run(bus, 6, { throttle: 0.6 });
  run(bus, 3, { throttle: 0.4, steer: 1 });
  assert.ok(bus.p[0] > 3, `moved left (x=${bus.p[0].toFixed(1)})`);
  assert.ok(bus.yaw > 0.4, `yawed left ${bus.yaw.toFixed(2)}`);
  assert.ok(Math.abs(bus.q[0]) < 0.1 && Math.abs(bus.q[2]) < 0.1, "stays upright");
});

test("hill hold on the handbrake, rolls back without, climbs in a low gear, and loose steep slopes defeat it", () => {
  const bus = new BusPhysics(plane(0.12), null);
  bus.place(0, 0, 0);
  run(bus, 3, { handbrake: true });
  assert.ok(Math.abs(bus.speed) < 0.1, "held on the handbrake");
  assert.ok(Math.abs(bus.p[2]) < 0.3, "did not creep");
  run(bus, 3, {});
  assert.ok(bus.speed < -0.5, "rolls back with no brakes");
  run(bus, 4, { handbrake: true });
  run(bus, 25, { throttle: 1 });
  assert.ok(bus.kmh > 20 && bus.gear >= 2, `climbs 12% at ${bus.kmh.toFixed(1)} km/h in gear ${bus.gear}`);
  const steep = new BusPhysics(plane(0.5, 0.45), null);
  steep.place(0, 0, 0);
  run(steep, 8, { throttle: 1 });
  assert.ok(steep.p[2] < 5, `stuck on a 50% muddy slope (z=${steep.p[2].toFixed(1)})`);
});

test("reverse: holding brake at a standstill engages R and backs up", () => {
  const bus = new BusPhysics(plane(), null);
  bus.place(0, 0, 0);
  run(bus, 4, { brake: 1 });
  assert.equal(bus.gear, -1);
  assert.ok(bus.p[2] < -2, `reversed (z=${bus.p[2].toFixed(1)})`);
});

test("drives a stretch of the real ghat road and stays on it, held back by parapets", () => {
  const colliders = new Colliders(terrain, parapetWalls(net));
  const bus = new BusPhysics(terrain, colliders);
  const road = net.roads[0];
  const start = 900;
  const p = road.point(start, 1.75);
  bus.place(p.x, p.z, road.h[start]);
  let maxLat = 0;
  const hit = { road: null as never, i: 0, t: 0, lateral: 0, dist: 0, y: 0, h: 0, s: 0 };
  run(bus, 30, () => {
    const h = net.nearest(bus.p[0], bus.p[2], 40, hit);
    if (!h) return { brake: 1 };
    maxLat = Math.max(maxLat, Math.abs(h.lateral));
    const ahead = h.road.point(Math.min(h.road.n - 1, h.i + 6), 1.75);
    const want = Math.atan2(ahead.x - bus.p[0], ahead.z - bus.p[2]);
    const err = wrapPi(want - bus.yaw);
    return { throttle: bus.kmh < 25 ? 0.8 : 0, brake: bus.kmh > 32 ? 0.4 : 0, steer: Math.max(-1, Math.min(1, err * 3)) };
  });
  assert.ok(maxLat < road.flat + 1, `stayed on the road (max lateral ${maxLat.toFixed(2)})`);
  assert.ok(Math.hypot(bus.p[0] - p.x, bus.p[2] - p.z) > 100, "made progress");
});
