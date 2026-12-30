import assert from "node:assert/strict";
import test from "node:test";
import { wrapPi } from "./core/noise";
import { Colliders, parapetWalls, siteWalls, structureWalls } from "./physics/colliders";
import { newHit, RoadNet, STRUCT_BRIDGE, STRUCT_TUNNEL, TUNNEL_HEIGHT } from "./roads/network";
import { buildRouteDefs } from "./roads/routes";
import { newGround, Terrain, type GroundSample } from "./terrain/terrain";
import { BusPhysics, SPEC, type BusInput, type Ground } from "./vehicle/busPhysics";
import { FOOTPRINTS } from "./world/kit/buildings";
import { PLACES, rawHeight } from "./world/layout";
import { SITE_FOOTPRINTS, siteOutline } from "./world/settlements";
import { getFalls, getRivers, riverAt } from "./world/rivers";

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
      // Wheels feel the road everywhere: carved land, bridge decks and tunnel floors alike.
      const g = terrain.sample(r.x[i], r.z[i], newGround(), r.y[i] + 1);
      assert.ok(Math.abs(g.y - r.y[i]) < 0.15, `${r.name} centre ${g.y.toFixed(2)} vs ${r.y[i].toFixed(2)} (struct ${r.struct[i]})`);
      if (r.struct[i - 1] || r.struct[i] || r.struct[i + 1]) continue;
      const h = terrain.height(r.x[i], r.z[i]);
      assert.ok(Math.abs(h - r.y[i]) < 0.15, `${r.name} land ${h.toFixed(2)} vs ${r.y[i].toFixed(2)}`);
    }
  }
  assert.ok(rawHeight(-3950, 0) < 0, "sea");
  assert.ok(rawHeight(2500, 0) > 520, "plateau");
  const g = terrain.sample(net.roads[0].x[200], net.roads[0].z[200], newGround(), net.roads[0].y[200] + 1);
  assert.equal(g.surface, "asphalt");
});

test("rivers and structures: falls drop off the escarpment, every crossing is bridged, tunnels bore through", () => {
  const falls = getFalls();
  assert.equal(falls.length, 2);
  for (const f of falls) assert.ok(f.topY - f.bottomY > 60, `${f.name} drop ${(f.topY - f.bottomY).toFixed(0)}`);
  for (const rv of getRivers()) {
    for (let i = 1; i < rv.n; i++) assert.ok(rv.y[i] <= rv.y[i - 1] + 1e-6, `${rv.name} water runs downhill at ${i}`);
    assert.ok(rv.y[rv.n - 1] <= 0.01, `${rv.name} reaches the sea`);
  }
  let bridges = 0;
  let tunnels = 0;
  for (const r of net.roads) {
    for (let i = 0; i < r.n; i++) {
      if (r.struct[i] && (i === 0 || r.struct[i - 1] !== r.struct[i])) r.struct[i] === STRUCT_TUNNEL ? tunnels++ : bridges++;
      const river = riverAt(r.x[i], r.z[i]);
      if (river && river.d < river.halfW) {
        assert.ok(r.struct[i] === STRUCT_BRIDGE || r.kind === "dirt", `${r.name} fords a river at ${i}`);
        assert.ok(r.y[i] > river.waterY + 3, `${r.name} deck clears the water at ${i}`);
      }
      if (r.struct[i] === STRUCT_TUNNEL) {
        assert.ok(rawHeight(r.x[i], r.z[i]) > r.y[i] + TUNNEL_HEIGHT + 2, `${r.name} tunnel has a roof at ${i}`);
      }
    }
  }
  assert.ok(tunnels >= 1, `tunnels ${tunnels}`);
  assert.ok(bridges >= 4, `bridges ${bridges}`);
  // Inside a tunnel the floor is the road, not the mountain above.
  const r = net.roads.find((q) => q.struct.includes(STRUCT_TUNNEL))!;
  const i = r.struct.indexOf(STRUCT_TUNNEL) + 4;
  assert.ok(Math.abs(terrain.floor(r.x[i], r.z[i], r.y[i] + 2) - r.y[i]) < 0.01, "tunnel floor");
  assert.ok(terrain.ceiling(r.x[i], r.z[i], r.y[i] + 2) < rawHeight(r.x[i], r.z[i]), "tunnel crown below the hill");
  assert.ok(terrain.floor(r.x[i], r.z[i], rawHeight(r.x[i], r.z[i]) + 5) > r.y[i] + 20, "hilltop above");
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

/** Follows one road from sample `start`, returning how far it got and how far the body strayed from the road height. */
function followRoad(road: (typeof net.roads)[number], start: number, seconds: number) {
  const colliders = new Colliders(terrain, [...parapetWalls(net), ...structureWalls(net)]);
  const bus = new BusPhysics(terrain, colliders);
  const p = road.point(start, 1.75);
  bus.place(p.x, p.z, road.h[start], p.y + 1);
  let maxDy = 0;
  let reached = start;
  const hit = { road: null as never, i: 0, t: 0, lateral: 0, dist: 0, y: 0, h: 0, s: 0 };
  run(bus, seconds, () => {
    const h = net.nearest(bus.p[0], bus.p[2], 40, hit);
    if (!h || h.road !== road) return { brake: 1 };
    reached = Math.max(reached, h.i);
    maxDy = Math.max(maxDy, Math.abs(bus.p[1] - SPEC.comHeight - h.y));
    const ahead = road.point(Math.min(road.n - 1, h.i + 6), 1.75);
    const err = wrapPi(Math.atan2(ahead.x - bus.p[0], ahead.z - bus.p[2]) - bus.yaw);
    return { throttle: bus.kmh < 30 ? 0.8 : 0, brake: bus.kmh > 38 ? 0.4 : 0, steer: Math.max(-1, Math.min(1, err * 3)) };
  });
  return { reached, maxDy };
}

test("settlements: every town and village is built up, off the roads, on level pads, and walled", () => {
  assert.deepEqual(SITE_FOOTPRINTS, FOOTPRINTS, "settlement footprints match the building kit");
  const { sites } = terrain.settlements;
  for (const p of PLACES) {
    if (p.kind !== "town" && p.kind !== "village") continue;
    const kinds = sites.filter((s) => s.place === p.id).map((s) => s.kind);
    assert.ok(kinds.includes("busStand") && kinds.length >= 10, `${p.name} has a bus stand and buildings (${kinds.length})`);
  }
  const hit = newHit();
  for (const s of sites) {
    for (const [x, z] of siteOutline(s)) {
      const r = net.nearest(x, z, 30, hit);
      assert.ok(!r || r.dist > r.road.flat, `${s.kind} at ${s.place} clear of ${r?.road.name}`);
      // Plinths reach 0.8 m below the floor; the pad must stay well within that.
      assert.ok(Math.abs(terrain.height(x, z) - s.y) < 0.5, `${s.kind} at ${s.place} sits on its pad`);
    }
  }
  assert.equal(siteWalls(terrain.settlements).length, sites.length * 4);
  // Driving straight into a building (here on level ground) is stopped by its walls.
  const shop = { ...sites.find((s) => s.place === "ambeghat" && s.kind === "busStand")!, y: 0 };
  const bus = new BusPhysics(plane(), new Colliders(terrain, siteWalls({ sites: [shop] })));
  const fx = Math.sin(shop.rot);
  const fz = Math.cos(shop.rot);
  const start = 30;
  bus.place(shop.x + fx * start, shop.z + fz * start, Math.atan2(-fx, -fz));
  run(bus, 8, { throttle: 0.6 });
  const left = (bus.p[0] - shop.x) * fx + (bus.p[2] - shop.z) * fz;
  assert.ok(left > SITE_FOOTPRINTS.busStand.halfD, `bus stopped outside the bus stand (${left.toFixed(2)} m from its centre)`);
  assert.ok(left < SITE_FOOTPRINTS.busStand.halfD + SPEC.front + 2, `bus drove up to the bus stand (${left.toFixed(2)} m)`);
});

test("drives over a river bridge and through a tunnel", () => {
  for (const kind of [STRUCT_BRIDGE, STRUCT_TUNNEL]) {
    const road = net.roads.find((r) => r.struct.some((s, i) => s === kind && (kind === STRUCT_TUNNEL || !!riverAt(r.x[i], r.z[i]))))!;
    let a = road.struct.findIndex((s, i) => s === kind && (kind === STRUCT_TUNNEL || !!riverAt(road.x[i], road.z[i])));
    while (a > 0 && road.struct[a - 1] === kind) a--;
    let b = a;
    while (b + 1 < road.n && road.struct[b + 1] === kind) b++;
    const { reached, maxDy } = followRoad(road, Math.max(2, a - 6), 30);
    assert.ok(reached > b + 5, `${road.name}: got through the ${kind === STRUCT_BRIDGE ? "bridge" : "tunnel"} (${reached} of ${b})`);
    assert.ok(maxDy < 1.2, `${road.name}: stayed on the deck/floor (${maxDy.toFixed(2)} m)`);
  }
});
