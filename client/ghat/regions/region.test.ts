import assert from "node:assert/strict";
import test from "node:test";
import { wrapPi } from "../core/noise";
import { Colliders, parapetWalls, structureWalls } from "../physics/colliders";
import { newHit, RoadNet, type Road } from "../roads/network";
import { buildRouteDefs } from "../roads/routes";
import { Terrain } from "../terrain/terrain";
import { BusPhysics, SPEC, type BusInput } from "../vehicle/busPhysics";
import { rawHeight } from "../world/layout";
import { findCulverts } from "./culverts";
import { VINCHURE } from "./vinchure";

const net = new RoadNet();
net.build(buildRouteDefs());
const terrain = new Terrain(net);
const data = VINCHURE.region.data;
const regionRoads = net.roads.slice(net.roads.length - data.roads.length);
const connector = net.roads[net.roads.length - data.roads.length - 1];
const idle: BusInput = { throttle: 0, brake: 0, steer: 0, handbrake: false, shiftUp: false, shiftDown: false };

/** Worst second difference (m per m²) of the ground along a 1 m-spaced line — a step or kink shows up as a spike. */
function kink(x0: number, z0: number, dx: number, dz: number, len: number) {
  let worst = 0;
  let a = rawHeight(x0, z0);
  let b = rawHeight(x0 + dx, z0 + dz);
  for (let s = 2; s <= len; s++) {
    const c = rawHeight(x0 + dx * s, z0 + dz * s);
    worst = Math.max(worst, Math.abs(c - 2 * b + a));
    [a, b] = [b, c];
  }
  return worst;
}

test("vinchure terrain: no steps or kinks across the region border, the divide, or the connector", () => {
  const { x0, x1, z0, z1 } = VINCHURE.region.b;
  // Reference: the same roughness measure on untouched Ghats plateau.
  let base = 0;
  for (const z of [-1500, 0, 1500]) base = Math.max(base, kink(1200, z, 1, 0, 1200));
  let border = 0;
  for (let t = 0.1; t < 1; t += 0.2) {
    const z = z0 + (z1 - z0) * t;
    const x = x0 + (x1 - x0) * t;
    border = Math.max(border, kink(x0 - 700, z, 1, 0, 1400), kink(x1 - 700, z, 1, 0, 1400));
    border = Math.max(border, kink(x, z0 - 700, 0, 1, 1400), kink(x, z1 - 700, 0, 1, 1400));
  }
  let along = 0;
  for (let i = 1; i < connector.n; i++) {
    const dx = (connector.x[i] - connector.x[i - 1]) / 4;
    const dz = (connector.z[i] - connector.z[i - 1]) / 4;
    along = Math.max(along, kink(connector.x[i - 1], connector.z[i - 1], dx, dz, 4));
  }
  console.log(`  ground kink m/m²: ghats ${base.toFixed(3)}, region border ${border.toFixed(3)}, connector ${along.toFixed(3)}`);
  assert.ok(border < base * 1.5, `border kink ${border.toFixed(3)} vs ghats ${base.toFixed(3)}`);
  assert.ok(along < base * 1.5, `connector kink ${along.toFixed(3)} vs ghats ${base.toFixed(3)}`);
});

const MIN_WIDTH = { sh: 7, mdr: 5.5, odr: 4, road: 4, lane: 4, track: 3.5 } as const;

function minRadius(r: Road) {
  let k = 0;
  for (let i = 2; i < r.n - 2; i++) k = Math.max(k, Math.abs(r.k[i]));
  return 1 / k;
}

/** Land falling away beside sample i, measured the way the parapet marker does. */
function drop(r: Road, i: number, side: 1 | -1) {
  let d = 0;
  for (const off of [3, 8]) {
    const p = r.point(i, side * (r.flat + off));
    d = Math.max(d, r.y[i] - rawHeight(p.x, p.z) - off * 0.25);
  }
  return d;
}

test("vinchure roads: real widths, grade caps, bus-sized bends, walls on embankments", () => {
  assert.equal(connector.name, "Selbari Khind Road");
  assert.equal(regionRoads.length, data.roads.length);
  for (const [k, r] of regionRoads.entries()) {
    const cls = data.roads[k].cls;
    assert.ok(2 * r.spec.hw >= MIN_WIDTH[cls], `${r.name} width ${2 * r.spec.hw}`);
    if (cls === "track") assert.ok(2 * r.spec.hw <= 4, `${r.name} is a narrow track`);
    assert.ok(minRadius(r) >= (cls === "track" ? 9 : 15), `${r.name} min radius ${minRadius(r).toFixed(1)}`);
  }
  for (const r of [connector, ...regionRoads]) {
    for (let i = 1; i < r.n; i++) {
      const g = Math.abs(r.y[i] - r.y[i - 1]) / 4;
      assert.ok(g <= r.spec.grade + 0.012, `${r.name} grade ${g.toFixed(3)} at ${i}`);
    }
    // Any real drop beside a paved road is walled, away from junction mouths.
    if (!r.spec.parapets) continue;
    for (let i = 6; i < r.n - 6; i++) {
      for (const [side, par] of [[1, r.parL], [-1, r.parR]] as const) {
        if (drop(r, i, side) < 4) continue;
        const p = r.point(i, side * (r.flat + 4));
        const other = net.nearest(p.x, p.z, r.flat + 6, newHit(), r.id);
        if (other && other.road.id !== r.id) continue;
        assert.ok(par[i] || par[i - 1] || par[i + 1], `${r.name} unwalled ${drop(r, i, side).toFixed(1)} m drop at ${i}`);
      }
    }
  }
  for (const r of regionRoads.filter((q) => q.kind === "dirt")) {
    for (let i = 0; i < r.n; i++) assert.ok(Math.max(drop(r, i, 1), drop(r, i, -1)) < 3, `${r.name} track on a high bank at ${i}`);
  }
  const culverts = findCulverts(net);
  console.log(`  culverts at nala crossings: ${culverts.length}`);
  assert.ok(culverts.length >= 3, "roads cross the dry nalas on culverts");
  for (const c of culverts) assert.ok(net.roads[c.road].id >= connector.id, "culverts only in the region");
  assert.ok(connector.spec.hw * 2 >= 6, "connector is a two-lane ghat road");
  assert.ok(minRadius(connector) >= 15 && minRadius(connector) < 25, `connector has one tight bend (R ${minRadius(connector).toFixed(1)})`);
  assert.ok(connector.struct.every((s) => s === 0), "connector climbs over the khind (no tunnel or bridge)");
});

interface Drive {
  reached: number;
  maxLat: number;
  maxDy: number;
  maxKmh: number;
  peakG: number;
}

/** Drives one road from sample `start` with a careful bus driver: slows for bends ahead, aims at the left lane. */
const colliders = new Colliders(terrain, [...parapetWalls(net), ...structureWalls(net)]);

function drive(road: Road, start: number, end: number, vmax: number): Drive {
  const bus = new BusPhysics(terrain, colliders);
  const lane = Math.min(1.75, road.spec.hw / 2);
  const p = road.point(start, lane);
  bus.place(p.x, p.z, road.h[start], p.y + 1);
  const out: Drive = { reached: start, maxLat: 0, maxDy: 0, maxKmh: 0, peakG: 0 };
  const hit = newHit();
  const dt = 1 / 120;
  let vy = 0;
  let acc = 0;
  let settle = 0;
  for (let t = 0; t < 240 && out.reached < end; t += dt) {
    const h = net.nearest(bus.p[0], bus.p[2], 40, hit);
    let inp: Partial<BusInput> = { brake: 1 };
    if (h && h.road === road) {
      out.reached = Math.max(out.reached, h.i);
      out.maxLat = Math.max(out.maxLat, Math.abs(h.lateral));
      out.maxDy = Math.max(out.maxDy, Math.abs(bus.p[1] - SPEC.comHeight - h.y));
      out.maxKmh = Math.max(out.maxKmh, bus.kmh);
      let k = 0;
      for (let j = h.i; j < Math.min(road.n, h.i + 12); j++) k = Math.max(k, Math.abs(road.k[j]));
      const target = Math.min(vmax, Math.sqrt(1.6 / Math.max(k, 1e-4)) * 3.6);
      const look = Math.max(2, Math.min(6, Math.round(bus.kmh / 6)));
      const ahead = road.point(Math.min(road.n - 1, h.i + look), lane);
      const err = wrapPi(Math.atan2(ahead.x - bus.p[0], ahead.z - bus.p[2]) - bus.yaw);
      inp = { throttle: bus.kmh < target - 3 ? 0.8 : 0, brake: bus.kmh > target + 2 ? 0.5 : 0, steer: Math.max(-1, Math.min(1, err * 3)) };
    }
    bus.step({ ...idle, ...inp }, dt);
    // Vertical acceleration felt over ~0.1 s, so single-step contact spikes don't count as jolts.
    acc += ((bus.v[1] - vy) / dt - acc) * Math.min(1, dt / 0.1);
    if ((settle += dt) > 1) out.peakG = Math.max(out.peakG, Math.abs(acc) / 9.81);
    vy = bus.v[1];
  }
  return out;
}

function byName(name: string, pick: (r: Road) => number = (r) => r.length) {
  return regionRoads.filter((r) => r.name === name).sort((a, b) => pick(b) - pick(a))[0];
}

test("vinchure drives: a bus covers every road type, stays on it, and rides like the existing ghat", () => {
  const ghat = net.roads[0];
  const lane = byName("Vinchure lane");
  const track = byName("Farm track", (r) => Math.max(...Array.from(r.y)) - Math.min(...Array.from(r.y)));
  const sh = regionRoads.find((r) => r.name.startsWith("SH"))!;
  const village = byName("Vinchure gaon road");
  let crest = 0;
  for (let i = 0; i < connector.n; i++) if (connector.y[i] > connector.y[crest]) crest = i;
  let tight = 0;
  for (let i = 2; i < connector.n - 2; i++) if (Math.abs(connector.k[i]) > Math.abs(connector.k[tight])) tight = i;
  // Each Vinchure road is compared with an existing road of the same surface.
  const refs = {
    paved: drive(ghat, 900, 1050, 32),
    village: drive(net.roads.find((r) => r.kind === "village")!, 50, 350, 30),
    dirt: drive(net.roads.find((r) => r.kind === "dirt")!, 200, 500, 25),
  };
  const cases: [string, Road, number, number, number, keyof typeof refs][] = [
    ["SH19 highway", sh, 5, Math.min(sh.n - 5, 300), 50, "paved"],
    ["flat village road", village, 3, village.n - 4, 30, "village"],
    ["uneven dirt track", track, 3, track.n - 4, 25, "dirt"],
    ["steep up to the khind", connector, crest - 130, crest - 4, 35, "paved"],
    ["steep down from the khind", connector, crest + 4, crest + 120, 35, "paved"],
    ["sharp ghat turn", connector, tight - 40, Math.min(connector.n - 4, tight + 30), 35, "paved"],
    ["narrow village lane", lane, 2, lane.n - 3, 20, "village"],
  ];
  for (const [kind, d] of Object.entries(refs)) {
    console.log(`  reference ${kind.padEnd(8)} max ${d.maxKmh.toFixed(0)} km/h  lateral ${d.maxLat.toFixed(2)} m  body ${d.maxDy.toFixed(2)} m  peak ${d.peakG.toFixed(2)} g`);
  }
  for (const [label, road, start, end, vmax, kind] of cases) {
    const ref = refs[kind];
    const d = drive(road, start, end, vmax);
    const climb = road.y[Math.min(end, road.n - 1)] - road.y[start];
    console.log(
      `  ${label.padEnd(26)} ${road.name.padEnd(20)} ${(((d.reached - start) * 4) | 0).toString().padStart(4)} m  climb ${climb.toFixed(0).padStart(4)} m  ` +
        `max ${d.maxKmh.toFixed(0)} km/h  lateral ${d.maxLat.toFixed(2)}/${road.flat.toFixed(2)} m  body ${d.maxDy.toFixed(2)} m  peak ${d.peakG.toFixed(2)} g`,
    );
    assert.ok(d.reached >= end - 2, `${label}: reached ${d.reached} of ${end}`);
    assert.ok(d.maxLat < road.flat + 0.5, `${label}: left the road (lateral ${d.maxLat.toFixed(2)})`);
    assert.ok(d.maxDy < ref.maxDy + 0.3, `${label}: body ${d.maxDy.toFixed(2)} vs ${kind} ${ref.maxDy.toFixed(2)}`);
    assert.ok(d.peakG < ref.peakG * 1.5 + 0.2, `${label}: jolt ${d.peakG.toFixed(2)} g vs ${kind} ${ref.peakG.toFixed(2)} g`);
  }
});

test("vinchure edge: steering at an embankment, the parapet holds the bus", () => {
  let worst = 0;
  let side: 1 | -1 = 1;
  for (let i = 10; i < connector.n - 10; i++) {
    for (const s of [1, -1] as const) {
      if ((s === 1 ? connector.parL[i] : connector.parR[i]) && drop(connector, i, s) > drop(connector, worst, side)) [worst, side] = [i, s];
    }
  }
  assert.ok(drop(connector, worst, side) > 5, "connector has a real embankment");
  const s = worst - 8;
  const p = connector.point(s, 0);
  const hit = newHit();
  // Aimed 20° at the drop from 32 m back; without walls the same run goes over the edge.
  const run = (walls: Colliders | null) => {
    const bus = new BusPhysics(terrain, walls);
    bus.place(p.x, p.z, connector.h[s] + side * 0.35, p.y + 1);
    let maxLat = 0;
    let kmh = 0;
    for (let t = 0; t < 6; t += 1 / 120) {
      bus.step({ ...idle, throttle: bus.kmh < 30 ? 1 : 0 }, 1 / 120);
      kmh = Math.max(kmh, bus.kmh);
      const h = net.nearest(bus.p[0], bus.p[2], 40, hit);
      if (h && h.road === connector) maxLat = Math.max(maxLat, side * h.lateral);
    }
    return { maxLat, kmh };
  };
  const held = run(new Colliders(terrain, parapetWalls(net)));
  const free = run(null);
  console.log(
    `  parapet test at a ${drop(connector, worst, side).toFixed(1)} m drop: walled ${held.maxLat.toFixed(2)} m, unwalled ${free.maxLat.toFixed(2)} m from centre (edge ${connector.flat.toFixed(2)} m)`,
  );
  assert.ok(free.maxLat > connector.flat + 3, "control run without walls leaves the road");
  assert.ok(held.kmh > 12, "bus hit the wall at speed");
  assert.ok(held.maxLat < connector.flat, `went over the edge (lateral ${held.maxLat.toFixed(2)})`);
});
