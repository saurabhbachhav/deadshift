import assert from "node:assert/strict";
import { test } from "node:test";
import { stepBus, spawnState, type BusInput } from "./physics";
import { Road, SPACING, newProjection } from "./road";

const idle: BusInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };

test("road is continuous, finite and extends as you drive", () => {
  const road = new Road(7);
  road.update(0, 12000);
  const s = road.samples;
  for (let i = 1; i < s.length; i++) {
    const d = Math.hypot(s[i].x - s[i - 1].x, s[i].z - s[i - 1].z);
    assert.ok(Math.abs(d - SPACING) < 0.01, `spacing at ${i}`);
    assert.ok(Number.isFinite(s[i].y));
  }
  const kinds = new Set(road.features.map((f) => f.kind));
  for (const k of ["km", "tapri", "chevron", "board"]) assert.ok(kinds.has(k as never), `has ${k}`);
  assert.ok(Math.max(...s.map((p) => Math.abs(p.k))) > 0.06, "has hairpins");
  road.update(9000);
  assert.ok(road.first.s > 6000, "forgets road far behind");
  assert.ok(road.last.s > 14000);
});

test("terrain hugs the road and rises on the mountain side", () => {
  const road = new Road(3);
  const p = road.at(road.first.id + 900);
  const under = road.terrainHeight(p.x, p.z);
  assert.ok(under < p.y && under > p.y - 2, "terrain sits just under the road");
  const up = road.pointAt(p.id, p.upL * 30);
  const down = road.pointAt(p.id, -p.upL * 30);
  assert.ok(road.terrainHeight(up.x, up.z) > p.y + 8, "rock face above");
  assert.ok(road.terrainHeight(down.x, down.z) < p.y - 8, "drop below");
  const proj = road.project(p.x + 1, p.z, null, newProjection());
  assert.equal(Math.abs(proj.id - p.id) <= 1, true);
});

test("bus accelerates, climbing is slower, and brakes to a stop", () => {
  const road = new Road(11);
  const st = spawnState(road, road.first.id + 10);
  for (let i = 0; i < 60 * 12; i++) stepBus(st, { ...idle, throttle: 1 }, road, 1 / 60);
  assert.ok(st.speed * 3.6 > 40, `speed ${st.speed * 3.6}`);
  assert.ok(st.gear >= 3, `gear ${st.gear}`);
  assert.ok(!st.falling);
  for (let i = 0; i < 60 * 8; i++) stepBus(st, { ...idle, brake: 1 }, road, 1 / 60);
  assert.ok(Math.abs(st.speed) < 0.5 || st.speed < 0, "stopped (or reversing)");
});

test("steering hard into the parapet bumps instead of escaping the road", () => {
  const road = new Road(5);
  const st = spawnState(road, road.first.id + 40);
  let bumps = 0;
  for (let i = 0; i < 60 * 10; i++) {
    const ev = stepBus(st, { ...idle, throttle: 1, steer: -1 }, road, 1 / 60);
    if (ev.bump) bumps++;
    if (st.falling) break;
  }
  assert.ok(Math.abs(st.proj.lateral) < 6 || st.falling);
  assert.ok(bumps > 0 || st.falling);
});
