import assert from "node:assert/strict";
import test from "node:test";
import { wrapPi } from "./core/noise";
import { RenderPose } from "./game/renderPose";
import { Colliders, parapetWalls, siteWalls, structureWalls } from "./physics/colliders";
import { newHit, RoadNet, STRUCT_BRIDGE, STRUCT_TUNNEL, TUNNEL_HEIGHT } from "./roads/network";
import { buildRouteDefs } from "./roads/routes";
import { newGround, Terrain, type GroundSample } from "./terrain/terrain";
import { BusPhysics, SPEC, type BusInput, type Ground } from "./vehicle/busPhysics";
import { FOOTPRINTS } from "./world/kit/buildings";
import { regionProgram } from "./regions/registry";
import { PLACES, rawHeight } from "./world/layout";
import { SITE_FOOTPRINTS, siteOutline, UNLEVELLED } from "./world/settlements";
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
  assert.equal(bus.gear, SPEC.gears.length, `gear ${bus.gear}`);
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
  assert.ok(bus.kmh > 25 && bus.gear === 1, `climbs 12% at ${bus.kmh.toFixed(1)} km/h in gear ${bus.gear}`);
  const steep = new BusPhysics(plane(0.5, 0.45), null);
  steep.place(0, 0, 0);
  run(steep, 8, { throttle: 1 });
  assert.ok(steep.p[2] < 5, `stuck on a 50% muddy slope (z=${steep.p[2].toFixed(1)})`);
});

test("three-speed box: 1 crawls, 2 for towns, 3 runs to 120 km/h; auto pulls away briskly", () => {
  assert.equal(SPEC.gears.length, 3);
  const tops: number[] = [];
  for (const g of [1, 2, 3]) {
    const bus = new BusPhysics(plane(), null);
    bus.place(0, 0, 0);
    bus.mode = "manual";
    let top = 0;
    let held = false;
    // Pull away in 1st and shift up by hand until gear g, then hold it flat out.
    run(bus, 90, () => {
      top = Math.max(top, bus.kmh);
      const shiftUp = !held && bus.gear < g && bus.rpm > 2400;
      held = shiftUp;
      return { throttle: 1, shiftUp };
    });
    assert.equal(bus.gear, g);
    tops.push(top);
  }
  const marks: Record<number, number> = {};
  const bus = new BusPhysics(plane(), null);
  bus.place(0, 0, 0);
  let top = 0;
  let t = 0;
  run(bus, 90, () => {
    t += 1 / 120;
    top = Math.max(top, bus.kmh);
    for (const k of [40, 60, 100]) if (!marks[k] && bus.kmh >= k) marks[k] = t;
    return { throttle: 1 };
  });
  console.log(`  gear tops ${tops.map((k) => k.toFixed(0)).join("/")} km/h; auto 0-40 ${marks[40]?.toFixed(1)} s, 0-60 ${marks[60]?.toFixed(1)} s, 0-100 ${marks[100]?.toFixed(1)} s, top ${top.toFixed(0)}`);
  assert.ok(tops[0] >= 35 && tops[0] <= 42, `gear 1 top ${tops[0].toFixed(1)}`);
  assert.ok(tops[1] >= 70 && tops[1] <= 80, `gear 2 top ${tops[1].toFixed(1)}`);
  assert.ok(tops[2] >= 115 && tops[2] <= 125, `gear 3 top ${tops[2].toFixed(1)}`);
  assert.ok(top >= 115 && top <= 125 && bus.gear === 3, `auto flat top ${top.toFixed(1)} in gear ${bus.gear}`);
  assert.ok(marks[40] <= 8, `0-40 in ${marks[40]?.toFixed(1)} s`);
  assert.ok(marks[60] <= 15, `0-60 in ${marks[60]?.toFixed(1)} s`);
  assert.ok(marks[100] <= 45, `0-100 in ${marks[100]?.toFixed(1)} s`);
});

test("every forward gear pulls away from a standstill; 3 can't start up a steep hill but never rolls back on a gentle one", () => {
  const t20: number[] = [];
  for (const [g, within] of [[1, 2], [2, 5], [3, 10]]) {
    const bus = new BusPhysics(plane(), null);
    bus.place(0, 0, 0);
    run(bus, 1, { handbrake: true });
    bus.mode = "manual";
    bus.gear = g;
    let t = 0;
    let t10 = 0;
    let reached = 0;
    run(bus, 20, () => {
      t += 1 / 120;
      if (!t10 && bus.kmh > 10) t10 = t;
      if (!reached && bus.kmh >= 20) reached = t;
      return { throttle: 1 };
    });
    t20.push(reached);
    assert.ok(t10 > 0 && t10 <= within, `gear ${g}: 0-10 km/h in ${t10.toFixed(1)} s (limit ${within} s)`);
    assert.ok(bus.rpm >= SPEC.idleRpm, `gear ${g} engine running (${bus.rpm.toFixed(0)} rpm)`);
  }
  console.log(`  0-20 km/h from rest on the flat: gear 1 ${t20[0].toFixed(1)} s, gear 2 ${t20[1].toFixed(1)} s, gear 3 ${t20[2].toFixed(1)} s`);
  assert.ok(t20[0] < t20[1] && t20[1] < t20[2], "taller gears launch slower");
  const hill = new BusPhysics(plane(0.03), null);
  hill.place(0, 0, 0);
  hill.mode = "manual";
  hill.gear = 3;
  run(hill, 30, { throttle: 1 });
  assert.ok(hill.p[2] > 20, `gear 3 creeps up 3% (z=${hill.p[2].toFixed(1)})`);
});

test("upshifting at speed keeps the bus driving once the shift is done", () => {
  for (const [to, at] of [[2, 30], [3, 60]]) {
    const bus = new BusPhysics(plane(), null);
    bus.place(0, 0, 0);
    run(bus, 60, () => ({ throttle: bus.kmh < at ? 1 : 0 }));
    bus.mode = "manual";
    bus.gear = to - 1;
    run(bus, 0.5, { throttle: 1 });
    bus.step({ ...idle, throttle: 1, shiftUp: true }, 1 / 120);
    assert.equal(bus.gear, to);
    run(bus, 0.3, { throttle: 1 });
    let prev = NaN;
    let worst = Infinity;
    run(bus, 3, () => {
      if (!Number.isNaN(prev)) worst = Math.min(worst, bus.kmh - prev);
      prev = bus.kmh;
      return { throttle: 1 };
    });
    assert.ok(worst > 0 && bus.load > 0.3, `gear ${to} at ${at} km/h keeps accelerating (worst step ${worst.toFixed(4)} km/h, load ${bus.load.toFixed(2)})`);
  }
});

test("automatic drops back to 1 whenever the bus stops, and pulls away briskly", () => {
  for (const brake of [1, 0.3]) {
    const bus = new BusPhysics(plane(), null);
    bus.place(0, 0, 0);
    run(bus, 60, () => ({ throttle: bus.kmh < 100 ? 1 : 0 }));
    assert.equal(bus.gear, 3);
    run(bus, 20, () => ({ brake: bus.kmh > 0.3 ? brake : 0 }));
    assert.equal(bus.gear, 1, `gear after stopping with brake ${brake}`);
    run(bus, 3, { throttle: 1 });
    assert.ok(bus.kmh > 20, `pulls away again (${bus.kmh.toFixed(1)} km/h after 3 s)`);
  }
});

test("gear 1 hauls the bus up the steepest paved and dirt grades from a standstill", () => {
  const steepest = (dirt: boolean) => {
    let g = 0;
    for (const r of net.roads) {
      if ((r.kind === "dirt") !== dirt) continue;
      for (let i = 4; i < r.n; i++) g = Math.max(g, Math.abs(r.y[i] - r.y[i - 4]) / 16);
    }
    return g;
  };
  for (const [grade, mu] of [[steepest(false), 1], [steepest(true), 0.72]]) {
    const bus = new BusPhysics(plane(grade, mu), null);
    bus.place(0, 0, 0);
    bus.mode = "manual";
    run(bus, 2, { handbrake: true });
    run(bus, 20, { throttle: 1 });
    console.log(`  ${(grade * 100).toFixed(1)}% (mu ${mu}) in gear 1: ${bus.kmh.toFixed(1)} km/h after 20 s`);
    assert.equal(bus.gear, 1);
    assert.ok(bus.kmh > 25 && bus.p[2] > 100, `climbs ${(grade * 100).toFixed(1)}% at ${bus.kmh.toFixed(1)} km/h (z=${bus.p[2].toFixed(0)})`);
  }
});

test("automatic kicks down when a fast run meets a ghat climb: 2 for a 10% grade, 1 for the steepest", () => {
  for (const [grade, maxGear] of [[0.1, 2], [0.14, 1]]) {
    // Flat for 1.5 km, then the climb.
    const foot = 1500;
    const len = Math.hypot(1, grade);
    const ground: Ground = {
      height: (_x, z) => Math.max(0, z - foot) * grade,
      sample: (_x, z, out: GroundSample) => {
        const up = z > foot;
        out.y = Math.max(0, z - foot) * grade;
        out.nx = 0;
        out.ny = up ? 1 / len : 1;
        out.nz = up ? -grade / len : 0;
        out.surface = "asphalt";
        out.mu = 1;
        out.drag = 0.012;
        out.road = null;
        return out;
      },
    };
    const bus = new BusPhysics(ground, null);
    bus.place(0, 0, 0);
    let gearAtFoot = 0;
    let kmhAtFoot = 0;
    run(bus, 200, () => {
      if (!gearAtFoot && bus.p[2] > foot) [gearAtFoot, kmhAtFoot] = [bus.gear, bus.kmh];
      return { throttle: 1 };
    });
    console.log(`  hit a ${Math.round(grade * 100)}% climb at ${kmhAtFoot.toFixed(0)} km/h in gear ${gearAtFoot}; settled at ${bus.kmh.toFixed(1)} km/h in gear ${bus.gear}`);
    assert.equal(gearAtFoot, 3);
    assert.ok(bus.p[2] > foot + 500, "still climbing");
    assert.ok(bus.gear >= 1 && bus.gear <= maxGear, `gear ${bus.gear} on ${Math.round(grade * 100)}%`);
    assert.ok(bus.kmh > 30 && bus.kmh < 60, `climbs ${Math.round(grade * 100)}% at ${bus.kmh.toFixed(1)} km/h`);
  }
});

test("at 120 km/h: steady on the straight, upright through a lane change, and brakes into a hairpin under control", () => {
  const tilt = (b: BusPhysics) => 2 * Math.hypot(b.q[0], b.q[2]);
  const keyLim = (kmh: number) => 1 / (1 + Math.max(0, kmh - 20) / 45);
  const fast = () => {
    const b = new BusPhysics(plane(), null);
    b.place(0, 0, 0);
    for (let t = 0; t < 90 && b.kmh < 119; t += 1 / 120) b.step({ ...idle, throttle: 1 }, 1 / 120);
    assert.ok(b.kmh >= 119, `reached ${b.kmh.toFixed(1)} km/h`);
    return b;
  };
  let bus = fast();
  const x0 = bus.p[0];
  let worst = 0;
  run(bus, 10, () => {
    worst = Math.max(worst, tilt(bus));
    return { throttle: 1 };
  });
  assert.ok(Math.abs(bus.p[0] - x0) < 0.2 && worst < 0.05, `straight at 120: drift ${(bus.p[0] - x0).toFixed(2)} m, tilt ${worst.toFixed(3)}`);

  bus = fast();
  worst = 0;
  let t = 0;
  run(bus, 5, () => {
    t += 1 / 120;
    worst = Math.max(worst, tilt(bus));
    const s = keyLim(bus.kmh);
    return { throttle: 0.6, steer: t < 1 ? s : t < 2 ? -s : 0 };
  });
  assert.ok(worst < 0.35 && Math.abs(bus.yaw) < 0.1, `lane change at 120: tilt ${worst.toFixed(3)}, yaw ${bus.yaw.toFixed(2)}`);

  // Straight into a 15 m left hairpin, braking on a ~3.5 m/s² profile from 120 km/h.
  bus = fast();
  const R = 15;
  const L = bus.p[2] + 250;
  const pt = (s: number): [number, number] => {
    if (s < L) return [0, s];
    const a = s - L;
    if (a < Math.PI * R) return [R - R * Math.cos(a / R), L + R * Math.sin(a / R)];
    return [2 * R, L - (a - Math.PI * R)];
  };
  let s = bus.p[2];
  let dev = 0;
  worst = 0;
  run(bus, 40, () => {
    let best = Infinity;
    for (let c = s - 2; c < s + 10; c += 0.1) {
      const [px, pz] = pt(c);
      const d = Math.hypot(bus.p[0] - px, bus.p[2] - pz);
      if (d < best) [best, s] = [d, c];
    }
    dev = Math.max(dev, best);
    worst = Math.max(worst, tilt(bus));
    const vb = Math.sqrt(1.6 * R);
    const target = Math.sqrt(vb * vb + 2 * 3.5 * Math.max(0, L - s)) * 3.6;
    const [ax, az] = pt(s + Math.max(6, (bus.kmh / 3.6) * 0.8));
    const err = wrapPi(Math.atan2(ax - bus.p[0], az - bus.p[2]) - bus.yaw);
    const gain = 3 / (1 + Math.max(0, bus.kmh - 40) / 40);
    return {
      throttle: bus.kmh < target - 3 ? 0.6 : 0,
      brake: Math.max(0, Math.min(1, (bus.kmh - target) / 8)),
      steer: Math.max(-1, Math.min(1, err * gain)),
    };
  });
  console.log(`  hairpin from 120 km/h: max path error ${dev.toFixed(2)} m, max tilt ${worst.toFixed(3)} rad`);
  assert.ok(s > L + Math.PI * R + 30, `came out of the hairpin (s=${(s - L).toFixed(0)} m past its start)`);
  assert.ok(dev < 2.5, `held the line (max error ${dev.toFixed(2)} m)`);
  assert.ok(worst < 0.4, `stayed upright (tilt ${worst.toFixed(3)})`);
});

test("reverse: holding brake at a standstill engages R and backs up", () => {
  const bus = new BusPhysics(plane(), null);
  bus.place(0, 0, 0);
  run(bus, 4, { brake: 1 });
  assert.equal(bus.gear, -1);
  assert.ok(bus.p[2] < -2, `reversed (z=${bus.p[2].toFixed(1)})`);
  assert.ok(bus.reversing);
  // A twitchy gamepad trigger resting just above zero still lets R engage.
  const pad = new BusPhysics(plane(), null);
  pad.place(0, 0, 0);
  run(pad, 4, { brake: 1, throttle: 0.02 });
  assert.equal(pad.gear, -1, "R with a resting trigger");
  // Reverse is a crawl, not a sprint; W brakes it, then drives forward again in 1.
  run(bus, 10, { brake: 1 });
  assert.ok(bus.kmh > 12 && bus.kmh < 21, `reverse speed ${bus.kmh.toFixed(1)} km/h`);
  run(bus, 4, { throttle: 1 });
  assert.equal(bus.gear, 1);
  assert.ok(bus.speed > 1, "forward again");
});

test("manual: Ctrl from 1 to N, again to R, then W backs up; Shift goes back to N and 1", () => {
  const bus = new BusPhysics(plane(), null);
  bus.place(0, 0, 0);
  bus.mode = "manual";
  run(bus, 1, { handbrake: true });
  const tap = (k: "shiftUp" | "shiftDown") => {
    run(bus, 0.1, { [k]: true });
    run(bus, 0.4, { handbrake: true });
  };
  tap("shiftDown");
  assert.equal(bus.gear, 0);
  tap("shiftDown");
  assert.equal(bus.gear, -1);
  const z0 = bus.p[2];
  run(bus, 4, { throttle: 1 });
  assert.ok(bus.p[2] - z0 < -2, `backed up ${(bus.p[2] - z0).toFixed(1)} m`);
  assert.ok(bus.kmh < 21, `reverse speed ${bus.kmh.toFixed(1)}`);
  run(bus, 5, { brake: 1 });
  tap("shiftUp");
  assert.equal(bus.gear, 0);
  tap("shiftUp");
  assert.equal(bus.gear, 1);
});

test("reverse works on a gentle slope either way round, in both gearboxes", () => {
  for (const grade of [0.05, -0.05]) {
    for (const mode of ["auto", "manual"] as const) {
      const bus = new BusPhysics(plane(grade), null);
      bus.place(0, 0, 0);
      bus.mode = mode;
      run(bus, 1, { handbrake: true });
      if (mode === "manual") {
        bus.step({ ...idle, handbrake: true, shiftDown: true }, 1 / 120);
        bus.step({ ...idle, handbrake: true }, 1 / 120);
        bus.step({ ...idle, handbrake: true, shiftDown: true }, 1 / 120);
        assert.equal(bus.gear, -1);
      }
      const z0 = bus.p[2];
      run(bus, 4, mode === "auto" ? { brake: 1 } : { throttle: 1 });
      assert.equal(bus.gear, -1, `${mode} on ${grade * 100}%`);
      assert.ok(bus.p[2] - z0 < -2, `${mode} reversed on ${grade * 100}% (${(bus.p[2] - z0).toFixed(1)} m)`);
    }
  }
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
    // Real regions build only what their program lists (OSM-backed), labels-only villages nothing.
    const program = regionProgram(p.id);
    if (program) assert.deepEqual(kinds.sort(), [...program].sort(), `${p.name} builds exactly its program`);
    else assert.ok(kinds.includes("busStand") && kinds.length >= 10, `${p.name} has a bus stand and buildings (${kinds.length})`);
  }
  const hit = newHit();
  for (const s of sites) {
    for (const [x, z] of siteOutline(s)) {
      const r = net.nearest(x, z, 30, hit);
      assert.ok(!r || r.dist > r.road.flat, `${s.kind} at ${s.place} clear of ${r?.road.name}`);
      // Plinths reach 0.8 m below the floor; the pad must stay well within that.
      // Poles and name boards stand on the verge as it lies, on posts sunk 2 m.
      const slack = UNLEVELLED.has(s.kind) ? 1.5 : 0.5;
      assert.ok(Math.abs(terrain.height(x, z) - s.y) < slack, `${s.kind} at ${s.place} sits on its pad`);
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

/** Worst error in how far the bus moves on screen per frame, as a fraction of the true distance. */
function frameJudder(hz: number, drawn: boolean): number {
  const step = 1 / 120;
  const bus = new BusPhysics(plane(), null);
  bus.place(0, 0, 0);
  run(bus, 12, { throttle: 0.6 });
  const pose = new RenderPose();
  let acc = 0;
  let z = NaN;
  let worst = 0;
  for (let f = 0; f < hz * 3; f++) {
    // Display timestamps wander by a fraction of a millisecond.
    const dt = 1 / hz + Math.sin(f * 1.7) * 0.0004;
    acc += dt;
    while (acc >= step) {
      pose.capture(bus);
      bus.step({ ...idle, throttle: 0.6 }, step);
      acc -= step;
    }
    pose.blend(bus, acc / step);
    const at = drawn ? pose.p[2] : bus.p[2];
    if (f > 2) worst = Math.max(worst, Math.abs((at - z) / (bus.speed * dt) - 1));
    z = at;
  }
  return worst;
}

test("the drawn bus moves evenly from frame to frame at any refresh rate", () => {
  for (const hz of [60, 75, 120, 144]) {
    assert.ok(frameJudder(hz, false) > 0.3, `${hz} Hz: the raw physics pose lurches`);
    const j = frameJudder(hz, true);
    assert.ok(j < 0.02, `${hz} Hz: drawn motion is even (${(j * 100).toFixed(1)}% off)`);
  }
});

test("placing the bus elsewhere moves the drawn bus there at once", () => {
  const bus = new BusPhysics(plane(), null);
  const pose = new RenderPose();
  bus.place(0, 0, 0);
  pose.blend(bus, 0.5);
  assert.deepEqual(pose.p, bus.p);
  pose.capture(bus);
  bus.step(idle, 1 / 120);
  bus.place(400, -900, 2);
  pose.blend(bus, 0.25);
  assert.deepEqual(pose.p, bus.p);
  assert.ok(pose.q.every((v, k) => Math.abs(v - bus.q[k]) < 1e-9));
});

test("cuttings stay below the road for a terrain grid cell either side, so no earth shows through it", () => {
  let n = 0;
  let above = 0;
  for (const r of net.roads) {
    for (let i = 3; i < r.n - 3; i += 5) {
      if (r.struct[i - 1] || r.struct[i] || r.struct[i + 1]) continue;
      for (const side of [1, -1]) {
        const p = r.point(i, side * (r.spec.hw + 3));
        n++;
        if (terrain.height(p.x, p.z) > r.y[i] + 0.05) above++;
      }
    }
  }
  assert.ok(above / n < 0.1, `ground above the road beside ${above} of ${n} points`);
});
