import assert from "node:assert/strict";
import test from "node:test";
import { type GroundSample } from "../terrain/terrain";
import { BusPhysics, SPEC, type BusInput, type Ground } from "../vehicle/busPhysics";
import { fireHz, msrtcMixLevels } from "./busAudio";

const idle: BusInput = { throttle: 0, brake: 0, steer: 0, handbrake: false, shiftUp: false, shiftDown: false };

test("MSRTC audio mix: idle dominant at 650 rpm, roar and engine brake when loaded", () => {
  const atIdle = msrtcMixLevels({ rpm: SPEC.idleRpm, throttle: 0, load: 0.1, engineBrake: false, speed: 0 });
  assert.ok(atIdle.idle > atIdle.roar);
  assert.ok(fireHz(600) > 25 && fireHz(600) < 35);
  const climb = msrtcMixLevels({ rpm: 2100, throttle: 1, load: 0.85, engineBrake: false, speed: 8 });
  assert.ok(climb.roar > climb.idle);
  assert.ok(climb.fan > 0.35);
  const downhill = msrtcMixLevels({ rpm: 2200, throttle: 0, load: 0.4, engineBrake: true, speed: 14 });
  assert.ok(downhill.brakeRumble > 0.3);
});

test("physics: downhill engine brake flag without throttle", () => {
  const ground: Ground = {
    height: (_x, z) => -0.09 * z,
    sample: (_x, z, out: GroundSample) => {
      const grade = -0.09;
      const len = Math.hypot(1, grade);
      out.y = grade * z;
      out.nx = 0;
      out.ny = 1 / len;
      out.nz = -grade / len;
      out.surface = "asphalt";
      out.mu = 1;
      out.drag = 0.012;
      out.road = null;
      return out;
    },
  };
  const bus = new BusPhysics(ground, null);
  bus.place(0, 0, 0);
  const dt = 1 / 120;
  for (let t = 0; t < 8; t += dt) bus.step({ ...idle, throttle: 0 }, dt);
  assert.ok(bus.engineBrake, "compression braking on descent");
  assert.ok(bus.load > 0.08, "audible load signal for engine brake");
});